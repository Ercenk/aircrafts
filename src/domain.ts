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
  interesting: boolean;
  interestingReason: string | null;
}

export interface InterestingAircraft {
  hex: string;
  lastFlight: string | null;
  firstSeen: number | null;
  lastSeen: number | null;
  timesSeen: number | null;
  reason: string | null;
  origin: string | null;
  destination: string | null;
}

export interface HomePosition {
  latitude: number;
  longitude: number;
}

export type ConnectionState = "loading" | "live" | "error";
export type TopLevelView = "list" | "map";
