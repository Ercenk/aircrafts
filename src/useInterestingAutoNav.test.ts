import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { CATEGORY_IDS, type CategoryId } from "./categories";
import type { Aircraft } from "./domain";
import { categorized, routineAircraft } from "./test/fixtures";
import {
  compareInterestingAircraft,
  useInterestingAutoNav
} from "./useInterestingAutoNav";

const heliAircraft: Aircraft = {
  ...routineAircraft,
  hex: "A00001",
  ...categorized("helicopter"),
  distance: 0.8
};

const rareAircraft: Aircraft = {
  ...routineAircraft,
  hex: "A00002",
  ...categorized("rare_type_UH1"),
  distance: 0.9
};

const emergencyAircraft: Aircraft = {
  ...routineAircraft,
  hex: "A00003",
  ...categorized(null, "7700"),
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

  describe("ranking", () => {
    const withPrimary = (hex: string, primaryCategory: CategoryId, distance: number | null = 1): Aircraft => ({
      ...routineAircraft,
      hex,
      distance,
      categories: [{ id: primaryCategory, label: primaryCategory, details: [] }],
      primaryCategory
    });

    it("orders by primary category rank using the built-in order", () => {
      const sorted = [...CATEGORY_IDS]
        .reverse()
        .map((id, index) => withPrimary(`B${index}`, id))
        .sort((a, b) => compareInterestingAircraft(a, b));
      expect(sorted.map(({ primaryCategory }) => primaryCategory)).toEqual([...CATEGORY_IDS]);
    });

    it("orders by the rank loaded from /categories when available", () => {
      const order: CategoryId[] = ["helicopter", ...CATEGORY_IDS.filter((id) => id !== "helicopter")];
      expect(compareInterestingAircraft(heliAircraft, emergencyAircraft, order)).toBeLessThan(0);
      expect(compareInterestingAircraft(heliAircraft, emergencyAircraft)).toBeGreaterThan(0);
    });

    it("ranks by primary category, then known and nearer distance, then hex", () => {
      const sorted = [
        withPrimary("C4", "military", null),
        withPrimary("C3", "military", 2),
        withPrimary("C2", "military", 1),
        withPrimary("C1", "military", 1),
        withPrimary("C0", "watchlist", 9)
      ].sort((a, b) => compareInterestingAircraft(a, b));
      expect(sorted.map(({ hex }) => hex)).toEqual(["C0", "C1", "C2", "C3", "C4"]);
    });

    it("makes a live emergency squawk the primary category", () => {
      expect(categorized("helicopter,new", "7600").primaryCategory).toBe("emergency");
      expect(categorized("helicopter,new", "1200").primaryCategory).toBe("helicopter");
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
