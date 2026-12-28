import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { InterestingAircraftList } from "./InterestingAircraftList";
import type { InterestingAircraft } from "../domain";
import { CATEGORY_IDS, CATEGORY_LABELS } from "../categories";
import { categorized } from "../test/fixtures";

const buildAircraft = (index: number): InterestingAircraft => ({
  hex: `A${index.toString().padStart(5, "0")}`,
  lastFlight: `N${index}`,
  firstSeen: 1788025296,
  lastSeen: 1788025313,
  ...categorized("rare_type_HDJT"),
  visits30d: index,
  legacyVisits: null,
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

  const renderList = (aircraft: InterestingAircraft[]) =>
    render(
      <InterestingAircraftList
        aircraft={aircraft}
        emptyMessage="No interesting aircraft"
        error={null}
        infoByHex={new Map()}
        loading={false}
        onSelect={() => undefined}
      />
    );

  it("shows a pill for every primary category and none for uncategorized aircraft", () => {
    renderList([
      ...CATEGORY_IDS.map((id, index) => ({
        ...buildAircraft(index),
        categories: [{ id, label: CATEGORY_LABELS[id], details: [] }],
        primaryCategory: id
      })),
      { ...buildAircraft(99), ...categorized(null) }
    ]);

    const rows = screen.getAllByRole("button");
    CATEGORY_IDS.forEach((id, index) => {
      const pill = rows[index].querySelector(".category-pill");
      expect(pill).toHaveTextContent(CATEGORY_LABELS[id]);
      expect(pill).toHaveClass(`category-pill--${id}`);
    });
    expect(rows[CATEGORY_IDS.length].querySelector(".category-pill")).toBeNull();
    expect(screen.queryByText("Interesting")).not.toBeInTheDocument();
  });

  it("lists the remaining categories in the reason column, keeping primary details", () => {
    renderList([
      { ...buildAircraft(1), ...categorized("emergency_squawk_7700, watchlist:Note%2C 100%25 %252C, rare_type_HDJT") },
      { ...buildAircraft(2), ...categorized("military,helicopter,first_sighting") },
      { ...buildAircraft(3), ...categorized("helicopter") }
    ]);

    expect(screen.getByText("Emergency (squawk 7700), Watchlist: Note, 100% %2C, Rare type HDJT")).toBeInTheDocument();
    expect(screen.getByText("Helicopter, New")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("labels 30-day visits on the new tracker and lifetime visits on the old one", () => {
    renderList([
      { ...buildAircraft(1), visits30d: 12, legacyVisits: 300 },
      { ...buildAircraft(2), visits30d: null, legacyVisits: 45 }
    ]);

    expect(screen.getByText("Visits (30 days)").parentElement).toHaveTextContent("12");
    expect(screen.getByText("Visits").parentElement).toHaveTextContent("45");
    expect(screen.queryByText("Times seen")).not.toBeInTheDocument();
    expect(screen.getAllByText("Last seen")).toHaveLength(2);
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
});
