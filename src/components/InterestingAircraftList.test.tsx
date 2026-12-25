import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { InterestingAircraftList } from "./InterestingAircraftList";
import type { InterestingAircraft } from "../domain";
import { getTopInterestingReason } from "../interestingReasons";

const buildAircraft = (index: number): InterestingAircraft => ({
  hex: `A${index.toString().padStart(5, "0")}`,
  lastFlight: `N${index}`,
  firstSeen: 1788025296,
  lastSeen: 1788025313,
  timesSeen: index,
  reason: "rare_type_HDJT",
  origin: "SNA",
  destination: "SFO"
});

const dispatchPointerEvent = (element: Element, type: string, clientY: number, pointerType = "touch") => {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientY });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: pointerType }
  });
  fireEvent(element, event);
};

const dispatchTouchEvent = (element: Element, type: string, clientY: number) => {
  const event = new Event(type, { bubbles: true });
  Object.defineProperty(event, "touches", {
    value: type === "touchend" || type === "touchcancel" ? [] : [{ clientY }]
  });
  fireEvent(element, event);
};

describe("InterestingAircraftList", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows readable reason labels without changing the watchlist note", () => {
    render(
      <InterestingAircraftList
        aircraft={[{ ...buildAircraft(1), reason: "emergency_squawk_7700, watchlist:Dad's plane, rare_type_HDJT" }]}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={() => undefined}
      />
    );

    expect(screen.getByText("Emergency squawk 7700, Watchlist: Dad's plane, Rare type HDJT")).toBeInTheDocument();
  });

  it("shows the highest-priority reason as a severity pill", () => {
    const reasons = [
      "first_sighting,emergency_squawk_7700,military",
      "helicopter,military",
      "first_time,watchlist:Dad's plane",
      "first_sighting",
      "circling",
      "unknown_reason"
    ];
    render(
      <InterestingAircraftList
        aircraft={reasons.map((reason, index) => ({ ...buildAircraft(index), reason }))}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={() => undefined}
      />
    );

    const rows = screen.getAllByRole("button");
    const pill = (index: number) => rows[index].querySelector(".interesting-badge");
    expect(pill(0)).toHaveTextContent("Emergency");
    expect(pill(0)).toHaveClass("interesting-badge--emergency");
    expect(pill(1)).toHaveTextContent("Military");
    expect(pill(1)).toHaveClass("interesting-badge--military");
    expect(pill(2)).toHaveClass("interesting-badge--watchlist");
    expect(pill(3)).toHaveTextContent("New");
    expect(pill(3)).toHaveClass("interesting-badge--first_sighting");
    expect(pill(4)).toHaveClass("interesting-badge--circling");
    expect(pill(5)).toBeNull();
    expect(screen.queryByText("Interesting")).not.toBeInTheDocument();
    expect(screen.getByText("First sighting, Emergency squawk 7700, Military")).toBeInTheDocument();
  });

  it("treats an emergency squawk without a reason token as emergency", () => {
    expect(getTopInterestingReason("first_sighting", "7600")?.kind).toBe("emergency");
    expect(getTopInterestingReason("first_sighting", "1200")?.kind).toBe("first_sighting");
  });

  it("decodes escaped watchlist notes after splitting reason tokens", () => {
    render(
      <InterestingAircraftList
        aircraft={[{ ...buildAircraft(1), reason: "watchlist:Note%2C 100%25 %252C,military" }]}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={() => undefined}
      />
    );

    expect(screen.getByText("Watchlist: Note, 100% %2C, Military")).toBeInTheDocument();
  });

  it("scrolls by dragging the list and suppresses the click caused by the drag", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-30T06:00:00Z"));
    const onSelect = vi.fn();
    render(
      <InterestingAircraftList
        aircraft={Array.from({ length: 12 }, (_, index) => buildAircraft(index + 1))}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={onSelect}
      />
    );

    const list = screen.getByLabelText("Interesting aircraft");
    const firstRow = screen.getAllByRole("button", { name: /rare type HDJT/i })[0];
    list.scrollTop = 120;

    dispatchPointerEvent(list, "pointerdown", 100, "mouse");
    dispatchPointerEvent(list, "pointermove", 40, "mouse");
    dispatchPointerEvent(list, "pointerup", 40, "mouse");
    fireEvent.click(firstRow);

    expect(list.scrollTop).toBe(180);
    expect(onSelect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1201);
    fireEvent.click(firstRow);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ hex: "A00001" }));
  });

  it("suppresses selection after native touchscreen scrolling", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-30T06:00:00Z"));
    const onSelect = vi.fn();
    render(
      <InterestingAircraftList
        aircraft={Array.from({ length: 12 }, (_, index) => buildAircraft(index + 1))}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={onSelect}
      />
    );

    const list = screen.getByLabelText("Interesting aircraft");
    const firstRow = screen.getAllByRole("button", { name: /rare type HDJT/i })[0];

    dispatchTouchEvent(list, "touchstart", 100);
    dispatchTouchEvent(list, "touchmove", 40);
    dispatchTouchEvent(list, "touchend", 40);
    fireEvent.click(firstRow);

    expect(onSelect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1201);
    fireEvent.click(firstRow);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ hex: "A00001" }));
  });

  it("suppresses selection when native scrolling changes scroll position", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-30T06:00:00Z"));
    const onSelect = vi.fn();
    render(
      <InterestingAircraftList
        aircraft={Array.from({ length: 12 }, (_, index) => buildAircraft(index + 1))}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={onSelect}
      />
    );

    const list = screen.getByLabelText("Interesting aircraft");
    const firstRow = screen.getAllByRole("button", { name: /rare type HDJT/i })[0];

    dispatchTouchEvent(list, "touchstart", 100);
    list.scrollTop = 40;
    dispatchTouchEvent(list, "touchend", 100);
    fireEvent.click(firstRow);

    expect(onSelect).not.toHaveBeenCalled();
  });

  it("keeps row selection working for a tap", () => {
    const onSelect = vi.fn();
    render(
      <InterestingAircraftList
        aircraft={[buildAircraft(1)]}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={onSelect}
      />
    );

    const row = screen.getByRole("button", { name: /N1/ });

    dispatchPointerEvent(row, "pointerdown", 100);
    dispatchPointerEvent(row, "pointerup", 100);
    fireEvent.click(row);

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ hex: "A00001" }));
  });

  it("shows the sighting count and last-seen time in the list row", () => {
    render(
      <InterestingAircraftList
        aircraft={[buildAircraft(1)]}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={vi.fn()}
      />
    );

    expect(screen.getByText("Times seen")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("Last seen")).toBeInTheDocument();
  });
});
