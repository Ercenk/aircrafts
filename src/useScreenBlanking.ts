import { useCallback, useEffect, useRef, useState } from "react";
import type { Aircraft } from "./domain";

export const SCREEN_IDLE_TIMEOUT_MS = 120_000;

export const getMapActivityKey = (aircraft: Aircraft[]): string =>
  aircraft
    .map((item) => [
      item.hex,
      item.latitude,
      item.longitude,
      item.altitude,
      item.speed,
      item.distance,
      item.squawk
    ].join(":"))
    .sort()
    .join("|");

export const useScreenBlanking = (
  aircraft: Aircraft[],
  timeoutMs = SCREEN_IDLE_TIMEOUT_MS
): { isScreenBlank: boolean; wakeScreen: () => void } => {
  const [isScreenBlank, setIsScreenBlank] = useState(false);
  const [activityVersion, setActivityVersion] = useState(0);
  const previousMapActivityRef = useRef(getMapActivityKey(aircraft));
  const mapActivityKey = getMapActivityKey(aircraft);

  const wakeScreen = useCallback(() => {
    setIsScreenBlank(false);
    setActivityVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    if (mapActivityKey !== previousMapActivityRef.current) {
      previousMapActivityRef.current = mapActivityKey;
      wakeScreen();
    }
  }, [mapActivityKey, wakeScreen]);

  useEffect(() => {
    const timeoutId = setTimeout(() => setIsScreenBlank(true), timeoutMs);
    return () => clearTimeout(timeoutId);
  }, [activityVersion, mapActivityKey, timeoutMs]);

  useEffect(() => {
    window.addEventListener("pointerdown", wakeScreen);
    window.addEventListener("keydown", wakeScreen);
    return () => {
      window.removeEventListener("pointerdown", wakeScreen);
      window.removeEventListener("keydown", wakeScreen);
    };
  }, [wakeScreen]);

  return { isScreenBlank, wakeScreen };
};