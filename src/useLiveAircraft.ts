import { useEffect, useState } from "react";
import { fetchAircraft, fetchHomePosition } from "./api";
import { reportUiConnectionEvent, shouldShowConnectionError } from "./connectionTolerance";
import type { Aircraft, ConnectionState, HomePosition } from "./domain";

export const POLL_INTERVAL_MS = 5_000;

interface LiveAircraftState {
  aircraft: Aircraft[];
  home: HomePosition | null;
  homeError: string | null;
  connection: ConnectionState;
  lastUpdated: Date | null;
  error: string | null;
}

const initialState: LiveAircraftState = {
  aircraft: [],
  home: null,
  homeError: null,
  connection: "loading",
  lastUpdated: null,
  error: null
};

export const useLiveAircraft = (): LiveAircraftState => {
  const [state, setState] = useState(initialState);

  useEffect(() => {
    const controller = new AbortController();
    let aircraftTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let homeTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let lastSuccessAt: number | null = null;
    let showingError = false;

    const pollAircraft = async (): Promise<void> => {
      try {
        const aircraft = await fetchAircraft(controller.signal);
        if (controller.signal.aborted) return;

        if (showingError) reportUiConnectionEvent({ event: "connection_recovered", source: "aircraft", failures });
        failures = 0;
        showingError = false;
        lastSuccessAt = Date.now();
        setState((current) => ({
          ...current,
          aircraft,
          connection: "live",
          lastUpdated: new Date(),
          error: null
        }));
      } catch (error) {
        if (controller.signal.aborted) return;
        failures += 1;
        if (!shouldShowConnectionError(failures, lastSuccessAt, Date.now())) return;
        const message = error instanceof Error ? error.message : "Unknown API error";
        if (!showingError) reportUiConnectionEvent({ event: "connection_error", source: "aircraft", failures, message });
        showingError = true;
        setState((current) => ({ ...current, connection: "error", error: message }));
      } finally {
        if (!controller.signal.aborted) {
          aircraftTimeoutId = setTimeout(pollAircraft, POLL_INTERVAL_MS);
        }
      }
    };

    const loadHome = async (): Promise<void> => {
      try {
        const home = await fetchHomePosition(controller.signal);
        if (controller.signal.aborted) return;
        setState((current) => ({ ...current, home, homeError: null }));
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : "Unknown config error";
        setState((current) => ({ ...current, homeError: message }));
        homeTimeoutId = setTimeout(loadHome, POLL_INTERVAL_MS);
      }
    };

    void pollAircraft();
    void loadHome();
    return () => {
      controller.abort();
      if (aircraftTimeoutId) clearTimeout(aircraftTimeoutId);
      if (homeTimeoutId) clearTimeout(homeTimeoutId);
    };
  }, []);

  return state;
};
