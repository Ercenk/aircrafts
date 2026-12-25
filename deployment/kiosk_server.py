#!/usr/bin/env python3
"""Small dependency-free SPA server for the Pi kiosk.

The server intentionally binds to loopback by default.  It also publishes a
runtime config endpoint so the FastAPI address can be changed without
rebuilding the Vite bundle.  The app consumes
window.__AIRCRAFT_DASHBOARD_CONFIG__.apiBaseUrl from /config.js.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlencode, urlparse
from urllib.request import Request, urlopen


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
            request = Request(upstream_url, headers={"Accept": self.headers.get("Accept", "application/json")})
            with urlopen(request, timeout=10) as response:
                body = response.read()
                self.send_response(response.status)
                self.send_header("Content-Type", response.headers.get("Content-Type", "application/octet-stream"))
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        except HTTPError as error:
            body = error.read()
            self.send_response(error.code)
            self.send_header("Content-Type", error.headers.get("Content-Type", "application/json"))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except URLError as error:
            body = json.dumps({"detail": f"Upstream API unavailable: {error.reason}"}).encode()
            self.send_response(502)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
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
            request = Request(
                upstream_url,
                headers={
                    "Accept": "application/json",
                    "User-Agent": "AircraftTouchscreenDashboard/0.1 (+https://github.com/Ercenk/aircrafts)",
                },
            )
            with urlopen(request, timeout=10) as response:
                body = response.read()
                self.send_response(response.status)
                self.send_header("Content-Type", response.headers.get("Content-Type", "application/json"))
                self.send_header("Cache-Control", "public, max-age=86400")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        except HTTPError as error:
            body = error.read()
            self.send_response(error.code)
            self.send_header("Content-Type", error.headers.get("Content-Type", "application/json"))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except URLError as error:
            body = json.dumps({"detail": f"{provider} unavailable: {error.reason}"}).encode()
            self.send_response(502)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except OSError as error:
            body = json.dumps({"detail": f"{provider} unavailable: {error}"}).encode()
            self.send_response(502)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:
        print(f"{self.address_string()} - {format % args}", file=sys.stderr, flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8080, type=int)
    parser.add_argument("--api-base-url", default=os.environ.get("KIOSK_API_BASE_URL", ""))
    args = parser.parse_args()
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
    print(f"serving {root} on http://{args.host}:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
