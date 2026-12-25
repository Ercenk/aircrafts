import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { Aircraft } from "./domain";
import { routineAircraft } from "./test/fixtures";
import {
  compareInterestingAircraft,
  getInterestingScore,
  useInterestingAutoNav
} from "./useInterestingAutoNav";

const heliAircraft: Aircraft = {
  ...routineAircraft,
  hex: "A00001",
  interesting: true,
  interestingReason: "helicopter",
  distance: 0.8
};

const rareAircraft: Aircraft = {
  ...routineAircraft,
  hex: "A00002",
  interesting: true,
  interestingReason: "rare_type_UH1",
  distance: 0.9
};

const emergencyAircraft: Aircraft = {
  ...routineAircraft,
  hex: "A00003",
  interesting: true,
  interestingReason: "emergency_squawk",
  squawk: "7700",
  distance: 1.2
};

describe("useInterestingAutoNav", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("scoring and ranking", () => {
    it("assigns 0 to non-interesting aircraft", () => {
      expect(getInterestingScore(routineAircraft)).toBe(0);
    });

    it("assigns higher scores to higher priority reasons", () => {
      const emergencyScore = getInterestingScore(emergencyAircraft);
      const rareScore = getInterestingScore(rareAircraft);
      const heliScore = getInterestingScore(heliAircraft);

      expect(emergencyScore).toBeGreaterThan(rareScore);
      expect(rareScore).toBeGreaterThan(heliScore);
      expect(heliScore).toBeGreaterThan(0);
    });

    const scoreFor = (interestingReason: string | null, squawk: string | null = null) =>
      getInterestingScore({ ...routineAircraft, interesting: true, interestingReason, squawk });

    it("does not score unrelated substrings or watchlist note text", () => {
      expect(scoreFor("civil_milestone, watchlisted, follow_up, rare, 7700")).toBe(scoreFor(null));
      expect(scoreFor("watchlist:military 7700")).toBe(scoreFor("watchlist"));
    });

    it("scores trimmed tokens once per category and keeps legacy first sighting", () => {
      const base = scoreFor(null);
      expect(scoreFor(" rare_type_UH1, military , rare_type_HDJT, ")).toBe(
        scoreFor("rare_type_UH1") + scoreFor("military") - base
      );
      expect(scoreFor("first_time")).toBe(scoreFor("first_sighting"));
      expect(scoreFor("many_times")).toBeGreaterThan(base);
      expect(scoreFor("many_times")).toBeLessThan(scoreFor("first_sighting"));
    });

    it("ranks the tracker reasons in the existing priority order", () => {
      const scores = [
        "emergency_general", "military", "watchlist:Local", "rare_type_HDJT",
        "very_low_altitude", "circling", "helicopter", "first_sighting", "many_times"
      ].map((reason) => scoreFor(reason));
      expect(scores).toEqual([...new Set(scores)].sort((a, b) => b - a));
    });

    it.each(["7500", "7600", "7700"])("keeps the squawk %s emergency fallback", (squawk) => {
      const emergency = scoreFor(`emergency_squawk_${squawk}`);
      expect(scoreFor(null, squawk)).toBe(emergency);
      expect(scoreFor(`emergency_squawk_${squawk},emergency_general`, squawk)).toBe(emergency);
    });

    it("breaks ties by distance", () => {
      const closeHeli: Aircraft = { ...heliAircraft, hex: "A00010", distance: 0.3 };
      const farHeli: Aircraft = { ...heliAircraft, hex: "A00011", distance: 0.9 };

      expect(compareInterestingAircraft(closeHeli, farHeli)).toBeLessThan(0);
      expect(compareInterestingAircraft(farHeli, closeHeli)).toBeGreaterThan(0);
    });
  });

  describe("auto navigation hook", () => {
    it("immediately selects an interesting aircraft when it appears", () => {
      const onSelect = vi.fn();
      const onClose = vi.fn();

      const { rerender } = renderHook(
        (props: { aircraft: Aircraft[]; selectedHex: string | null }) =>
          useInterestingAutoNav({
            aircraft: props.aircraft,
            selectedHex: props.selectedHex,
            onSelectAircraft: onSelect,
            onCloseDetail: onClose
          }),
        { initialProps: { aircraft: [routineAircraft], selectedHex: null } }
      );

      expect(onSelect).not.toHaveBeenCalled();

      rerender({ aircraft: [routineAircraft, heliAircraft], selectedHex: null });
      expect(onSelect).toHaveBeenCalledWith(heliAircraft);
    });

    it("switches to a more interesting aircraft when one pops up", () => {
      const onSelect = vi.fn();
      const onClose = vi.fn();

      const { rerender } = renderHook(
        (props: { aircraft: Aircraft[]; selectedHex: string | null }) =>
          useInterestingAutoNav({
            aircraft: props.aircraft,
            selectedHex: props.selectedHex,
            onSelectAircraft: onSelect,
            onCloseDetail: onClose
          }),
        {
          initialProps: {
            aircraft: [heliAircraft],
            selectedHex: heliAircraft.hex
          }
        }
      );

      // Now a more interesting (rare) aircraft appears
      rerender({
        aircraft: [heliAircraft, rareAircraft],
        selectedHex: heliAircraft.hex
      });

      expect(onSelect).toHaveBeenCalledWith(rareAircraft);
    });

    it("switches to the latest aircraft even when it has a lower priority", () => {
      const onSelect = vi.fn();
      const onClose = vi.fn();

      const { rerender } = renderHook(
        (props: { aircraft: Aircraft[]; selectedHex: string | null }) =>
          useInterestingAutoNav({
            aircraft: props.aircraft,
            selectedHex: props.selectedHex,
            onSelectAircraft: onSelect,
            onCloseDetail: onClose
          }),
        {
          initialProps: {
            aircraft: [rareAircraft],
            selectedHex: rareAircraft.hex
          }
        }
      );

      onSelect.mockClear();

      // Less interesting (heli) aircraft appears
      rerender({
        aircraft: [rareAircraft, heliAircraft],
        selectedHex: rareAircraft.hex
      });

      expect(onSelect).toHaveBeenCalledWith(heliAircraft);
    });

    it("switches to remaining interesting aircraft when top aircraft disappears", () => {
      const onSelect = vi.fn();
      const onClose = vi.fn();

      const { rerender } = renderHook(
        (props: { aircraft: Aircraft[]; selectedHex: string | null }) =>
          useInterestingAutoNav({
            aircraft: props.aircraft,
            selectedHex: props.selectedHex,
            onSelectAircraft: onSelect,
            onCloseDetail: onClose
          }),
        {
          initialProps: {
            aircraft: [rareAircraft, heliAircraft],
            selectedHex: rareAircraft.hex
          }
        }
      );

      onSelect.mockClear();

      // Top aircraft (rareAircraft) disappears
      rerender({
        aircraft: [heliAircraft],
        selectedHex: rareAircraft.hex
      });

      expect(onSelect).toHaveBeenCalledWith(heliAircraft);
    });

    it("closes detail view when all interesting aircraft disappear", () => {
      const onSelect = vi.fn();
      const onClose = vi.fn();

      const { rerender } = renderHook(
        (props: { aircraft: Aircraft[]; selectedHex: string | null }) =>
          useInterestingAutoNav({
            aircraft: props.aircraft,
            selectedHex: props.selectedHex,
            onSelectAircraft: onSelect,
            onCloseDetail: onClose
          }),
        {
          initialProps: {
            aircraft: [heliAircraft],
            selectedHex: null as string | null
          }
        }
      );

      expect(onSelect).toHaveBeenCalledWith(heliAircraft);
      expect(onClose).not.toHaveBeenCalled();

      // heliAircraft leaves
      rerender({
        aircraft: [routineAircraft],
        selectedHex: heliAircraft.hex
      });

      expect(onClose).toHaveBeenCalled();
    });

    it("keeps a manually selected historical aircraft open when the live sky is quiet", () => {
      const onSelect = vi.fn();
      const onClose = vi.fn();

      renderHook(() =>
        useInterestingAutoNav({
          aircraft: [],
          selectedHex: "A145F7",
          onSelectAircraft: onSelect,
          onCloseDetail: onClose
        })
      );

      expect(onSelect).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("respects user dismissal and clears dismissal when aircraft leaves range", () => {
      const onSelect = vi.fn();
      const onClose = vi.fn();
      const dismissedHexes = new Set<string>();

      const { rerender } = renderHook(
        (props: { aircraft: Aircraft[]; selectedHex: string | null }) =>
          useInterestingAutoNav({
            aircraft: props.aircraft,
            selectedHex: props.selectedHex,
            onSelectAircraft: onSelect,
            onCloseDetail: onClose,
            userDismissedHexes: dismissedHexes
          }),
        {
          initialProps: {
            aircraft: [routineAircraft],
            selectedHex: null
          }
        }
      );

      // User has dismissed heliAircraft
      dismissedHexes.add(heliAircraft.hex);

      // heliAircraft appears
      rerender({
        aircraft: [routineAircraft, heliAircraft],
        selectedHex: null
      });
      expect(onSelect).not.toHaveBeenCalled();

      // heliAircraft leaves the sky
      rerender({
        aircraft: [routineAircraft],
        selectedHex: null
      });
      expect(dismissedHexes.has(heliAircraft.hex)).toBe(false);

      // heliAircraft returns later as a new sighting
      rerender({
        aircraft: [routineAircraft, heliAircraft],
        selectedHex: null
      });
      expect(onSelect).toHaveBeenCalledWith(heliAircraft);
    });
  });
});
