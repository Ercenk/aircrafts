export const FAILURES_BEFORE_ERROR = 3;
export const STALE_AFTER_MS = 30_000;

export const shouldShowConnectionError = (failures: number, lastSuccessAt: number | null, now: number): boolean =>
  failures >= FAILURES_BEFORE_ERROR || (lastSuccessAt !== null && now - lastSuccessAt >= STALE_AFTER_MS);

interface UiConnectionEvent {
  event: "connection_error" | "connection_recovered";
  source: string;
  failures: number;
  message?: string;
}

// Lets the kiosk server log what the screen shows; silently ignored where no kiosk server exists.
export const reportUiConnectionEvent = (event: UiConnectionEvent): void => {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon("/__kiosk__/ui-event", JSON.stringify(event));
    }
  } catch {
    // Diagnostics must never break polling.
  }
};
