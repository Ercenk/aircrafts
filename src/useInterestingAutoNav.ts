import { useEffect, useRef } from "react";
import { categoryRank, DEFAULT_CATEGORY_ORDER, type CategoryId } from "./categories";
import type { Aircraft } from "./domain";

export const isCategorized = (aircraft: Aircraft): boolean => aircraft.categories.length > 0;

export const compareInterestingAircraft = (
  a: Aircraft,
  b: Aircraft,
  order: readonly CategoryId[] = DEFAULT_CATEGORY_ORDER
): number => {
  const rankA = categoryRank(a.primaryCategory, order);
  const rankB = categoryRank(b.primaryCategory, order);
  if (rankA !== rankB) {
    return rankA - rankB;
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
  categoryOrder?: readonly CategoryId[];
}

export function useInterestingAutoNav({
  aircraft,
  selectedHex,
  onSelectAircraft,
  onCloseDetail,
  userDismissedHexes,
  categoryOrder = DEFAULT_CATEGORY_ORDER
}: UseInterestingAutoNavParams): void {
  const seenHexesRef = useRef<Set<string>>(new Set());
  const autoSelectedHexRef = useRef<string | null>(null);

  // Handle interesting aircraft presence & auto display
  useEffect(() => {
    const compare = (a: Aircraft, b: Aircraft) => compareInterestingAircraft(a, b, categoryOrder);
    const liveInteresting = aircraft.filter(isCategorized).sort(compare);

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
        .sort(compare)[0] ?? null;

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
          } else if (compare(bestCandidate, currentSelectedAircraft) < 0) {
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
  }, [aircraft, categoryOrder, onCloseDetail, onSelectAircraft, selectedHex, userDismissedHexes]);
}
