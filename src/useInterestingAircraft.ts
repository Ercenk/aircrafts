import { useEffect, useState } from "react";
import { fetchInterestingAircraft } from "./api";
import { reportUiConnectionEvent, shouldShowConnectionError } from "./connectionTolerance";
import type { ConnectionState, InterestingAircraft } from "./domain";
import { POLL_INTERVAL_MS } from "./useLiveAircraft";

export const ALL_INTERESTING_HOURS = 24 * 365 * 20;

interface InterestingAircraftState {
  aircraft: InterestingAircraft[];
  connection: ConnectionState;
  error: string | null;
  lastUpdated: Date | null;
}

const initialState: InterestingAircraftState = {
  aircraft: [],
  connection: "loading",
  error: null,
  lastUpdated: null
};

export const useInterestingAircraft = (sinceHours: number, enabled = true): InterestingAircraftState => {
  const [state, setState] = useState(initialState);

  useEffect(() => {
    if (!enabled) {
      setState(initialState);
      return;
    }

    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let lastSuccessAt: number | null = null;
    let showingError = false;
    setState(initialState);

    const poll = async (): Promise<void> => {
      try {
        const aircraft = await fetchInterestingAircraft(sinceHours, controller.signal);
        if (controller.signal.aborted) return;
        if (showingError) reportUiConnectionEvent({ event: "connection_recovered", source: "interesting", failures });
        failures = 0;
        showingError = false;
        lastSuccessAt = Date.now();
        setState({ aircraft, connection: "live", error: null, lastUpdated: new Date() });
      } catch (error) {
        if (controller.signal.aborted) return;
        failures += 1;
        if (!shouldShowConnectionError(failures, lastSuccessAt, Date.now())) return;
        const message = error instanceof Error ? error.message : "Unknown interesting aircraft error";
        if (!showingError) reportUiConnectionEvent({ event: "connection_error", source: "interesting", failures, message });
        showingError = true;
        setState((current) => ({ ...current, connection: "error", error: message }));
      } finally {
        if (!controller.signal.aborted) timeoutId = setTimeout(poll, POLL_INTERVAL_MS);
      }
    };

    void poll();
    return () => {
      controller.abort();
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [enabled, sinceHours]);

  return state;
};
