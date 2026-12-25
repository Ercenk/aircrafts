type ReasonKind =
  | "emergency"
  | "military"
  | "watchlist"
  | "rare_type"
  | "very_low_altitude"
  | "circling"
  | "helicopter"
  | "first_sighting"
  | "many_times";

type Reason = { kind: ReasonKind | null; label: string };

const parseReason = (token: string): Reason => {
  const key = token.toLowerCase();
  switch (key) {
    case "military": return { kind: key, label: "Military" };
    case "watchlist": return { kind: key, label: "Watchlist" };
    case "very_low_altitude": return { kind: key, label: "Very low altitude" };
    case "circling": return { kind: key, label: "Circling" };
    case "helicopter": return { kind: key, label: "Helicopter" };
    case "first_sighting":
    case "first_time": return { kind: "first_sighting", label: "First sighting" };
    case "many_times": return { kind: key, label: "Many times" };
  }

  if (key.startsWith("emergency_") && key.length > "emergency_".length) {
    return { kind: "emergency", label: `Emergency ${token.slice("emergency_".length).replaceAll("_", " ")}` };
  }
  if (key.startsWith("rare_type_") && key.length > "rare_type_".length) {
    return { kind: "rare_type", label: `Rare type ${token.slice("rare_type_".length)}` };
  }
  if (key.startsWith("watchlist:")) {
    const note = token.slice("watchlist:".length).trim().replace(/%(25|2C)/gi, (escape) => (escape === "%25" ? "%" : ","));
    return { kind: "watchlist", label: note ? `Watchlist: ${note}` : "Watchlist" };
  }

  return { kind: null, label: token.replaceAll("_", " ") };
};

export const parseInterestingReasons = (reason: string | null): Reason[] =>
  (reason ?? "").split(",").map((token) => token.trim()).filter(Boolean).map(parseReason);

export const formatInterestingReasons = (reason: string | null, separator: string, fallback: string): string =>
  parseInterestingReasons(reason).map(({ label }) => label).join(separator) || fallback;

export const isEmergencySquawk = (squawk: string | null): boolean =>
  squawk === "7700" || squawk === "7600" || squawk === "7500";

const REASON_PRIORITY: { kind: ReasonKind; label: string }[] = [
  { kind: "emergency", label: "Emergency" },
  { kind: "military", label: "Military" },
  { kind: "watchlist", label: "Watchlist" },
  { kind: "rare_type", label: "Rare" },
  { kind: "very_low_altitude", label: "Low alt" },
  { kind: "circling", label: "Circling" },
  { kind: "helicopter", label: "Helicopter" },
  { kind: "first_sighting", label: "New" },
  { kind: "many_times", label: "Frequent" }
];

export const getTopInterestingReason = (
  reason: string | null,
  squawk: string | null = null
): { kind: ReasonKind; label: string } | null => {
  const kinds = new Set(parseInterestingReasons(reason).map(({ kind }) => kind));
  if (isEmergencySquawk(squawk)) kinds.add("emergency");
  return REASON_PRIORITY.find(({ kind }) => kinds.has(kind)) ?? null;
};
