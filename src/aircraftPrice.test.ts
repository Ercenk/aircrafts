import { estimateAircraftPrice, formatEstimatedAircraftPrice } from "./aircraftPrice";

describe("aircraft price estimates", () => {
  it.each([
    ["B38M", 121_600_000],
    ["Boeing 737-8 MAX", 121_600_000],
    ["737NG 932ER/W", 112_600_000],
    ["A320neo", 110_600_000],
    ["SR22T", 1_200_000],
    ["Cessna 172S", 550_000]
  ])("estimates %s", (type, expected) => {
    expect(estimateAircraftPrice(type)).toBe(expected);
  });

  it("omits estimates for unknown types", () => {
    expect(estimateAircraftPrice("UNLISTED MODEL")).toBeNull();
    expect(estimateAircraftPrice(null)).toBeNull();
  });

  it("formats compact inline prices", () => {
    expect(formatEstimatedAircraftPrice(121_600_000)).toBe("~$122M new");
    expect(formatEstimatedAircraftPrice(550_000)).toBe("~$550K new");
  });
});
