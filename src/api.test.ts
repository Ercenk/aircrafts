import {
  ApiError,
  buildAircraftTypeQueries,
  cleanManufacturer,
  fetchAircraftInfo,
  fetchCategoryOrder,
  isAcceptableAircraftImage,
  mergeInteresting,
  normalizeCurrentAircraft,
  normalizeAircraftInfo,
  normalizeAircraftHistoryInfo,
  normalizeCommunityAircraftInfo,
  normalizeAircraftPhotoInfo,
  normalizeAircraftTypePhotoInfo,
  normalizeCategoryOrder,
  normalizeHomePosition,
  normalizeInterestingAircraft,
  normalizeInterestingHexes
} from "./api";
import { afterEach, vi } from "vitest";
import { DEFAULT_CATEGORY_ORDER } from "./categories";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("API normalization", () => {
  it("normalizes supported field aliases and sorts null distances last", () => {
    const aircraft = normalizeCurrentAircraft({
      aircraft: [
        { hex: "far001", flight: " FAR ", distance_mi: "0.9", alt_baro: 2000 },
        {
          icao24: "near01",
          callsign: "",
          distance_miles: 0.2,
          latitude: "47.6",
          longitude: -122.3,
          ground_speed_kt: 78.5,
          route: { origin: "SNA", destination: "SFO" }
        },
        { hex_code: "none01", distance: null }
      ]
    });

    expect(aircraft.map((item) => item.hex)).toEqual(["NEAR01", "FAR001", "NONE01"]);
    expect(aircraft[0]).toMatchObject({
      callsign: null,
      distance: 0.2,
      latitude: 47.6,
      longitude: -122.3,
      speed: 78.5,
      origin: "SNA",
      destination: "SFO"
    });
  });

  it("reads tracker categories and visits from the live payload", () => {
    const [aircraft] = normalizeCurrentAircraft({
      aircraft: [
        {
          hex: "abc123",
          categories: [
            { id: "police", label: "Police", details: ["Police Forces"] },
            { id: "regular", label: "Regular", details: [] }
          ],
          primary_category: "police",
          visits_30d: 12,
          interesting_reason: "police,regular"
        }
      ]
    });

    expect(aircraft).toMatchObject({ primaryCategory: "police", visits30d: 12 });
    expect(aircraft.categories.map(({ id }) => id)).toEqual(["police", "regular"]);
  });

  it("derives categories from legacy reasons and live emergency squawks", () => {
    const aircraft = normalizeCurrentAircraft({
      aircraft: [
        { hex: "abc123", is_interesting: true },
        { hex: "def456", interesting_reason: "first_sighting,rare_type_HDJT" },
        { hex: "fed789", squawk: "7700", interesting_reason: "helicopter" }
      ]
    });

    expect(aircraft.map(({ hex, primaryCategory, visits30d }) => ({ hex, primaryCategory, visits30d }))).toEqual([
      { hex: "ABC123", primaryCategory: null, visits30d: null },
      { hex: "DEF456", primaryCategory: "rare_type", visits30d: null },
      { hex: "FED789", primaryCategory: "emergency", visits30d: null }
    ]);
    expect(aircraft[2].categories[0].details).toEqual(["squawk_7700"]);
  });

  it("fills live categories from the interesting list only when the live payload has none", () => {
    const aircraft = normalizeCurrentAircraft([
      { hex: "a768ad", distance: 0.1, squawk: "7600" },
      { hex: "b00001", distance: 0.2, interesting_reason: "military" }
    ]);
    const interesting = normalizeInterestingAircraft({
      aircraft: [
        { hex: "a768ad", interesting_reason: "first_sighting,rare_type_HDJT" },
        { hex: "b00001", interesting_reason: "helicopter" }
      ]
    });
    const merged = mergeInteresting(
      aircraft,
      new Map(interesting.map((item) => [item.hex, { categories: item.categories, visits30d: item.visits30d }]))
    );

    expect(merged.map((item) => item.categories.map(({ id }) => id))).toEqual([
      ["emergency", "rare_type", "new"],
      ["military"]
    ]);
    expect(merged[0].primaryCategory).toBe("emergency");
  });

  it("reads visits from new and old interesting summaries", () => {
    const [current, oldWithVisits, oldSamples] = normalizeInterestingAircraft({
      aircraft: [
        { hex: "a00001", last_seen: 3, categories: [], visits_30d: 4, visit_count: 40, times_seen: 400 },
        { hex: "a00002", last_seen: 2, visit_count: 6, times_seen: 60 },
        { hex: "a00003", last_seen: 1, times_seen: 7 }
      ]
    });

    expect([current, oldWithVisits, oldSamples].map(({ visits30d, legacyVisits }) => [visits30d, legacyVisits])).toEqual([
      [4, 40],
      [null, 6],
      [null, 7]
    ]);
  });

  it("orders /categories definitions by rank and ignores unknown ids", () => {
    expect(
      normalizeCategoryOrder({
        categories: [
          { id: "military", label: "Military", rank: 3 },
          { id: "future_thing", label: "Future", rank: 2 },
          { id: "emergency", label: "Emergency", rank: 1 }
        ]
      })
    ).toEqual(["emergency", "military"]);
  });

  it("falls back to the built-in category order when /categories is missing", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Not Found", { status: 404 }));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await expect(fetchCategoryOrder()).resolves.toEqual(DEFAULT_CATEGORY_ORDER);
  });
  it("normalizes structured origin and destination airport objects from interesting aircraft", () => {
    expect(
      normalizeInterestingAircraft({
        aircraft: [
          {
            hex: "ad1560",
            last_flight: "JBU700",
            first_seen: 1788074243.206593,
            last_seen: 1788074275.4788456,
            times_seen: 7,
            interesting_reason: "first_sighting,rare_type_A321",
            origin: {
              iata_code: "LAX",
              icao_code: "KLAX",
              municipality: "Los Angeles",
              name: "Los Angeles International Airport"
            },
            destination: {
              iata_code: "FLL",
              icao_code: "KFLL",
              municipality: "Fort Lauderdale",
              name: "Fort Lauderdale Hollywood International Airport"
            }
          }
        ]
      })
    ).toEqual([
      expect.objectContaining({
        hex: "AD1560",
        lastFlight: "JBU700",
        origin: "LAX",
        destination: "FLL"
      })
    ]);
  });

  it("normalizes latest telemetry from aircraft history for KOW25-style summaries", () => {
    expect(
      normalizeAircraftHistoryInfo({
        hex: "a066a8",
        summary: {
          hex: "a066a8",
          last_flight: "KOW25",
          interesting_reason: "first_sighting"
        },
        sightings: [
          {
            id: 1803,
            hex: "a066a8",
            flight: "KOW25",
            lat: 33.551594,
            lon: -117.705231,
            altitude_ft: 8375,
            ground_speed_kt: 305,
            squawk: "7261",
            distance_miles: 2.5,
            seen_at: 1788104057.4009936
          },
          {
            id: 1804,
            hex: "a066a8",
            flight: "KOW25",
            lat: 33.55275,
            lon: -117.696926,
            altitude_ft: 8550,
            ground_speed_kt: 306.1,
            squawk: "7261",
            distance_miles: 2.8599679119134174,
            seen_at: 1788104062.450225
          }
        ]
      })
    ).toMatchObject({
      callsign: "KOW25",
      latitude: 33.55275,
      longitude: -117.696926,
      altitude: 8550,
      speed: 306.1,
      squawk: "7261",
      distance: 2.8599679119134174
    });
  });

  it("infers a registration when the tracked flight is a US N-number", () => {
    expect(
      normalizeAircraftHistoryInfo({
        summary: { last_flight: "N24PA" },
        sightings: [{ flight: "N24PA", seen_at: 1788105905 }]
      })
    ).toMatchObject({
      callsign: "N24PA",
      registration: "N24PA"
    });
  });

  it("accepts an interesting wrapper and a nested photo object", () => {
    const [aircraft] = normalizeCurrentAircraft([
      { hex: "abc123", photo: { image_url: "https://images.example/abc123.jpg" } }
    ]);
    expect(aircraft.photoUrl).toBe("https://images.example/abc123.jpg");
    expect([...normalizeInterestingHexes({ interesting: ["abc123"] })]).toEqual(["ABC123"]);
  });

  it("normalizes the documented aircraft info response", () => {
    expect(
      normalizeAircraftInfo({
        hex: "a145f7",
        registration: "N181SD",
        manufacturer: "Bell",
        type_code: "UH1",
        type_name: "UH-1V Iroquois",
        owner: "Orange County Sheriffs Office",
        origin_airport: "KSNA",
        destination_airport: "KSFO",
        photo_url: null,
        photo_thumb_url: "https://images.example/thumb.jpg"
      })
    ).toEqual({
      registration: "N181SD",
      manufacturer: "Bell",
      type: "UH-1V Iroquois",
      owner: "Orange County Sheriffs Office",
      origin: "KSNA",
      destination: "KSFO",
      photoUrl: "https://images.example/thumb.jpg",
      photoKind: "exact",
      photoTitle: null,
      photos: [{ url: "https://images.example/thumb.jpg", kind: "exact", title: null }]
    });
  });

  it("normalizes HexDB and PlaneSpotters-style enrichment fields", () => {
    expect(
      normalizeAircraftInfo({
        Registration: "N577CS",
        Manufacturer: "Honda Aircraft Company",
        ICAOTypeCode: "HDJT",
        Type: "Honda Jet HA-420 Elite",
        RegisteredOwners: "PPM Aviation LLC",
      })
    ).toEqual({
      registration: "N577CS",
      manufacturer: "Honda Aircraft Company",
      type: "Honda Jet HA-420 Elite",
      owner: "PPM Aviation LLC",
      origin: null,
      destination: null,
      photoUrl: null,
      photoKind: null,
      photoTitle: null,
      photos: []
    });

    expect(
      normalizeAircraftPhotoInfo({
        photos: [
          {
            thumbnail: { src: "https://planespotters.example/thumb.jpg" },
            thumbnail_large: { src: "https://planespotters.example/large.jpg" }
          }
        ]
      })
    ).toEqual({
      photoUrl: "https://planespotters.example/large.jpg",
      photoKind: "exact",
      photoTitle: null,
      photos: [
        { url: "https://planespotters.example/large.jpg", kind: "exact", title: null },
        { url: "https://planespotters.example/thumb.jpg", kind: "exact", title: null }
      ]
    });
  });

  it("keeps every distinct photo candidate from multi-photo enrichment responses", () => {
    expect(
      normalizeAircraftPhotoInfo({
        photos: [
          {
            thumbnail_large: { src: "https://planespotters.example/first-large.jpg" },
            thumbnail: { src: "https://planespotters.example/first-thumb.jpg" }
          },
          {
            thumbnail_large: { src: "https://planespotters.example/second-large.jpg" }
          }
        ]
      }).photos
    ).toEqual([
      { url: "https://planespotters.example/first-large.jpg", kind: "exact", title: null },
      { url: "https://planespotters.example/first-thumb.jpg", kind: "exact", title: null },
      { url: "https://planespotters.example/second-large.jpg", kind: "exact", title: null }
    ]);
  });

  it("recovers exact-aircraft metadata from a PlaneSpotters canonical photo link", () => {
    expect(
      normalizeAircraftPhotoInfo({
        photos: [{
          thumbnail_large: { src: "https://planespotters.example/n313ur.jpg" },
          link: "https://www.planespotters.net/photo/1908208/n313ur-american-airlines-boeing-737-8-max"
        }]
      })
    ).toMatchObject({
      registration: "N313UR",
      manufacturer: "Boeing",
      type: "Boeing 737-8 MAX",
      owner: "American Airlines"
    });
  });

  it("keeps original and thumbnail Wikimedia candidates across all matching pages", () => {
    expect(
      normalizeAircraftTypePhotoInfo({
        query: {
          pages: {
            second: {
              index: 2,
              title: "Second aircraft",
              original: { source: "https://upload.wikimedia.org/second-original.jpg" }
            },
            first: {
              index: 1,
              title: "First aircraft",
              original: { source: "https://upload.wikimedia.org/first-original.jpg" },
              thumbnail: { source: "https://upload.wikimedia.org/first-thumb.jpg" }
            }
          }
        }
      }).photos
    ).toEqual([
      { url: "https://upload.wikimedia.org/first-original.jpg", kind: "type", title: "First aircraft" },
      { url: "https://upload.wikimedia.org/first-thumb.jpg", kind: "type", title: "First aircraft" },
      { url: "https://upload.wikimedia.org/second-original.jpg", kind: "type", title: "Second aircraft" }
    ]);
  });

  it("filters out non-aircraft media and unsupported document formats from Wikimedia results", () => {
    expect(cleanManufacturer("Hawker Beechcraft Corp")).toBe("Hawker Beechcraft");
    expect(cleanManufacturer("Hawker Beechcraft Corp.")).toBe("Hawker Beechcraft");
    expect(cleanManufacturer("The Boeing Company")).toBe("Boeing");
    expect(cleanManufacturer("Honda Aircraft Company")).toBe("Honda Aircraft");
    expect(cleanManufacturer("Airbus S.A.S.")).toBe("Airbus");
    expect(cleanManufacturer("ALS Management LLC")).toBe("ALS Management");

    expect(buildAircraftTypeQueries("Hawker Beechcraft Corp", "Premier IA")).toEqual([
      "Hawker Beechcraft Premier IA aircraft",
      "Hawker Beechcraft Premier IA",
      "Premier IA aircraft",
      "Premier IA"
    ]);

    expect(isAcceptableAircraftImage("File:Hawker Beechcraft Chalet (MAKS 2011).jpg", "https://upload.wikimedia.org/chalet.jpg")).toBe(false);
    expect(isAcceptableAircraftImage("File:Document.pdf", "https://upload.wikimedia.org/doc.pdf")).toBe(false);
    expect(isAcceptableAircraftImage("File:Logo.svg", "https://upload.wikimedia.org/logo.svg")).toBe(false);
    expect(isAcceptableAircraftImage("File:Hawker Beechcraft 390 Premier IA.jpg", "https://upload.wikimedia.org/plane.jpg")).toBe(true);

    const filtered = normalizeAircraftTypePhotoInfo({
      query: {
        pages: {
          chalet: {
            index: 1,
            title: "File:Hawker Beechcraft Chalet Pavilion.jpg",
            original: { source: "https://upload.wikimedia.org/chalet.jpg" }
          },
          doc: {
            index: 2,
            title: "File:Manual.pdf",
            original: { source: "https://upload.wikimedia.org/manual.pdf" }
          },
          plane: {
            index: 3,
            title: "File:Hawker Beechcraft 390 Premier IA AN1420552.jpg",
            original: { source: "https://upload.wikimedia.org/plane.jpg" }
          }
        }
      }
    });

    expect(filtered.photoUrl).toBe("https://upload.wikimedia.org/plane.jpg");
    expect(filtered.photos).toEqual([
      { url: "https://upload.wikimedia.org/plane.jpg", kind: "type", title: "File:Hawker Beechcraft 390 Premier IA AN1420552.jpg" }
    ]);
  });

  it("normalizes database fields supplied by community live-data APIs", () => {
    expect(
      normalizeCommunityAircraftInfo({
        ac: [{
          hex: "a066a8",
          flight: "KOW25",
          r: "N125DZ",
          t: "C750",
          desc: "CESSNA 750 Citation X",
          own: "Mountain Aviation",
          alt_baro: 8550,
          gs: 306.1
        }]
      })
    ).toMatchObject({
      callsign: "KOW25",
      registration: "N125DZ",
      type: "CESSNA 750 Citation X",
      owner: "Mountain Aviation",
      altitude: 8550,
      speed: 306.1
    });
  });

  it("fills individual missing metadata fields instead of stopping at a partial backend record", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/aircraft/A066A8/info")) {
        return Response.json({ registration: "N125DZ", manufacturer: "Cessna" });
      }
      if (url === "/enrichment/hexdb/A066A8") {
        return Response.json({ Type: "Citation X" });
      }
      if (url === "/enrichment/adsbdb/A066A8") {
        return Response.json({ response: { aircraft: { registered_owner: "Mountain Aviation" } } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(fetchAircraftInfo("A066A8", undefined, { includePhotos: false })).resolves.toMatchObject({
      registration: "N125DZ",
      manufacturer: "Cessna",
      type: "Citation X",
      owner: "Mountain Aviation"
    });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      "/aircraft/A066A8/info",
      "/enrichment/hexdb/A066A8",
      "/enrichment/adsbdb/A066A8"
    ]);
  });

  it("uses community APIs as final metadata fallbacks", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/aircraft/A066A8/info") || url.includes("/hexdb/") || url.includes("/adsbdb/")) {
        return new Response(null, { status: 404 });
      }
      if (url === "/enrichment/adsb-lol/A066A8") {
        return Response.json({ ac: [{ r: "N125DZ", desc: "Citation X", own: "Mountain Aviation" }] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(fetchAircraftInfo("A066A8", undefined, { includePhotos: false })).resolves.toMatchObject({
      registration: "N125DZ",
      type: "Citation X",
      owner: "Mountain Aviation"
    });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain("/enrichment/adsb-lol/A066A8");
  });

  it("continues to enrichment providers when the backend detail service fails", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/aircraft/AB019E/info")) {
        return new Response(JSON.stringify({ detail: "upstream unavailable" }), { status: 502 });
      }
      if (url === "/enrichment/hexdb/AB019E") {
        return new Response(null, { status: 404 });
      }
      if (url === "/enrichment/adsbdb/AB019E") {
        return Response.json({
          response: {
            aircraft: {
              type: "SR22T",
              manufacturer: "Cirrus",
              registration: "N808WW",
              registered_owner: "MGE III LLC"
            }
          }
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await expect(fetchAircraftInfo("AB019E", undefined, { includePhotos: false })).resolves.toMatchObject({
      registration: "N808WW",
      manufacturer: "Cirrus",
      type: "SR22T",
      owner: "MGE III LLC"
    });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      "/aircraft/AB019E/info",
      "/enrichment/hexdb/AB019E",
      "/enrichment/adsbdb/AB019E"
    ]);
  });

  it("falls back to PlaneSpotters registration photos after HexDB provides registration", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/aircraft/A768AD/info")) {
        return new Response(JSON.stringify({ detail: "No info found for this aircraft" }), { status: 404 });
      }
      if (url.endsWith("/aircraft/A768AD/history?since_hours=24")) {
        return new Response(JSON.stringify({ detail: "No history found for this aircraft" }), { status: 404 });
      }
      if (url === "/enrichment/hexdb/A768AD") {
        return Response.json({
          Registration: "N577CS",
          Manufacturer: "Honda Aircraft Company",
          Type: "Honda Jet HA-420 Elite",
          RegisteredOwners: "PPM Aviation LLC"
        });
      }
      if (url === "/enrichment/planespotters/hex/A768AD") {
        return Response.json({ photos: [] });
      }
      if (url === "/enrichment/planespotters/reg/N577CS") {
        return Response.json({
          photos: [{ thumbnail_large: { src: "https://planespotters.example/n577cs.jpg" } }]
        });
      }
      if (url.startsWith("/enrichment/wikimedia/")) {
        return Response.json({ query: { pages: {} } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(fetchAircraftInfo("A768AD")).resolves.toMatchObject({
      registration: "N577CS",
      manufacturer: "Honda Aircraft Company",
      type: "Honda Jet HA-420 Elite",
      owner: "PPM Aviation LLC",
      photoUrl: "https://planespotters.example/n577cs.jpg"
    });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      "/aircraft/A768AD/info",
      "/enrichment/hexdb/A768AD",
      "/enrichment/planespotters/hex/A768AD",
      "/enrichment/planespotters/reg/N577CS",
      "/enrichment/wikimedia/registration/N577CS"
    ]);
  });

  it("falls back to a representative type photo when exact photos are unavailable", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/aircraft/A70436/info")) {
        return Response.json({
          registration: "N551MA",
          manufacturer: "DAHER-SOCATA",
          type_name: "TBM 850",
          owner: "Two Fives LLC"
        });
      }
      if (url === "/enrichment/planespotters/hex/A70436" || url === "/enrichment/planespotters/reg/N551MA") {
        return Response.json({ photos: [] });
      }
      if (url === "/enrichment/wikimedia/registration/N551MA") {
        return Response.json({ query: { pages: {} } });
      }
      if (url === "/enrichment/wikimedia/type/DAHER-SOCATA%20TBM%20850%20aircraft") {
        return Response.json({
          query: {
            pages: {
              "4591876": {
                index: 1,
                title: "SOCATA TBM",
                original: { source: "https://upload.wikimedia.org/tbm.jpg" }
              }
            }
          }
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(fetchAircraftInfo("A70436")).resolves.toMatchObject({
      registration: "N551MA",
      type: "TBM 850",
      photoUrl: "https://upload.wikimedia.org/tbm.jpg",
      photoKind: "type",
      photoTitle: "SOCATA TBM"
    });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      "/aircraft/A70436/info",
      "/enrichment/planespotters/hex/A70436",
      "/enrichment/planespotters/reg/N551MA",
      "/enrichment/wikimedia/registration/N551MA",
      "/enrichment/wikimedia/type/DAHER-SOCATA%20TBM%20850%20aircraft"
    ]);
  });

  it("sanitizes corporate manufacturer suffixes and resolves aircraft photos for N936JG", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/aircraft/ACFCC2/info")) {
        return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
      }
      if (url === "/enrichment/hexdb/ACFCC2") {
        return Response.json({
          ModeS: "ACFCC2",
          Registration: "N936JG",
          Manufacturer: "Hawker Beechcraft Corp",
          ICAOTypeCode: "PRM1",
          Type: "Premier IA",
          RegisteredOwners: "ALS Management LLC"
        });
      }
      if (url === "/enrichment/planespotters/hex/ACFCC2" || url === "/enrichment/planespotters/reg/N936JG") {
        return Response.json({ photos: [] });
      }
      if (url === "/enrichment/wikimedia/registration/N936JG") {
        return Response.json({ query: { pages: {} } });
      }
      if (url === "/enrichment/wikimedia/type/Hawker%20Beechcraft%20Premier%20IA%20aircraft") {
        return Response.json({
          query: {
            pages: {
              "1420552": {
                index: 1,
                title: "File:Hawker Beechcraft 390 Premier IA AN1420552.jpg",
                original: { source: "https://upload.wikimedia.org/premier1a.jpg" }
              }
            }
          }
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(fetchAircraftInfo("ACFCC2")).resolves.toMatchObject({
      registration: "N936JG",
      manufacturer: "Hawker Beechcraft Corp",
      type: "Premier IA",
      owner: "ALS Management LLC",
      photoUrl: "https://upload.wikimedia.org/premier1a.jpg",
      photoKind: "type",
      photoTitle: "File:Hawker Beechcraft 390 Premier IA AN1420552.jpg"
    });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      "/aircraft/ACFCC2/info",
      "/enrichment/hexdb/ACFCC2",
      "/enrichment/planespotters/hex/ACFCC2",
      "/enrichment/planespotters/reg/N936JG",
      "/enrichment/wikimedia/registration/N936JG",
      "/enrichment/wikimedia/type/Hawker%20Beechcraft%20Premier%20IA%20aircraft"
    ]);
  });

  it("falls back to ADSBDB metadata when backend and HexDB do not know the aircraft", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/aircraft/A066A8/info") || url === "/enrichment/hexdb/A066A8") {
        return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
      }
      if (url === "/enrichment/adsbdb/A066A8") {
        return Response.json({
          response: {
            aircraft: {
              type: "Citation X",
              icao_type: "C750",
              manufacturer: "Cessna",
              mode_s: "A066A8",
              registration: "N125DZ",
              registered_owner: "Mountain Aviation"
            }
          }
        });
      }
      if (url === "/enrichment/planespotters/hex/A066A8" || url === "/enrichment/planespotters/reg/N125DZ") {
        return Response.json({ photos: [] });
      }
      if (url === "/enrichment/wikimedia/type/Cessna%20Citation%20X%20aircraft") {
        return Response.json({ query: { pages: {} } });
      }
      if (url === "/enrichment/wikimedia/registration/N125DZ") {
        return Response.json({ query: { pages: {} } });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(fetchAircraftInfo("A066A8")).resolves.toMatchObject({
      registration: "N125DZ",
      manufacturer: "Cessna",
      type: "Citation X",
      owner: "Mountain Aviation"
    });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain("/enrichment/adsbdb/A066A8");
  });

  it("loads aircraft history only when requested", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/aircraft/A066A8/info")) {
        return new Response(JSON.stringify({ detail: "No info found for this aircraft" }), { status: 404 });
      }
      if (url.endsWith("/aircraft/A066A8/history?since_hours=24")) {
        return Response.json({
          hex: "a066a8",
          summary: { last_flight: "KOW25" },
          sightings: [
            {
              flight: "KOW25",
              lat: 33.55275,
              lon: -117.696926,
              altitude_ft: 8550,
              ground_speed_kt: 306.1,
              squawk: "7261",
              distance_miles: 2.86,
              seen_at: 1788104062.450225
            }
          ]
        });
      }
      if (url === "/enrichment/hexdb/A066A8") {
        return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
      }
      if (
        url === "/enrichment/adsbdb/A066A8" ||
        url === "/enrichment/adsb-lol/A066A8"
      ) {
        return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
      }
      if (url === "/enrichment/planespotters/hex/A066A8") {
        return Response.json({ photos: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    await expect(fetchAircraftInfo("A066A8", undefined, { includeHistory: true })).resolves.toMatchObject({
      callsign: "KOW25",
      altitude: 8550,
      speed: 306.1,
      squawk: "7261",
      latitude: 33.55275,
      longitude: -117.696926
    });
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain("/aircraft/A066A8/history?since_hours=24");
  });

  it("normalizes nested home coordinates", () => {
    expect(normalizeHomePosition({ home: { latitude: "47.6", lng: -122.3 } })).toEqual({
      latitude: 47.6,
      longitude: -122.3
    });
  });

  it("rejects malformed payloads instead of treating them as empty", () => {
    expect(() => normalizeCurrentAircraft({ status: "ok" })).toThrow(ApiError);
    expect(() => normalizeCurrentAircraft([{ flight: "NOHEX" }])).toThrow("missing a hex identifier");
    expect(() => normalizeHomePosition({ latitude: 47.6 })).toThrow("missing home coordinates");
  });

  it("keeps multiple missing-distance records in stable input order", () => {
    const aircraft = normalizeCurrentAircraft([{ hex: "first" }, { hex: "second" }]);
    expect(aircraft.map((item) => item.hex)).toEqual(["FIRST", "SECOND"]);
  });
});
