import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { fetchAircraft, fetchHomePosition } from "./api";
import { STALE_AFTER_MS, shouldShowConnectionError } from "./connectionTolerance";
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

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("loads aircraft and config independently and keeps live data through one failed poll", async () => {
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
    expect(result.current.connection).toBe("live");
    expect(result.current.error).toBeNull();
    expect(result.current.aircraft).toEqual([routineAircraft]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(result.current.connection).toBe("live");
    expect(result.current.aircraft[0].distance).toBe(0.5);
    expect(mockedFetchHomePosition).toHaveBeenCalledTimes(1);
  });

  it("shows an error after three consecutive failures and reports error and recovery", async () => {
    const sendBeacon = vi.fn<(url: string, body: string) => boolean>(() => true);
    vi.stubGlobal("navigator", { ...navigator, sendBeacon });
    mockedFetchAircraft
      .mockResolvedValueOnce([routineAircraft])
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([routineAircraft]);

    const { result } = renderHook(() => useLiveAircraft());
    await flushPromises();
    for (let poll = 0; poll < 2; poll += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      });
    }
    expect(result.current.connection).toBe("live");
    expect(sendBeacon).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(result.current.connection).toBe("error");
    expect(result.current.aircraft).toEqual([routineAircraft]);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sendBeacon.mock.calls[0][1])).toMatchObject({ event: "connection_error", failures: 3 });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(result.current.connection).toBe("live");
    expect(JSON.parse(sendBeacon.mock.calls[1][1])).toMatchObject({ event: "connection_recovered" });
  });

  it("shows an error on a failed poll once data is older than the stale threshold", () => {
    expect(shouldShowConnectionError(1, 0, STALE_AFTER_MS - 1)).toBe(false);
    expect(shouldShowConnectionError(1, 0, STALE_AFTER_MS)).toBe(true);
    expect(shouldShowConnectionError(1, null, STALE_AFTER_MS * 10)).toBe(false);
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
