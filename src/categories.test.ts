import {
  CATEGORY_IDS,
  categoriesFromLegacyReason,
  formatCategories,
  normalizeCategories,
  resolveCategories
} from "./categories";
import trackerOpenApi from "./test/tracker-openapi-categories.json";

describe("categories", () => {
  it("keeps the built-in order equal to the tracker's CategoryId enum", () => {
    expect([...CATEGORY_IDS]).toEqual(trackerOpenApi.components.schemas.CategoryId.enum);
  });

  it("parses tracker categories, dropping unknown ids, duplicates and blank details", () => {
    expect(
      normalizeCategories([
        { id: "watchlist", label: "Watchlist", details: ["Dad's plane", "Dad's plane", ""] },
        { id: "spaceship", label: "Spaceship", details: [] },
        { id: "watchlist", label: "Watchlist", details: ["again"] },
        { id: "helicopter" }
      ])
    ).toEqual([
      { id: "watchlist", label: "Watchlist", details: ["Dad's plane"] },
      { id: "helicopter", label: "Helicopter", details: [] }
    ]);
    expect(normalizeCategories(undefined)).toBeNull();
  });

  it("prefers tracker categories over legacy tokens, even when empty", () => {
    expect(resolveCategories([], "military")).toEqual({ categories: [], primaryCategory: null });
    expect(resolveCategories(undefined, "military").primaryCategory).toBe("military");
  });

  it("maps legacy tokens to categories in rank order", () => {
    const categories = categoriesFromLegacyReason(
      " many_times, circling, rare_type_HDJT, watchlist:Note%2C 100%25 %252C, very_low_altitude, emergency_squawk_7700, unknown_token, first_time"
    );
    expect(categories.map(({ id }) => id)).toEqual(["emergency", "watchlist", "rare_type", "unusual_behaviour", "new", "regular"]);
    expect(formatCategories(categories, " · ")).toBe(
      "Emergency (squawk 7700) · Watchlist: Note, 100% %2C · Rare type HDJT · Unusual behaviour (circling, very low altitude) · New · Regular"
    );
  });

  it.each([
    ["first_sighting", "new"],
    ["first_time", "new"],
    ["new", "new"],
    ["many_times", "regular"],
    ["regular", "regular"],
    ["police", "police"],
    ["emergency_general", "emergency"]
  ])("maps legacy %s to %s", (token, id) => {
    expect(categoriesFromLegacyReason(token).map((category) => category.id)).toEqual([id]);
  });

  it("ignores unknown legacy tokens and substrings", () => {
    expect(categoriesFromLegacyReason("civil_milestone, watchlisted, rare, 7700")).toEqual([]);
  });

  it("formats details with spaces and the watchlist and rare type exceptions", () => {
    expect(
      formatCategories(
        [
          { id: "notable", label: "Notable", details: ["Historic"] },
          { id: "military", label: "Military", details: ["readsb", "plane-alert"] }
        ],
        ", "
      )
    ).toBe("Notable (Historic), Military (readsb, plane-alert)");
  });
});
