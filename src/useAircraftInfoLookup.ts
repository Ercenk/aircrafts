import { useEffect, useMemo, useRef, useState } from "react";
import { fetchAircraftInfo, type AircraftInfo } from "./api";

const MAX_CONCURRENT_LOOKUPS = 4;

export type AircraftInfoMap = Map<string, AircraftInfo>;

export const useAircraftInfoLookup = (hexes: string[], enabled = true): AircraftInfoMap => {
  const [infoByHex, setInfoByHex] = useState<AircraftInfoMap>(() => new Map());
  const requestedHexes = useRef(new Set<string>());
  const hexKey = useMemo(() => [...new Set(hexes.map((hex) => hex.toUpperCase()))].sort().join(","), [hexes]);

  useEffect(() => {
    if (!enabled || hexKey === "") return;

    const controller = new AbortController();
    const queue = hexKey.split(",").filter((hex) => !requestedHexes.current.has(hex));
    let nextIndex = 0;

    const runLookup = async (): Promise<void> => {
      while (!controller.signal.aborted && nextIndex < queue.length) {
        const hex = queue[nextIndex];
        nextIndex += 1;
        requestedHexes.current.add(hex);

        try {
          const info = await fetchAircraftInfo(hex, controller.signal, { includeHistory: false, includePhotos: false });
          if (controller.signal.aborted || !info) continue;
          setInfoByHex((current) => {
            const next = new Map(current);
            next.set(hex, info);
            return next;
          });
        } catch (error) {
          if (controller.signal.aborted) return;
          console.error(`Unable to load aircraft owner for ${hex}`, error);
        }
      }
    };

    for (let worker = 0; worker < Math.min(MAX_CONCURRENT_LOOKUPS, queue.length); worker += 1) {
      void runLookup();
    }

    return () => controller.abort();
  }, [enabled, hexKey]);

  return infoByHex;
};
