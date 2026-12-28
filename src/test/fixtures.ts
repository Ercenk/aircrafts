import { resolveCategories } from "../categories";
import type { Aircraft, HomePosition } from "../domain";

/** Categories as the dashboard derives them from legacy tokens (and an optional live squawk). */
export const categorized = (reason: string | null, squawk: string | null = null) => resolveCategories(undefined, reason, squawk);

export const home: HomePosition = { latitude: 47.6062, longitude: -122.3321 };

export const routineAircraft: Aircraft = {
  hex: "A1B2C3",
  callsign: "N123AB",
  latitude: 47.61,
  longitude: -122.33,
  altitude: 2100,
  speed: 125,
  distance: 0.8,
  squawk: "1200",
  registration: "N123AB",
  manufacturer: "Cessna",
  type: "172S",
  owner: "Example Flying Club",
  origin: "SNA",
  destination: "SFO",
  photoUrl: "https://images.example/N123AB.jpg",
  photoKind: "exact",
  photoTitle: null,
  categories: [],
  primaryCategory: null,
  visits30d: null
};

export const interestingAircraft: Aircraft = {
  ...routineAircraft,
  hex: "AE1234",
  callsign: null,
  distance: 0.2,
  latitude: 47.607,
  longitude: -122.331,
  registration: null,
  ...categorized("first_sighting,rare_type_UH1")
};
