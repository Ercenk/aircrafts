import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import App from "./App";
import type { Aircraft, ConnectionState, InterestingAircraft } from "./domain";
import { categorized, home, interestingAircraft as liveInterestingAircraft, routineAircraft } from "./test/fixtures";
import { useInterestingAircraft } from "./useInterestingAircraft";
import { useLiveAircraft } from "./useLiveAircraft";

vi.mock("./api", () => ({
  fetchAircraftInfo: vi.fn().mockResolvedValue(null),
  fetchCategoryOrder: vi.fn().mockReturnValue(new Promise(() => undefined))
}));
vi.mock("./useLiveAircraft", () => ({ useLiveAircraft: vi.fn() }));
vi.mock("./useInterestingAircraft", () => ({ useInterestingAircraft: vi.fn() }));

const mockedUseLiveAircraft = vi.mocked(useLiveAircraft);
const mockedUseInterestingAircraft = vi.mocked(useInterestingAircraft);

const olderSighting: InterestingAircraft = {
  hex: "A145F7",
  lastFlight: "N181SD",
  firstSeen: 1788018378,
  lastSeen: 1788022913,
  ...categorized("helicopter"),
  visits30d: 32,
  legacyVisits: 320,
  origin: "SNA",
  destination: "LAX"
};

const newerSighting: InterestingAircraft = {
  hex: "A768AD",
  lastFlight: "N577CS",
  firstSeen: 1788025296,
  lastSeen: 1788025313,
  ...categorized("first_sighting,rare_type_HDJT"),
  visits30d: 4,
  legacyVisits: 40,
  origin: "SNA",
  destination: "SFO"
};

const setLiveState = (
  aircraft: Aircraft[] = [],
  history: InterestingAircraft[] = [],
  connection: ConnectionState = "live"
) => {
  mockedUseLiveAircraft.mockReturnValue({
    aircraft,
    home,
    homeError: null,
    connection,
    lastUpdated: connection === "loading" ? null : new Date("2026-08-29T18:00:00Z"),
    error: connection === "error" ? "offline" : null
  });
  mockedUseInterestingAircraft.mockReturnValue({
    aircraft: history,
    connection,
    error: connection === "error" ? "offline" : null,
    lastUpdated: new Date("2026-08-29T18:00:00Z")
  });
};

describe("dashboard", () => {
  it("shows one 30-day interesting-aircraft list and no Map view", () => {
    setLiveState([]);
    render(<App />);

    expect(mockedUseInterestingAircraft).toHaveBeenCalledWith(720);
    expect(screen.getByText("No interesting aircraft in the last 30 days")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Map" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "List" })).not.toBeInTheDocument();
  });

  it("renders the 30-day feed in descending last-seen order with 30-day visit counts", () => {
    setLiveState([], [newerSighting, olderSighting]);
    render(<App />);

    const rows = screen.getAllByRole("button").filter((button) => button.classList.contains("aircraft-row"));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("N577CS");
    expect(rows[0]).toHaveTextContent("4");
    expect(rows[1]).toHaveTextContent("N181SD");
    expect(rows[1]).toHaveTextContent("32");
  });

  it("opens details from the list and shows the 30-day visit count", async () => {
    const user = userEvent.setup();
    setLiveState([], [olderSighting]);
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /N181SD/ }));
    expect(screen.getByRole("heading", { name: "N181SD" })).toBeInTheDocument();
    expect(screen.getByText("Visits (30 days)")).toBeInTheDocument();
    expect(screen.getByText("32")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to previous view" }));
    expect(screen.getByRole("button", { name: /N181SD/ })).toBeInTheDocument();
  });

  it("automatically opens the latest live interesting aircraft and returns to the list when it leaves", () => {
    const emergencyAircraft: Aircraft = {
      ...routineAircraft,
      hex: "AF9999",
      callsign: "VIPER01",
      ...categorized(null, "7700"),
      squawk: "7700"
    };

    setLiveState([routineAircraft], [newerSighting, olderSighting]);
    const { rerender } = render(<App />);
    expect(screen.getByRole("button", { name: /N577CS/ })).toBeInTheDocument();

    setLiveState([routineAircraft, liveInterestingAircraft], [newerSighting, olderSighting]);
    rerender(<App />);
    expect(screen.getByRole("heading", { name: "AE1234" })).toBeInTheDocument();

    setLiveState([routineAircraft, liveInterestingAircraft, emergencyAircraft], [newerSighting, olderSighting]);
    rerender(<App />);
    expect(screen.getByRole("heading", { name: "VIPER01" })).toBeInTheDocument();

    setLiveState([routineAircraft], [newerSighting, olderSighting]);
    rerender(<App />);
    expect(screen.getByRole("button", { name: /N577CS/ })).toBeInTheDocument();
  });

  it("searches the 30-day list by flight or tail number", async () => {
    const user = userEvent.setup();
    setLiveState([], [newerSighting, olderSighting]);
    render(<App />);

    await user.type(screen.getByLabelText("Search tail or flight"), "n181sd");
    expect(screen.getByRole("button", { name: /N181SD/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /N577CS/ })).not.toBeInTheDocument();
  });

  it("blanks after two unchanged minutes and wakes on touch or live activity", () => {
    vi.useFakeTimers();
    try {
      setLiveState([], [newerSighting]);
      const { rerender } = render(<App />);

      act(() => {
        vi.advanceTimersByTime(120_000);
      });
      fireEvent.pointerDown(screen.getByRole("button", { name: "Wake display" }));
      expect(screen.getByRole("button", { name: /N577CS/ })).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(120_000);
      });
      setLiveState([routineAircraft], [newerSighting]);
      rerender(<App />);
      expect(screen.queryByRole("button", { name: "Wake display" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("labels stale data", () => {
    setLiveState([], [newerSighting], "error");
    const { rerender } = render(<App />);
    expect(screen.getByRole("status")).toHaveTextContent("Connection error - retrying");

    setLiveState([], [], "error");
    rerender(<App />);
    expect(screen.getByText("Interesting aircraft unavailable")).toBeInTheDocument();
  });
});
