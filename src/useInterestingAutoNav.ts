import { useEffect, useRef } from "react";
import type { Aircraft } from "./domain";

export const getInterestingScore = (aircraft: Aircraft): number => {
  if (!aircraft.interesting) return 0;
  const reason = aircraft.interestingReason?.toLowerCase() ?? "";
  const squawk = aircraft.squawk ?? "";
  let score = 100;

  if (
    reason.includes("emergency") ||
    reason.includes("7700") ||
    reason.includes("7600") ||
    reason.includes("7500") ||
    squawk === "7700" ||
    squawk === "7600" ||
    squawk === "7500"
  ) {
    score += 1000;
  }

  if (reason.includes("military") || reason.includes("mil") || reason.includes("police") || reason.includes("gov")) {
    score += 800;
  }

  if (reason.includes("watchlist")) {
    score += 700;
  }

  if (reason.includes("rare")) {
    score += 600;
  }

  if (reason.includes("low")) {
    score += 500;
  }

  if (reason.includes("circling") || reason.includes("circle")) {
    score += 400;
  }

  if (reason.includes("helicopter") || reason.includes("heli") || reason.includes("rotor")) {
    score += 300;
  }

  if (reason.includes("first_sighting") || reason.includes("first_seen") || reason.includes("first")) {
    score += 200;
  }

  return score;
};

export const compareInterestingAircraft = (a: Aircraft, b: Aircraft): number => {
  const scoreA = getInterestingScore(a);
  const scoreB = getInterestingScore(b);
  if (scoreA !== scoreB) {
    return scoreB - scoreA;
  }

  if (a.distance !== null && b.distance !== null) {
    if (a.distance !== b.distance) {
      return a.distance - b.distance;
    }
  } else if (a.distance !== null) {
    return -1;
  } else if (b.distance !== null) {
    return 1;
  }

  return a.hex.localeCompare(b.hex);
};

export interface UseInterestingAutoNavParams {
  aircraft: Aircraft[];
  selectedHex: string | null;
  onSelectAircraft: (aircraft: Aircraft) => void;
  onCloseDetail: () => void;
  userDismissedHexes?: Set<string>;
}

export function useInterestingAutoNav({
  aircraft,
  selectedHex,
  onSelectAircraft,
  onCloseDetail,
  userDismissedHexes
}: UseInterestingAutoNavParams): void {
  const seenHexesRef = useRef<Set<string>>(new Set());
  const autoSelectedHexRef = useRef<string | null>(null);

  // Handle interesting aircraft presence & auto display
  useEffect(() => {
    const liveInteresting = aircraft.filter((item) => item.interesting).sort(compareInterestingAircraft);

    // Clean up seen hexes and dismissed hexes that are no longer in the sky
    const currentLiveHexSet = new Set(aircraft.map((item) => item.hex));
    for (const hex of seenHexesRef.current) {
      if (!currentLiveHexSet.has(hex)) {
        seenHexesRef.current.delete(hex);
      }
    }
    if (userDismissedHexes) {
      for (const hex of userDismissedHexes) {
        if (!currentLiveHexSet.has(hex)) {
          userDismissedHexes.delete(hex);
        }
      }
    }

    if (liveInteresting.length > 0) {
      const newInteresting = liveInteresting.filter((item) => !seenHexesRef.current.has(item.hex));
      for (const item of liveInteresting) {
        seenHexesRef.current.add(item.hex);
      }

      const eligibleCandidates = liveInteresting.filter((item) => !userDismissedHexes?.has(item.hex));
      const bestCandidate = eligibleCandidates[0] ?? null;

      if (!bestCandidate) {
        return;
      }

      const newestCandidate = newInteresting
        .filter((item) => !userDismissedHexes?.has(item.hex))
        .sort(compareInterestingAircraft)[0] ?? null;

      if (selectedHex === null) {
        const candidate = newestCandidate ?? bestCandidate;
        if (newestCandidate || autoSelectedHexRef.current === null) {
          autoSelectedHexRef.current = candidate.hex;
          onSelectAircraft(candidate);
        }
      } else {
        const currentSelectedAircraft = aircraft.find((item) => item.hex === selectedHex);
        const currentStillPresent = currentSelectedAircraft !== undefined;

        if (currentStillPresent) {
          if (newestCandidate && newestCandidate.hex !== selectedHex) {
            autoSelectedHexRef.current = newestCandidate.hex;
            onSelectAircraft(newestCandidate);
          } else if (compareInterestingAircraft(bestCandidate, currentSelectedAircraft) < 0) {
            autoSelectedHexRef.current = bestCandidate.hex;
            onSelectAircraft(bestCandidate);
          }
        } else {
          // Displayed aircraft disappeared
          if (bestCandidate) {
            autoSelectedHexRef.current = bestCandidate.hex;
            onSelectAircraft(bestCandidate);
          } else {
            autoSelectedHexRef.current = null;
            onCloseDetail();
          }
        }
      }
    } else {
      // No interesting aircraft in the sky
      if (selectedHex !== null && selectedHex === autoSelectedHexRef.current) {
        autoSelectedHexRef.current = null;
        onCloseDetail();
      }
    }
  }, [aircraft, onCloseDetail, onSelectAircraft, selectedHex, userDismissedHexes]);
}
