import type { Aircraft, HomePosition, InterestingAircraft } from "./domain";
import {
  DEFAULT_CATEGORY_ORDER,
  isCategoryId,
  resolveCategories,
  withEmergencySquawk,
  type Category,
  type CategoryId
} from "./categories";

export class ApiError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ApiError";
  }
}

type UnknownRecord = Record<string, unknown>;

export interface AircraftPhoto {
  url: string;
  kind: "exact" | "type";
  title: string | null;
}

export type AircraftInfo = Partial<
  Pick<
    Aircraft,
    | "callsign"
    | "latitude"
    | "longitude"
    | "altitude"
    | "speed"
    | "distance"
    | "squawk"
    | "registration"
    | "manufacturer"
    | "type"
    | "owner"
    | "origin"
    | "destination"
    | "photoUrl"
    | "photoKind"
    | "photoTitle"
  >
> & {
  photos?: AircraftPhoto[];
};

const getApiBaseUrl = (): string => {
  const runtimeUrl = window.__AIRCRAFT_DASHBOARD_CONFIG__?.apiBaseUrl;
  const buildUrl = import.meta.env.VITE_API_BASE_URL;
  return (runtimeUrl ?? buildUrl ?? "").replace(/\/+$/, "");
};

const collectPhotoUrls = (value: unknown): string[] => {
  const directUrl = nullableString(value);
  if (directUrl) return [directUrl];
  if (Array.isArray(value)) {
    return [...new Set(value.flatMap(collectPhotoUrls))];
  }
  if (!isRecord(value)) return [];

  const urls: string[] = [];
  for (const key of [
    "thumbnail_large",
    "large",
    "original",
    "medium",
    "thumbnail",
    "image",
    "imageinfo",
    "thumburl",
    "url",
    "src",
    "source",
    "image_url",
    "photo_url",
    "photoUrl"
  ]) {
    urls.push(...collectPhotoUrls(value[key]));
  }
  return [...new Set(urls)];
};

const nullablePhotoUrl = (value: unknown): string | null => collectPhotoUrls(value)[0] ?? null;

const collectRecordPhotoUrls = (record: UnknownRecord, keys: string[]): string[] =>
  [...new Set(keys.flatMap((key) => collectPhotoUrls(record[key])))];

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const firstValue = (record: UnknownRecord, keys: string[]): unknown => {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) {
      return record[key];
    }
  }
  return null;
};

const nullableString = (value: unknown): string | null => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof value === "number") return String(value);
  return null;
};

const nullableNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const registrationFromCallsign = (value: string | null): string | null => {
  if (!value) return null;
  const normalized = value.replace(/\s+/g, "").toUpperCase();
  return /^N[0-9][0-9A-Z]{1,4}$/.test(normalized) ? normalized : null;
};

const routeOriginKeys = [
  "origin",
  "from",
  "origin_airport",
  "originAirport",
  "origin_iata",
  "origin_icao",
  "departure",
  "departure_airport",
  "departureAirport",
  "departure_iata",
  "departure_icao"
];

const routeDestinationKeys = [
  "destination",
  "dest",
  "to",
  "destination_airport",
  "destinationAirport",
  "destination_iata",
  "destination_icao",
  "arrival",
  "arrival_airport",
  "arrivalAirport",
  "arrival_iata",
  "arrival_icao"
];

const airportLabel = (value: unknown): string | null => {
  const direct = nullableString(value);
  if (direct) return direct;
  if (!isRecord(value)) return null;

  return nullableString(
    firstValue(value, [
      "iata_code",
      "iataCode",
      "iata",
      "icao_code",
      "icaoCode",
      "icao",
      "name",
      "municipality",
      "city"
    ])
  );
};

const routeEndpoint = (record: UnknownRecord, keys: string[], routeIndex: 0 | 1): string | null => {
  const direct = airportLabel(firstValue(record, keys));
  if (direct) return direct;

  const route = firstValue(record, ["route", "Route"]);
  if (Array.isArray(route)) return airportLabel(route[routeIndex === 0 ? 0 : route.length - 1]);
  if (isRecord(route)) return airportLabel(firstValue(route, keys));
  if (typeof route === "string") {
    const parts = route
      .split(/\s*(?:->|→|-|–|—|to)\s*/i)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length >= 2) return parts[routeIndex === 0 ? 0 : parts.length - 1];
  }
  return null;
};

const extractArray = (payload: unknown, label: string): unknown[] => {
  if (Array.isArray(payload)) return payload;
  if (isRecord(payload)) {
    const candidate = firstValue(payload, ["aircraft", "interesting", "results", "items", "data"]);
    if (Array.isArray(candidate)) return candidate;
  }
  throw new ApiError(`${label} response does not contain an aircraft array`);
};

const normalizeHex = (record: UnknownRecord): string | null =>
  nullableString(firstValue(record, ["hex", "icao", "icao24", "hex_code"]))?.toUpperCase() ?? null;

export const normalizeAircraft = (value: unknown): Aircraft => {
  if (!isRecord(value)) throw new ApiError("Aircraft entry must be an object");
  const hex = normalizeHex(value);
  if (!hex) throw new ApiError("Aircraft entry is missing a hex identifier");

  const squawk = nullableString(firstValue(value, ["squawk"]));
  const { categories, primaryCategory } = resolveCategories(
    value.categories,
    nullableString(firstValue(value, ["interesting_reason", "reason"])),
    squawk
  );

  return {
    hex,
    callsign: nullableString(firstValue(value, ["flight", "callsign", "call_sign"])),
    latitude: nullableNumber(firstValue(value, ["lat", "latitude"])),
    longitude: nullableNumber(firstValue(value, ["lon", "lng", "longitude"])),
    altitude: nullableNumber(firstValue(value, ["altitude", "alt_baro", "altitude_ft"])),
    speed: nullableNumber(firstValue(value, ["speed", "gs", "ground_speed", "ground_speed_kt"])),
    distance: nullableNumber(firstValue(value, ["distance", "distance_mi", "distance_miles"])),
    squawk,
    registration:
      nullableString(firstValue(value, ["registration", "reg", "tail_number"])) ??
      registrationFromCallsign(nullableString(firstValue(value, ["flight", "callsign", "call_sign"]))),
    manufacturer: nullableString(firstValue(value, ["manufacturer", "manufacturer_name"])),
    type: nullableString(firstValue(value, ["type", "type_code", "aircraft_type", "model"])),
    owner: nullableString(firstValue(value, ["owner", "operator"])),
    origin: routeEndpoint(value, routeOriginKeys, 0),
    destination: routeEndpoint(value, routeDestinationKeys, 1),
    photoUrl: nullablePhotoUrl(firstValue(value, ["photo_url", "photoUrl", "photo"])),
    photoKind: nullablePhotoUrl(firstValue(value, ["photo_url", "photoUrl", "photo"])) ? "exact" : null,
    photoTitle: null,
    categories,
    primaryCategory,
    visits30d: nullableNumber(value.visits_30d)
  };
};

export const normalizeCurrentAircraft = (payload: unknown): Aircraft[] =>
  extractArray(payload, "Current aircraft")
    .map(normalizeAircraft)
    .sort((left, right) => {
      if (left.distance === null && right.distance === null) return 0;
      if (left.distance === null) return 1;
      if (right.distance === null) return -1;
      return left.distance - right.distance;
    });

export const normalizeInterestingHexes = (payload: unknown): Set<string> => {
  const values = extractArray(payload, "Interesting aircraft");
  const hexes = new Set<string>();

  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      hexes.add(value.trim().toUpperCase());
    } else if (isRecord(value)) {
      const hex = normalizeHex(value);
      if (hex) hexes.add(hex);
    }
  }
  return hexes;
};

interface InterestingCategoryFacts {
  categories: Category[];
  visits30d: number | null;
}

const normalizeInterestingCategories = (payload: unknown): Map<string, InterestingCategoryFacts> =>
  new Map(
    normalizeInterestingAircraft(payload).map((item) => [item.hex, { categories: item.categories, visits30d: item.visits30d }])
  );

export const normalizeInterestingAircraft = (payload: unknown): InterestingAircraft[] =>
  extractArray(payload, "Interesting aircraft")
    .map((value) => {
      if (typeof value === "string") {
        return {
          hex: value.trim().toUpperCase(),
          lastFlight: null,
          firstSeen: null,
          lastSeen: null,
          categories: [],
          primaryCategory: null,
          visits30d: null,
          legacyVisits: null,
          origin: null,
          destination: null
        };
      }
      if (!isRecord(value)) throw new ApiError("Interesting aircraft entry must be an object or hex string");
      const hex = normalizeHex(value);
      if (!hex) throw new ApiError("Interesting aircraft entry is missing a hex identifier");
      return {
        hex,
        lastFlight: nullableString(firstValue(value, ["last_flight", "flight", "callsign"])),
        firstSeen: nullableNumber(firstValue(value, ["first_seen", "firstSeen"])),
        lastSeen: nullableNumber(firstValue(value, ["last_seen", "lastSeen", "seen_at"])),
        ...resolveCategories(value.categories, nullableString(firstValue(value, ["interesting_reason", "reason"]))),
        visits30d: nullableNumber(value.visits_30d),
        legacyVisits: nullableNumber(firstValue(value, ["visit_count", "times_seen", "timesSeen"])),
        origin: routeEndpoint(value, routeOriginKeys, 0),
        destination: routeEndpoint(value, routeDestinationKeys, 1)
      };
    })
    .sort((left, right) => (right.lastSeen ?? 0) - (left.lastSeen ?? 0));

/** Fills categories the live payload lacks (old tracker) from the interesting list, keeping the live squawk fallback. */
export const mergeInteresting = (aircraft: Aircraft[], interesting: Map<string, InterestingCategoryFacts>): Aircraft[] =>
  aircraft.map((item) => {
    const facts = interesting.get(item.hex);
    if (!facts) return item;
    const onlySquawkFallback =
      item.categories.length === 1 &&
      item.categories[0].id === "emergency" &&
      item.categories[0].details.join() === `squawk_${item.squawk}`;
    const categories =
      item.categories.length > 0 && !onlySquawkFallback ? item.categories : withEmergencySquawk(facts.categories, item.squawk);
    return {
      ...item,
      categories,
      primaryCategory: categories[0]?.id ?? null,
      visits30d: item.visits30d ?? facts.visits30d
    };
  });

export const normalizeHomePosition = (payload: unknown): HomePosition => {
  if (!isRecord(payload)) throw new ApiError("Config response must be an object");
  const nestedHome = isRecord(payload.home) ? payload.home : payload;
  const latitude = nullableNumber(firstValue(nestedHome, ["lat", "latitude", "home_lat", "home_latitude"]));
  const longitude = nullableNumber(
    firstValue(nestedHome, ["lon", "lng", "longitude", "home_lon", "home_longitude"])
  );

  if (latitude === null || longitude === null) {
    throw new ApiError("Config response is missing home coordinates");
  }
  return { latitude, longitude };
};

const fetchJson = async (path: string, signal?: AbortSignal): Promise<unknown> => {
  let response: Response;
  const url = /^https?:\/\//i.test(path) || path.startsWith("/enrichment/") ? path : `${getApiBaseUrl()}${path}`;
  try {
    response = await fetch(url, {
      signal,
      headers: { Accept: "application/json" }
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(`Unable to reach ${path}`, { cause: error });
  }

  if (!response.ok) throw new ApiError(`${path} returned HTTP ${response.status}`);
  try {
    return await response.json();
  } catch (error) {
    throw new ApiError(`${path} did not return valid JSON`, { cause: error });
  }
};

export const normalizeAircraftInfo = (payload: unknown): AircraftInfo => {
  if (!isRecord(payload)) throw new ApiError("Aircraft info response must be an object");
  const source = isRecord(payload.response) && isRecord(payload.response.aircraft) ? payload.response.aircraft : payload;
  const photoUrls = collectRecordPhotoUrls(
    source,
    ["photo_url", "photo_thumb_url", "photoUrl", "photo", "photos", "url_photo", "url_photo_thumbnail"]
  );
  const photos = photoUrls.map((url) => ({ url, kind: "exact" as const, title: null }));
  const photoUrl = photos[0]?.url ?? null;
  return {
    registration: nullableString(firstValue(source, ["registration", "reg", "tail_number", "Registration"])),
    manufacturer: nullableString(firstValue(source, ["manufacturer", "manufacturer_name", "Manufacturer"])),
    type: nullableString(firstValue(source, ["type_name", "type", "Type", "type_code", "ICAOTypeCode", "icao_type", "aircraft_type", "model"])),
    owner: nullableString(firstValue(source, ["owner", "operator", "RegisteredOwners", "registered_owner"])),
    origin: routeEndpoint(source, routeOriginKeys, 0),
    destination: routeEndpoint(source, routeDestinationKeys, 1),
    photoUrl,
    photoKind: photoUrl ? "exact" : null,
    photoTitle: null,
    photos
  };
};

export const normalizeAircraftPhotoInfo = (payload: unknown): AircraftInfo => {
  if (!isRecord(payload)) throw new ApiError("Aircraft photo response must be an object");
  const photoRecords = Array.isArray(payload.photos) ? payload.photos.filter(isRecord) : [];
  const photos = collectRecordPhotoUrls(
    payload,
    ["photos", "photo_url", "photo_thumb_url", "photoUrl", "photo"]
  ).map((url) => ({ url, kind: "exact" as const, title: null }));
  const photoUrl = photos[0]?.url ?? null;
  const canonicalLink = nullableString(firstValue(photoRecords[0] ?? {}, ["link", "url"]));
  const slug = canonicalLink?.split("?")[0].split("/").filter(Boolean).at(-1)?.toLowerCase() ?? "";
  const registrationMatch = slug.match(/^(n\d{1,5}[a-z]{0,2})-(.+)$/);
  const slugParts = registrationMatch?.[2].split("-") ?? [];
  const manufacturers: Record<string, string> = {
    airbus: "Airbus",
    beechcraft: "Beechcraft",
    bell: "Bell",
    boeing: "Boeing",
    bombardier: "Bombardier",
    cessna: "Cessna",
    cirrus: "Cirrus",
    dassault: "Dassault",
    embraer: "Embraer",
    gulfstream: "Gulfstream",
    honda: "Honda",
    lockheed: "Lockheed",
    piper: "Piper",
    pilatus: "Pilatus",
    robinson: "Robinson",
    socata: "Socata"
  };
  const manufacturerIndex = slugParts.findIndex((part) => manufacturers[part] !== undefined);
  const manufacturer = manufacturerIndex >= 0 ? manufacturers[slugParts[manufacturerIndex]] : null;
  const titleCase = (parts: string[]): string =>
    parts
      .map((part) => /^\d+$/.test(part) || ["max", "neo"].includes(part) ? part.toUpperCase() : `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
      .join(" ");
  const model = manufacturerIndex >= 0 ? titleCase(slugParts.slice(manufacturerIndex + 1)) : "";
  const type = manufacturer && model
    ? `${manufacturer} ${model}`.replace(/\b(\d{3}) (\d)\b/, "$1-$2")
    : null;
  const owner = manufacturerIndex > 0 ? titleCase(slugParts.slice(0, manufacturerIndex)) : null;
  return {
    ...(registrationMatch ? { registration: registrationMatch[1].toUpperCase() } : {}),
    ...(manufacturer ? { manufacturer } : {}),
    ...(type ? { type } : {}),
    ...(owner ? { owner } : {}),
    photoUrl,
    photoKind: photoUrl ? "exact" : null,
    photoTitle: null,
    photos
  };
};

const NON_AIRCRAFT_MEDIA_PATTERN =
  /\b(chalet|pavilion|booth|stand|exhibition hall|crowd|portrait|headstone|grave|tomb|statue|bust|logo|emblem|insignia|seal|coat of arms|flag|roundel|diagram|chart|graph|blueprint|schematic|map|document|certificate|manual|patent|brochure|register|receipt|ticket|coin|stamp|medal|plaque|banknote|currency)\b/i;

const isLikelyPhotoUrl = (url: string): boolean => {
  const cleanUrl = url.split("?")[0].toLowerCase();
  return !/\.(pdf|svg|tif|tiff|djvu|webm|mp4|ogv|gif|doc|docx|txt|json)$/i.test(cleanUrl);
};

export const isAcceptableAircraftImage = (title: string | null, url: string): boolean => {
  if (!isLikelyPhotoUrl(url)) return false;
  if (title && NON_AIRCRAFT_MEDIA_PATTERN.test(title)) return false;
  return true;
};

export const cleanManufacturer = (value: string | null): string | null => {
  if (!value) return null;
  const cleaned = value
    .trim()
    .replace(/^The\s+/i, "")
    .replace(/(?:,\s*)?(?:\b(corp(?:\.|oration)?|inc(?:\.|orporated)?|llc|ltd\.?|limited|company|gmbh|sas|nv|ag|kg|spa)\b|\b(?:co|sa|spa|nv|llc|sas)\.|\b(?:[A-Za-z]\.){2,})/gi, "")
    .replace(/[,\s.-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || null;
};

export const buildAircraftTypeQueries = (manufacturer: string | null, type: string | null): string[] => {
  const cleanMfg = cleanManufacturer(manufacturer);
  const cleanType = type ? type.trim().replace(/\s+/g, " ") : null;
  if (!cleanMfg && !cleanType) return [];

  const queries = new Set<string>();

  if (cleanMfg && cleanType) {
    const startsWithMfg = cleanType.toLowerCase().startsWith(cleanMfg.toLowerCase());
    const combined = startsWithMfg ? cleanType : `${cleanMfg} ${cleanType}`;
    queries.add(`${combined} aircraft`);
    queries.add(combined);
    if (!startsWithMfg) {
      queries.add(`${cleanType} aircraft`);
      queries.add(cleanType);
    }
  } else if (cleanType) {
    queries.add(`${cleanType} aircraft`);
    queries.add(cleanType);
  } else if (cleanMfg) {
    queries.add(`${cleanMfg} aircraft`);
  }

  return [...queries].map((q) => q.trim().replace(/\s+/g, " ")).filter((q) => q.length >= 2);
};

export const normalizeAircraftTypePhotoInfo = (payload: unknown): AircraftInfo => {
  if (!isRecord(payload)) throw new ApiError("Aircraft type photo response must be an object");
  const pages = isRecord(payload.query) && isRecord(payload.query.pages) ? Object.values(payload.query.pages) : [];
  const photos = pages
    .filter(isRecord)
    .sort((left, right) => {
      const leftIndex = nullableNumber(left.index) ?? Number.MAX_SAFE_INTEGER;
      const rightIndex = nullableNumber(right.index) ?? Number.MAX_SAFE_INTEGER;
      return leftIndex - rightIndex;
    })
    .flatMap((page) => {
      const title = nullableString(page.title);
      return collectRecordPhotoUrls(page, ["original", "thumbnail", "imageinfo"])
        .filter((url) => isAcceptableAircraftImage(title, url))
        .map((url) => ({
          url,
          kind: "type" as const,
          title
        }));
    })
    .filter((photo, index, all) => all.findIndex((candidate) => candidate.url === photo.url) === index);
  const primaryPhoto = photos[0] ?? null;
  return {
    photoUrl: primaryPhoto?.url ?? null,
    photoKind: primaryPhoto ? "type" : null,
    photoTitle: primaryPhoto?.title ?? null,
    photos
  };
};

export const normalizeCommunityAircraftInfo = (payload: unknown): AircraftInfo => {
  if (!isRecord(payload)) throw new ApiError("Community aircraft response must be an object");
  const aircraft = firstValue(payload, ["ac", "aircraft"]);
  const source = Array.isArray(aircraft) ? aircraft.find(isRecord) : isRecord(aircraft) ? aircraft : payload;
  if (!source) return {};

  return {
    callsign: nullableString(firstValue(source, ["flight", "callsign"])),
    latitude: nullableNumber(firstValue(source, ["lat", "latitude"])),
    longitude: nullableNumber(firstValue(source, ["lon", "longitude"])),
    altitude: nullableNumber(firstValue(source, ["alt_baro", "altitude", "altitude_ft"])),
    speed: nullableNumber(firstValue(source, ["gs", "speed", "ground_speed_kt"])),
    squawk: nullableString(source.squawk),
    registration: nullableString(firstValue(source, ["r", "registration", "reg"])),
    manufacturer: nullableString(firstValue(source, ["manufacturer", "manufacturer_name"])),
    type: nullableString(firstValue(source, ["desc", "type_name", "model", "t", "type"])),
    owner: nullableString(firstValue(source, ["own", "owner", "operator"]))
  };
};

export const normalizeAircraftHistoryInfo = (payload: unknown): AircraftInfo | null => {
  if (!isRecord(payload)) throw new ApiError("Aircraft history response must be an object");
  const sightings = firstValue(payload, ["sightings", "history", "positions"]);
  if (!Array.isArray(sightings) || sightings.length === 0) return null;

  const latest = sightings
    .filter(isRecord)
    .sort((left, right) => {
      const leftSeen = nullableNumber(firstValue(left, ["seen_at", "seenAt", "timestamp"])) ?? 0;
      const rightSeen = nullableNumber(firstValue(right, ["seen_at", "seenAt", "timestamp"])) ?? 0;
      return rightSeen - leftSeen;
    })[0];
  if (!latest) return null;

  const summary = isRecord(payload.summary) ? payload.summary : payload;
  return {
    callsign: nullableString(firstValue(latest, ["flight", "callsign", "call_sign"])) ??
      nullableString(firstValue(summary, ["last_flight", "flight", "callsign"])),
    latitude: nullableNumber(firstValue(latest, ["lat", "latitude"])),
    longitude: nullableNumber(firstValue(latest, ["lon", "lng", "longitude"])),
    altitude: nullableNumber(firstValue(latest, ["altitude", "alt_baro", "altitude_ft"])),
    speed: nullableNumber(firstValue(latest, ["speed", "gs", "ground_speed", "ground_speed_kt"])),
    distance: nullableNumber(firstValue(latest, ["distance", "distance_mi", "distance_miles"])),
    squawk: nullableString(firstValue(latest, ["squawk"])),
    origin: routeEndpoint(summary, routeOriginKeys, 0) ?? routeEndpoint(latest, routeOriginKeys, 0),
    destination: routeEndpoint(summary, routeDestinationKeys, 1) ?? routeEndpoint(latest, routeDestinationKeys, 1),
    registration: registrationFromCallsign(
      nullableString(firstValue(latest, ["flight", "callsign", "call_sign"])) ??
        nullableString(firstValue(summary, ["last_flight", "flight", "callsign"]))
    )
  };
};

const mergeAircraftInfo = (primary: AircraftInfo | null, fallback: AircraftInfo | null): AircraftInfo | null => {
  if (!primary && !fallback) return null;
  const photos = [...(primary?.photos ?? []), ...(fallback?.photos ?? [])].filter(
    (photo, index, all) => all.findIndex((candidate) => candidate.url === photo.url) === index
  );
  const type = primary?.type && !/^[A-Z0-9]{2,4}$/i.test(primary.type)
    ? primary.type
    : fallback?.type ?? primary?.type ?? null;
  return {
    callsign: primary?.callsign ?? fallback?.callsign ?? null,
    latitude: primary?.latitude ?? fallback?.latitude ?? null,
    longitude: primary?.longitude ?? fallback?.longitude ?? null,
    altitude: primary?.altitude ?? fallback?.altitude ?? null,
    speed: primary?.speed ?? fallback?.speed ?? null,
    distance: primary?.distance ?? fallback?.distance ?? null,
    squawk: primary?.squawk ?? fallback?.squawk ?? null,
    registration: primary?.registration ?? fallback?.registration ?? null,
    manufacturer: primary?.manufacturer ?? fallback?.manufacturer ?? null,
    type,
    owner: primary?.owner ?? fallback?.owner ?? null,
    origin: primary?.origin ?? fallback?.origin ?? null,
    destination: primary?.destination ?? fallback?.destination ?? null,
    photoUrl: primary?.photoUrl ?? fallback?.photoUrl ?? null,
    photoKind: primary?.photoUrl ? (primary.photoKind ?? "exact") : (fallback?.photoKind ?? null),
    photoTitle: primary?.photoUrl ? (primary.photoTitle ?? null) : (fallback?.photoTitle ?? null),
    photos
  };
};

const hasAircraftInfo = (info: AircraftInfo | null): info is AircraftInfo =>
  info
    ? [
        info.callsign,
        info.latitude,
        info.longitude,
        info.altitude,
        info.speed,
        info.distance,
        info.squawk,
        info.registration,
        info.manufacturer,
        info.type,
        info.owner,
        info.origin,
        info.destination,
        info.photoUrl,
        info.photoKind,
        info.photoTitle,
        info.photos?.length
      ].some((value) => value !== undefined && value !== null && value !== "")
    : false;

const hasCompleteAircraftMetadata = (info: AircraftInfo | null): info is AircraftInfo =>
  Boolean(info?.registration && info.manufacturer && info.type && info.owner);

const fetchOptionalJson = async (path: string, signal?: AbortSignal): Promise<unknown | null> => {
  try {
    return await fetchJson(path, signal);
  } catch (error) {
    if (error instanceof ApiError && error.message.includes("HTTP 404")) return null;
    throw error;
  }
};

const fetchOptionalEnrichmentJson = async (path: string, signal?: AbortSignal): Promise<unknown | null> => {
  try {
    return await fetchOptionalJson(path, signal);
  } catch (error) {
    if (error instanceof ApiError && path.startsWith("/enrichment/")) return null;
    throw error;
  }
};

const fetchOptionalBackendDetailJson = async (path: string, signal?: AbortSignal): Promise<unknown | null> => {
  try {
    return await fetchOptionalJson(path, signal);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    console.warn(`Unable to load ${path}; continuing with enrichment providers`, error);
    return null;
  }
};

export const fetchAircraft = async (signal?: AbortSignal): Promise<Aircraft[]> => {
  const [currentPayload, interestingPayload] = await Promise.all([
    fetchJson("/aircraft/current", signal),
    fetchOptionalJson("/aircraft/interesting?since_hours=1", signal).catch(() => null)
  ]);
  return mergeInteresting(
    normalizeCurrentAircraft(currentPayload),
    interestingPayload ? normalizeInterestingCategories(interestingPayload) : new Map()
  );
};

export const normalizeCategoryOrder = (payload: unknown): CategoryId[] => {
  if (!isRecord(payload) || !Array.isArray(payload.categories)) {
    throw new ApiError("Categories response must contain a categories array");
  }
  const definitions = payload.categories
    .filter(isRecord)
    .filter((definition) => isCategoryId(definition.id))
    .map((definition, index) => ({ id: definition.id as CategoryId, rank: nullableNumber(definition.rank) ?? index + 1 }))
    .sort((left, right) => left.rank - right.rank);
  const order = [...new Set(definitions.map(({ id }) => id))];
  if (order.length === 0) throw new ApiError("Categories response has no known categories");
  return order;
};

/** Category rank order from the tracker; the built-in order when the tracker predates GET /categories. */
export const fetchCategoryOrder = async (signal?: AbortSignal): Promise<readonly CategoryId[]> => {
  try {
    return normalizeCategoryOrder(await fetchJson("/categories", signal));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    console.warn("Using built-in category order", error);
    return DEFAULT_CATEGORY_ORDER;
  }
};

export const fetchHomePosition = async (signal?: AbortSignal): Promise<HomePosition> =>
  normalizeHomePosition(await fetchJson("/config", signal));

export const fetchInterestingAircraft = async (
  sinceHours: number,
  signal?: AbortSignal
): Promise<InterestingAircraft[]> =>
  normalizeInterestingAircraft(await fetchJson(`/aircraft/interesting?since_hours=${sinceHours}`, signal));

interface FetchAircraftInfoOptions {
  includeHistory?: boolean;
  includePhotos?: boolean;
}

export const fetchAircraftInfo = async (
  hex: string,
  signal?: AbortSignal,
  options: FetchAircraftInfoOptions = {}
): Promise<AircraftInfo | null> => {
  const encodedHex = encodeURIComponent(hex);
  const backendPayload = await fetchOptionalBackendDetailJson(`/aircraft/${encodedHex}/info`, signal);
  const backendInfo = backendPayload ? normalizeAircraftInfo(backendPayload) : null;
  let combinedInfo = backendInfo;

  if (options.includeHistory) {
    const historyPayload = await fetchOptionalBackendDetailJson(
      `/aircraft/${encodedHex}/history?since_hours=24`,
      signal
    );
    combinedInfo = mergeAircraftInfo(combinedInfo, historyPayload ? normalizeAircraftHistoryInfo(historyPayload) : null);
  }

  if (!hasCompleteAircraftMetadata(combinedInfo)) {
    const hexdbPayload = await fetchOptionalEnrichmentJson(`/enrichment/hexdb/${encodedHex}`, signal);
    combinedInfo = mergeAircraftInfo(combinedInfo, hexdbPayload ? normalizeAircraftInfo(hexdbPayload) : null);
  }

  if (!hasCompleteAircraftMetadata(combinedInfo)) {
    const adsbdbPayload = await fetchOptionalEnrichmentJson(`/enrichment/adsbdb/${encodedHex}`, signal);
    combinedInfo = mergeAircraftInfo(combinedInfo, adsbdbPayload ? normalizeAircraftInfo(adsbdbPayload) : null);
  }

  if (!hasCompleteAircraftMetadata(combinedInfo)) {
    const adsbLolPayload = await fetchOptionalEnrichmentJson(`/enrichment/adsb-lol/${encodedHex}`, signal);
    combinedInfo = mergeAircraftInfo(combinedInfo, adsbLolPayload ? normalizeCommunityAircraftInfo(adsbLolPayload) : null);
  }

  if (options.includePhotos === false) {
    return hasAircraftInfo(combinedInfo) ? combinedInfo : null;
  }

  const backendPhoto = combinedInfo?.photoUrl
    ? {
        photoUrl: combinedInfo.photoUrl,
        photoKind: combinedInfo.photoKind ?? "exact",
        photoTitle: combinedInfo.photoTitle ?? null,
        photos: [{
          url: combinedInfo.photoUrl,
          kind: combinedInfo.photoKind ?? "exact",
          title: combinedInfo.photoTitle ?? null
        }]
      } satisfies AircraftInfo
    : null;
  let photoInfo: AircraftInfo | null = backendPhoto;

  const hexPhotoPayload = await fetchOptionalEnrichmentJson(`/enrichment/planespotters/hex/${encodedHex}`, signal);
  photoInfo = mergeAircraftInfo(photoInfo, hexPhotoPayload ? normalizeAircraftPhotoInfo(hexPhotoPayload) : null);

  if (combinedInfo?.registration) {
    const encodedRegistration = encodeURIComponent(combinedInfo.registration);
    const registrationPhotoPayload = await fetchOptionalEnrichmentJson(`/enrichment/planespotters/reg/${encodedRegistration}`, signal);
    photoInfo = mergeAircraftInfo(
      photoInfo,
      registrationPhotoPayload ? normalizeAircraftPhotoInfo(registrationPhotoPayload) : null
    );

    const registrationCommonsPayload = await fetchOptionalEnrichmentJson(
      `/enrichment/wikimedia/registration/${encodedRegistration}`,
      signal
    );
    const registrationCommonsInfo = registrationCommonsPayload
      ? normalizeAircraftTypePhotoInfo(registrationCommonsPayload)
      : null;
    if (registrationCommonsInfo) {
      registrationCommonsInfo.photoKind = registrationCommonsInfo.photoUrl ? "exact" : null;
      registrationCommonsInfo.photos = registrationCommonsInfo.photos?.map((photo) => ({ ...photo, kind: "exact" }));
    }
    photoInfo = mergeAircraftInfo(photoInfo, registrationCommonsInfo);
  }

  if (!photoInfo?.photoUrl && (combinedInfo?.type || combinedInfo?.manufacturer)) {
    const candidateQueries = buildAircraftTypeQueries(combinedInfo?.manufacturer ?? null, combinedInfo?.type ?? null);
    for (const typeQuery of candidateQueries) {
      const encodedTypeQuery = encodeURIComponent(typeQuery);
      const typePhotoPayload = await fetchOptionalEnrichmentJson(`/enrichment/wikimedia/type/${encodedTypeQuery}`, signal);
      const candidateTypeInfo = typePhotoPayload ? normalizeAircraftTypePhotoInfo(typePhotoPayload) : null;
      if (candidateTypeInfo?.photoUrl || candidateTypeInfo?.photos?.length) {
        photoInfo = mergeAircraftInfo(photoInfo, candidateTypeInfo);
        break;
      }
    }
  }

  const mergedInfo = mergeAircraftInfo(combinedInfo, photoInfo);
  return hasAircraftInfo(mergedInfo) ? mergedInfo : null;
};
