import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { fetchAircraft, fetchHomePosition } from "./api";
import { home, routineAircraft } from "./test/fixtures";
import { POLL_INTERVAL_MS, useLiveAircraft } from "./useLiveAircraft";

vi.mock("./api", () => ({
  fetchAircraft: vi.fn(),
  fetchHomePosition: vi.fn()
}));

const mockedFetchAircraft = vi.mocked(fetchAircraft);
const mockedFetchHomePosition = vi.mocked(fetchHomePosition);

const flushPromises = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("useLiveAircraft", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockedFetchAircraft.mockReset();
    mockedFetchHomePosition.mockReset();
    mockedFetchHomePosition.mockResolvedValue(home);
  });

  afterEach(() => vi.useRealTimers());

  it("loads aircraft and config independently and recovers after aircraft failure", async () => {
    mockedFetchAircraft
      .mockResolvedValueOnce([routineAircraft])
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([{ ...routineAircraft, distance: 0.5 }]);

    const { result } = renderHook(() => useLiveAircraft());
    await flushPromises();
    expect(result.current.connection).toBe("live");
    expect(mockedFetchHomePosition).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(result.current.connection).toBe("error");
    expect(result.current.aircraft).toEqual([routineAircraft]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(result.current.connection).toBe("live");
    expect(result.current.aircraft[0].distance).toBe(0.5);
    expect(mockedFetchHomePosition).toHaveBeenCalledTimes(1);
  });

  it("keeps live list data and retries when config fails independently", async () => {
    mockedFetchAircraft.mockResolvedValue([routineAircraft]);
    mockedFetchHomePosition
      .mockRejectedValueOnce(new Error("config offline"))
      .mockResolvedValueOnce(home);

    const { result } = renderHook(() => useLiveAircraft());
    await flushPromises();
    expect(result.current.connection).toBe("live");
    expect(result.current.aircraft).toEqual([routineAircraft]);
    expect(result.current.home).toBeNull();
    expect(result.current.homeError).toBe("config offline");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(result.current.home).toEqual(home);
    expect(result.current.homeError).toBeNull();
  });

  it("aborts and clears future polling on unmount", async () => {
    mockedFetchAircraft.mockResolvedValue([routineAircraft]);
    const { unmount } = renderHook(() => useLiveAircraft());
    await flushPromises();
    const callsBeforeUnmount = mockedFetchAircraft.mock.calls.length;

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    });
    expect(mockedFetchAircraft).toHaveBeenCalledTimes(callsBeforeUnmount);
  });
});
