#!/usr/bin/env python3
"""Small dependency-free SPA server for the Pi kiosk.

The server intentionally binds to loopback by default.  It also publishes a
runtime config endpoint so the FastAPI address can be changed without
rebuilding the Vite bundle.  The app consumes
window.__AIRCRAFT_DASHBOARD_CONFIG__.apiBaseUrl from /config.js.
"""

from __future__ import annotations

import argparse
import http.client
import json
import logging
import logging.handlers
import os
import re
import socket
import ssl
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlencode, urlparse
from urllib.request import HTTPHandler, HTTPSHandler, Request, build_opener

LOG = logging.getLogger("aircrafts.kiosk")
DEFAULT_LOG_FILE = "/var/log/aircrafts/kiosk-server.log"
LOG_MAX_BYTES = 1_000_000
LOG_BACKUPS = 3

# The browser waits for each poll without its own timeout, so keep the whole
# proxied request, including retries, well under a typical 30 s tolerance.
CONNECT_TIMEOUT_SECONDS = 3.0
READ_TIMEOUT_SECONDS = 8.0
TOTAL_BUDGET_SECONDS = 15.0
DNS_TIMEOUT_SECONDS = 2.0
RETRY_DELAYS_SECONDS = (0.3, 0.8)
RETRYABLE_STATUS = {502, 503, 504}
SLOW_REQUEST_SECONDS = 2.0
DNS_CACHE_SECONDS = 3600.0
UI_EVENT_MAX_BYTES = 2048

_address_cache: dict[tuple[str, int], tuple[list[tuple[int, tuple]], float]] = {}
_address_lock = threading.Lock()


def configure_logging(log_file: str) -> None:
    LOG.setLevel(logging.INFO)
    LOG.propagate = False
    formatter = logging.Formatter("%(asctime)s %(levelname)s %(message)s")
    stream = logging.StreamHandler(sys.stderr)
    stream.setFormatter(formatter)
    LOG.addHandler(stream)
    if not log_file:
        return
    try:
        Path(log_file).parent.mkdir(parents=True, exist_ok=True)
        file_handler = logging.handlers.RotatingFileHandler(
            log_file, maxBytes=LOG_MAX_BYTES, backupCount=LOG_BACKUPS, encoding="utf-8"
        )
    except OSError as error:
        LOG.warning("file logging disabled: cannot open %s: %s", log_file, error)
        return
    file_handler.setFormatter(formatter)
    LOG.addHandler(file_handler)


class _Attempt:
    """Absolute deadline for one upstream attempt; a watchdog aborts its sockets when it passes."""

    def __init__(self, deadline: float) -> None:
        self.deadline = deadline
        self.expired = False
        self._timers: list[threading.Timer] = []

    def remaining(self) -> float:
        return self.deadline - time.monotonic()

    def guard(self, sock: socket.socket) -> None:
        timer = threading.Timer(max(0.0, self.remaining()), self._abort, args=(sock,))
        timer.daemon = True
        self._timers.append(timer)
        timer.start()

    def _abort(self, sock: socket.socket) -> None:
        self.expired = True
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def close(self) -> None:
        for timer in self._timers:
            timer.cancel()


_current = threading.local()


def _current_attempt() -> _Attempt | None:
    return getattr(_current, "attempt", None)


def _getaddrinfo_bounded(host: str, port: int, timeout: float) -> list:
    # getaddrinfo has no timeout of its own; run it aside so a stalled resolver
    # cannot hold the request past its budget.
    result: dict[str, object] = {}

    def lookup() -> None:
        try:
            result["infos"] = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except BaseException as error:  # noqa: BLE001 - re-raised in the caller's thread
            result["error"] = error

    worker = threading.Thread(target=lookup, name=f"dns-{host}", daemon=True)
    worker.start()
    worker.join(timeout)
    if worker.is_alive():
        raise socket.gaierror(socket.EAI_AGAIN, f"DNS lookup timed out after {timeout:.1f}s")
    if "error" in result:
        raise result["error"]  # type: ignore[misc]
    return result["infos"]  # type: ignore[return-value]


def _resolve(host: str, port: int) -> list[tuple[int, tuple]]:
    key = (host, port)
    attempt = _current_attempt()
    timeout = DNS_TIMEOUT_SECONDS if attempt is None else min(DNS_TIMEOUT_SECONDS, attempt.remaining())
    try:
        if timeout <= 0:
            raise socket.gaierror(socket.EAI_AGAIN, "no time left for DNS lookup")
        infos = _getaddrinfo_bounded(host, port, timeout)
    except socket.gaierror as error:
        with _address_lock:
            cached = _address_cache.get(key)
        if cached and time.monotonic() - cached[1] < DNS_CACHE_SECONDS:
            LOG.warning("DNS lookup for %s failed (%s); using last resolved address %s", host, error, cached[0][0][1][0])
            return cached[0]
        raise
    addresses = [(family, sockaddr) for family, _type, _proto, _name, sockaddr in infos]
    with _address_lock:
        _address_cache[key] = (addresses, time.monotonic())
    return addresses


def _create_upstream_connection(address, timeout=None, source_address=None, *args, **kwargs) -> socket.socket:
    """socket.create_connection with a short connect timeout and a last-good DNS fallback."""
    host, port = address
    read_timeout = timeout if isinstance(timeout, (int, float)) else READ_TIMEOUT_SECONDS
    attempt = _current_attempt()
    last_error: OSError | None = None
    for family, sockaddr in _resolve(host, port):
        remaining = attempt.remaining() if attempt else read_timeout
        if remaining <= 0:
            raise TimeoutError("timed out (request budget exhausted)")
        sock = socket.socket(family, socket.SOCK_STREAM)
        try:
            sock.settimeout(min(CONNECT_TIMEOUT_SECONDS, read_timeout, remaining))
            if source_address:
                sock.bind(source_address)
            sock.connect(sockaddr)
            sock.settimeout(read_timeout)
            if attempt:
                attempt.guard(sock)
            return sock
        except OSError as error:
            sock.close()
            last_error = error
    raise last_error or OSError(f"no addresses for {host}")


class _ResilientHTTPConnection(http.client.HTTPConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = _create_upstream_connection


class _ResilientHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = _create_upstream_connection


class _ResilientHTTPHandler(HTTPHandler):
    def http_open(self, req):
        return self.do_open(_ResilientHTTPConnection, req)


class _ResilientHTTPSHandler(HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_ResilientHTTPSConnection, req, context=self._context)


_OPENER = build_opener(_ResilientHTTPHandler, _ResilientHTTPSHandler)


class UpstreamUnavailable(Exception):
    pass


def _describe(error: BaseException) -> str:
    if isinstance(error, URLError) and not isinstance(error, HTTPError):
        return str(error.reason)
    return str(error) or type(error).__name__


def _fetch_once(url: str, headers: dict[str, str], attempt: _Attempt) -> tuple[int, str | None, bytes]:
    """One GET whose DNS, connect, headers, and body all finish before attempt.deadline."""
    _current.attempt = attempt
    try:
        timeout = max(0.1, min(READ_TIMEOUT_SECONDS, attempt.remaining()))
        try:
            with _OPENER.open(Request(url, headers=headers), timeout=timeout) as response:
                result = (response.status, response.headers.get("Content-Type"), response.read())
        except HTTPError as error:
            with error:
                result = (error.code, error.headers.get("Content-Type"), error.read())
    except (OSError, http.client.HTTPException) as error:
        if attempt.expired:
            raise TimeoutError("timed out (request budget exhausted)") from error
        raise
    finally:
        _current.attempt = None
        attempt.close()
    # A watchdog shutdown can end a close-delimited body early without an error.
    if attempt.expired:
        raise TimeoutError("timed out (request budget exhausted)")
    return result


def fetch_with_retries(url: str, headers: dict[str, str], label: str) -> tuple[int, str | None, bytes]:
    """GET url within TOTAL_BUDGET_SECONDS, retrying transient failures.

    Returns the upstream status, content type, and body, including non-retried
    HTTP errors and the last retryable HTTP error once retries are exhausted.
    Raises UpstreamUnavailable when no HTTP response was obtained.
    """
    started = time.monotonic()
    deadline = started + TOTAL_BUDGET_SECONDS
    attempt = 0
    while True:
        attempt += 1
        last_response: tuple[int, str | None, bytes] | None = None
        try:
            result = _fetch_once(url, headers, _Attempt(deadline))
            status = result[0]
            if status not in RETRYABLE_STATUS:
                elapsed = time.monotonic() - started
                if status >= 500:
                    LOG.warning("upstream %s %s returned HTTP %d after %.2fs", label, url, status, elapsed)
                elif elapsed >= SLOW_REQUEST_SECONDS or attempt > 1:
                    LOG.warning("upstream %s %s succeeded in %.2fs after %d attempt(s)", label, url, elapsed, attempt)
                return result
            reason = f"HTTP {status}"
            last_response = result
            final_error: BaseException | None = None
        except (URLError, OSError, http.client.HTTPException) as error:
            reason = _describe(error)
            final_error = error
            if isinstance(error, ssl.SSLCertVerificationError) or (
                isinstance(error, URLError) and isinstance(error.reason, ssl.SSLCertVerificationError)
            ):
                attempt = len(RETRY_DELAYS_SECONDS) + 1

        elapsed = time.monotonic() - started
        delay = RETRY_DELAYS_SECONDS[attempt - 1] if attempt <= len(RETRY_DELAYS_SECONDS) else None
        if delay is None or time.monotonic() + delay + CONNECT_TIMEOUT_SECONDS > deadline:
            LOG.error("upstream %s %s failed after %d attempt(s) in %.2fs: %s", label, url, attempt, elapsed, reason)
            if last_response is not None:
                return last_response
            raise UpstreamUnavailable(reason) from final_error
        LOG.warning("upstream %s %s attempt %d failed after %.2fs: %s; retrying in %.1fs", label, url, attempt, elapsed, reason, delay)
        time.sleep(delay)


def valid_api_url(value: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("KIOSK_API_BASE_URL must be an absolute http(s) URL")
    if parsed.username or parsed.password or re.search(r"\s", value):
        raise ValueError("KIOSK_API_BASE_URL must not contain credentials or whitespace")
    return value.rstrip("/")


class KioskHandler(SimpleHTTPRequestHandler):
    server_version = "AircraftsKiosk/1.0"

    def __init__(self, *args, directory: str, api_url: str, **kwargs):
        self.api_url = api_url
        super().__init__(*args, directory=directory, **kwargs)

    def end_headers(self) -> None:
        if urlparse(self.path).path in {"/", "/index.html"}:
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self) -> None:  # noqa: N802 - stdlib handler API
        path = urlparse(self.path).path
        if path == "/api" or path.startswith("/api/"):
            self._proxy_api_get()
            return
        if path.startswith("/enrichment/"):
            self._proxy_enrichment_get(path)
            return
        if path == "/__kiosk__/healthz":
            body = b'{"status":"ok"}\n'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/__kiosk__/config.json":
            body = (json.dumps({"apiBaseUrl": "/api", "apiUpstreamBaseUrl": self.api_url}) + "\n").encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path in {"/config.js", "/__kiosk__/config.js"}:
            payload = json.dumps({"apiBaseUrl": "/api"}, separators=(",", ":"))
            body = f"window.__AIRCRAFT_DASHBOARD_CONFIG__={payload};\n".encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        # Vite history routes need index.html, but missing assets should stay
        # 404s so a broken deployment is visible during verification.
        if path != "/" and not self._file_exists(path):
            if "." not in Path(path).name:
                self.path = "/index.html"
        super().do_GET()

    def _file_exists(self, request_path: str) -> bool:
        relative = Path(request_path.lstrip("/"))
        if any(part in {"", ".", ".."} for part in relative.parts):
            return False
        return (Path(self.directory) / relative).is_file()

    def _proxy_api_get(self) -> None:
        parsed_path = urlparse(self.path)
        upstream_path = parsed_path.path.removeprefix("/api") or "/"
        upstream_url = f"{self.api_url}{upstream_path}"
        if parsed_path.query:
            upstream_url = f"{upstream_url}?{parsed_path.query}"

        try:
            status, content_type, body = fetch_with_retries(
                upstream_url, {"Accept": self.headers.get("Accept", "application/json")}, "api"
            )
            self._send_body(status, content_type or "application/octet-stream", body, "no-store")
        except UpstreamUnavailable as error:
            LOG.error("returning 502 to UI for %s: upstream API unavailable: %s", self.path, error)
            body = json.dumps({"detail": f"Upstream API unavailable: {error}"}).encode()
            self._send_body(502, "application/json", body, "no-store")

    def _send_body(self, status: int, content_type: str, body: bytes, cache_control: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", cache_control)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _proxy_enrichment_get(self, path: str) -> None:
        parts = path.strip("/").split("/")
        if len(parts) < 3 or parts[1] not in {
            "adsb-lol",
            "adsbdb",
            "hexdb",
            "planespotters",
            "wikimedia",
        }:
            self.send_error(404)
            return

        provider = parts[1]
        if provider == "hexdb":
            if len(parts) != 3 or not re.fullmatch(r"[A-Fa-f0-9]{6}", parts[2]):
                self.send_error(400, "hex code must be 6 hexadecimal characters")
                return
            upstream_url = f"https://hexdb.io/api/v1/aircraft/{parts[2]}"
        elif provider == "adsbdb":
            if len(parts) != 3 or not re.fullmatch(r"[A-Fa-f0-9]{6}", parts[2]):
                self.send_error(400, "hex code must be 6 hexadecimal characters")
                return
            upstream_url = f"https://api.adsbdb.com/v0/aircraft/{parts[2]}"
        elif provider == "adsb-lol":
            if len(parts) != 3 or not re.fullmatch(r"[A-Fa-f0-9]{6}", parts[2]):
                self.send_error(400, "hex code must be 6 hexadecimal characters")
                return
            upstream_url = f"https://api.adsb.lol/v2/icao/{parts[2]}"
        elif provider == "planespotters" and len(parts) == 4 and parts[2] == "hex" and re.fullmatch(r"[A-Fa-f0-9]{6}", parts[3]):
            upstream_url = f"https://api.planespotters.net/pub/photos/hex/{parts[3]}"
        elif provider == "planespotters" and len(parts) == 4 and parts[2] == "reg":
            registration = unquote(parts[3]).strip().upper()
            if not re.fullmatch(r"[A-Z0-9-]{1,16}", registration):
                self.send_error(400, "registration must contain only letters, numbers, or dashes")
                return
            upstream_url = f"https://api.planespotters.net/pub/photos/reg/{registration}"
        elif provider == "wikimedia" and len(parts) == 4 and parts[2] in {"registration", "type"}:
            query = unquote(parts[3]).strip()
            if not re.fullmatch(r"[A-Za-z0-9 .,&()+/-]{2,100}", query):
                self.send_error(400, "type query contains unsupported characters")
                return
            search = f"{query} aircraft" if parts[2] == "registration" else query
            params = urlencode(
                {
                    "action": "query",
                    "generator": "search",
                    "gsrsearch": search,
                    "gsrnamespace": "6",
                    "gsrlimit": "5",
                    "prop": "imageinfo",
                    "iiprop": "url",
                    "iiurlwidth": "900",
                    "format": "json",
                }
            )
            upstream_url = f"https://commons.wikimedia.org/w/api.php?{params}"
        else:
            self.send_error(400, "hex code must be 6 hexadecimal characters")
            return

        try:
            status, content_type, body = fetch_with_retries(
                upstream_url,
                {
                    "Accept": "application/json",
                    "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)",
                },
                provider,
            )
            cache_control = "public, max-age=86400" if status < 400 else "no-store"
            self._send_body(status, content_type or "application/json", body, cache_control)
        except UpstreamUnavailable as error:
            body = json.dumps({"detail": f"{provider} unavailable: {error}"}).encode()
            self._send_body(502, "application/json", body, "no-store")

    def do_POST(self) -> None:  # noqa: N802 - stdlib handler API
        if urlparse(self.path).path != "/__kiosk__/ui-event":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = -1
        if not 0 < length <= UI_EVENT_MAX_BYTES:
            self.send_error(413 if length > UI_EVENT_MAX_BYTES else 400)
            return
        try:
            event = json.loads(self.rfile.read(length))
        except (UnicodeDecodeError, json.JSONDecodeError):
            event = None
        if not isinstance(event, dict) or event.get("event") not in {"connection_error", "connection_recovered"}:
            self.send_error(400)
            return
        fields = {key: str(event.get(key, ""))[:300] for key in ("event", "source", "failures", "message")}
        level = logging.ERROR if fields["event"] == "connection_error" else logging.INFO
        LOG.log(level, "UI %s source=%r failures=%r message=%r", fields["event"], fields["source"], fields["failures"], fields["message"])
        self.send_response(204)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def log_message(self, format: str, *args: object) -> None:
        print(f"{self.address_string()} - {format % args}", file=sys.stderr, flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8080, type=int)
    parser.add_argument("--api-base-url", default=os.environ.get("KIOSK_API_BASE_URL", ""))
    parser.add_argument("--log-file", default=os.environ.get("KIOSK_LOG_FILE", DEFAULT_LOG_FILE))
    args = parser.parse_args()
    configure_logging(args.log_file)
    root = args.root.resolve()
    if not root.is_dir() or not (root / "index.html").is_file():
        parser.error(f"--root must contain index.html: {root}")
    try:
        api_url = valid_api_url(args.api_base_url)
    except ValueError as error:
        parser.error(str(error))
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")

    handler = lambda *a, **kw: KioskHandler(  # noqa: E731
        *a, directory=str(root), api_url=api_url, **kw
    )
    server = ThreadingHTTPServer((args.host, args.port), handler)
    LOG.info(
        "serving %s on http://%s:%d/ api=%s log=%s connect_timeout=%.1fs read_timeout=%.1fs budget=%.1fs retries=%d",
        root, args.host, args.port, api_url, args.log_file or "(disabled)",
        CONNECT_TIMEOUT_SECONDS, READ_TIMEOUT_SECONDS, TOTAL_BUDGET_SECONDS, len(RETRY_DELAYS_SECONDS),
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
