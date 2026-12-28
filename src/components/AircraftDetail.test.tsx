import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { fetchAircraftInfo } from "../api";
import { AircraftDetail } from "./AircraftDetail";
import { categorized, routineAircraft } from "../test/fixtures";

vi.mock("../api", () => ({ fetchAircraftInfo: vi.fn() }));

const mockedFetchAircraftInfo = vi.mocked(fetchAircraftInfo);

describe("AircraftDetail", () => {
  beforeEach(() => {
    mockedFetchAircraftInfo.mockReset();
    mockedFetchAircraftInfo.mockResolvedValue(null);
  });

  it("renders identity, enrichment, and live values", async () => {
    render(<AircraftDetail aircraft={routineAircraft} onBack={() => undefined} />);

    expect(screen.getByText("Cessna")).toBeInTheDocument();
    expect(screen.getByText("172S")).toBeInTheDocument();
    expect(screen.getByText("~$550K new")).toBeInTheDocument();
    expect(screen.getByText("2,100 ft")).toBeInTheDocument();
    expect(screen.getByText("125 kt")).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute("src", routineAircraft.photoUrl);
    expect(screen.queryByText("Categories")).not.toBeInTheDocument();
    expect(document.querySelector(".category-pill")).toBeNull();
    expect(screen.queryByText("Aircraft info")).not.toBeInTheDocument();
    await waitFor(() => expect(mockedFetchAircraftInfo).toHaveBeenCalled());
  });

  it("shows the primary category pill, every category and the 30-day visits", async () => {
    render(
      <AircraftDetail
        aircraft={{
          ...routineAircraft,
          ...categorized(" first_time, rare_type_HDJT, watchlist:Dad's plane, emergency_general, very_low_altitude ")
        }}
        visits={{ label: "Visits (30 days)", value: 7 }}
        onBack={() => undefined}
      />
    );

    expect(document.querySelector(".category-pill")).toHaveTextContent("Emergency");
    expect(document.querySelector(".category-pill")).toHaveClass("category-pill--emergency");
    expect(screen.queryByText("Interesting")).not.toBeInTheDocument();
    expect(screen.getByText("Categories")).toBeInTheDocument();
    expect(screen.getByText(
      "Emergency (general) · Watchlist: Dad's plane · Rare type HDJT · Unusual behaviour (very low altitude) · New"
    )).toBeInTheDocument();
    expect(screen.getByText("Visits (30 days)").nextElementSibling).toHaveTextContent("7");
    await waitFor(() => expect(mockedFetchAircraftInfo).toHaveBeenCalled());
  });
  it("loads and renders backend aircraft info when detail opens", async () => {
    mockedFetchAircraftInfo.mockResolvedValue({
      registration: "N181SD",
      manufacturer: "Bell",
      type: "UH-1V Iroquois",
      owner: "Orange County Sheriffs Office",
      photoUrl: "https://images.example/n181sd.jpg"
    });

    render(
      <AircraftDetail
        aircraft={{ ...routineAircraft, registration: null, manufacturer: null, type: null, owner: null, photoUrl: null }}
        onBack={() => undefined}
      />
    );

    expect(await screen.findByText("N181SD")).toBeInTheDocument();
    expect(screen.getByText("UH-1V Iroquois")).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://images.example/n181sd.jpg");
    expect(screen.queryByText("Aircraft info")).not.toBeInTheDocument();
    expect(mockedFetchAircraftInfo).toHaveBeenCalledWith(routineAircraft.hex, expect.any(AbortSignal), {
      includeHistory: true
    });
  });

  it("renders HexDB and PlaneSpotters-style detail data normalized by the API layer", async () => {
    mockedFetchAircraftInfo.mockResolvedValue({
      registration: "N577CS",
      manufacturer: "Honda Aircraft Company",
      type: "Honda Jet HA-420 Elite",
      owner: "PPM Aviation LLC",
      photoUrl: "https://planespotters.example/large.jpg"
    });

    render(
      <AircraftDetail
        aircraft={{ ...routineAircraft, registration: null, manufacturer: null, type: null, owner: null, photoUrl: null }}
        onBack={() => undefined}
      />
    );

    expect(await screen.findByText("Honda Jet HA-420 Elite")).toBeInTheDocument();
    expect(screen.getByText("Honda Aircraft Company")).toBeInTheDocument();
    expect(screen.getByText("PPM Aviation LLC")).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://planespotters.example/large.jpg");
  });

  it("labels representative type photos clearly", async () => {
    mockedFetchAircraftInfo.mockResolvedValue({
      type: "TBM 850",
      photoUrl: "https://upload.wikimedia.org/tbm.jpg",
      photoKind: "type",
      photoTitle: "SOCATA TBM"
    });

    render(<AircraftDetail aircraft={{ ...routineAircraft, photoUrl: null, photoKind: null }} onBack={() => undefined} />);

    expect(await screen.findByText("Representative type photo: SOCATA TBM")).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute("alt", "TBM 850 representative aircraft type");
  });

  it("shows an explicit status when backend info has not been enriched yet", async () => {
    mockedFetchAircraftInfo.mockResolvedValue(null);
    render(<AircraftDetail aircraft={{ ...routineAircraft, photoUrl: null }} onBack={() => undefined} />);

    expect(screen.getByText("Searching for a photo...")).toBeInTheDocument();
    expect(await screen.findByText("No photo available")).toBeInTheDocument();
  });

  it("uses the no-photo state for missing and failed photos", async () => {
    const { rerender } = render(
      <AircraftDetail aircraft={{ ...routineAircraft, photoUrl: null }} onBack={() => undefined} />
    );
    expect(screen.getByText("Searching for a photo...")).toBeInTheDocument();
    expect(await screen.findByText("No photo available")).toBeInTheDocument();

    rerender(<AircraftDetail aircraft={routineAircraft} onBack={() => undefined} />);
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByText("No photo available")).toBeInTheDocument();
  });

  it("tries the next fallback photo when an image fails", async () => {
    mockedFetchAircraftInfo.mockResolvedValue({
      photoUrl: "https://images.example/first.jpg",
      photoKind: "exact",
      photos: [
        { url: "https://images.example/first.jpg", kind: "exact", title: null },
        { url: "https://upload.wikimedia.org/type.jpg", kind: "type", title: "Cessna 172" }
      ]
    });

    render(
      <AircraftDetail aircraft={{ ...routineAircraft, photoUrl: null, photoKind: null }} onBack={() => undefined} />
    );

    const image = await screen.findByRole("img");
    expect(image).toHaveAttribute("src", "https://images.example/first.jpg");
    fireEvent.error(image);
    await waitFor(() => {
      expect(screen.getByRole("img")).toHaveAttribute("src", "https://upload.wikimedia.org/type.jpg");
      expect(screen.getByText("Representative type photo: Cessna 172")).toBeInTheDocument();
    });
  });
});
