import type { Category, CategoryId } from "./categories";

export interface Aircraft {
  hex: string;
  callsign: string | null;
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
  speed: number | null;
  distance: number | null;
  squawk: string | null;
  registration: string | null;
  manufacturer: string | null;
  type: string | null;
  owner: string | null;
  origin: string | null;
  destination: string | null;
  photoUrl: string | null;
  photoKind: "exact" | "type" | null;
  photoTitle: string | null;
  categories: Category[];
  primaryCategory: CategoryId | null;
  visits30d: number | null;
}

export interface InterestingAircraft {
  hex: string;
  lastFlight: string | null;
  firstSeen: number | null;
  lastSeen: number | null;
  categories: Category[];
  primaryCategory: CategoryId | null;
  visits30d: number | null;
  /** Old tracker only: lifetime visit_count, else times_seen. */
  legacyVisits: number | null;
  origin: string | null;
  destination: string | null;
}

export interface HomePosition {
  latitude: number;
  longitude: number;
}

export type ConnectionState = "loading" | "live" | "error";
export type TopLevelView = "list" | "map";
