// Mirrors the tracker's CategoryId enum in rank order; used when GET /categories is unavailable.
export const CATEGORY_IDS = [
  "emergency",
  "watchlist",
  "military",
  "police",
  "firefighting",
  "medical",
  "government",
  "notable",
  "rare_type",
  "unusual_behaviour",
  "helicopter",
  "new",
  "regular"
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

export interface Category {
  id: CategoryId;
  label: string;
  details: string[];
}

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  emergency: "Emergency",
  watchlist: "Watchlist",
  military: "Military",
  police: "Police",
  firefighting: "Firefighting",
  medical: "Medical",
  government: "Government",
  notable: "Notable",
  rare_type: "Rare type",
  unusual_behaviour: "Unusual behaviour",
  helicopter: "Helicopter",
  new: "New",
  regular: "Regular"
};

export const DEFAULT_CATEGORY_ORDER: readonly CategoryId[] = CATEGORY_IDS;

export const isCategoryId = (value: unknown): value is CategoryId =>
  typeof value === "string" && (CATEGORY_IDS as readonly string[]).includes(value);

export const isEmergencySquawk = (squawk: string | null): boolean =>
  squawk === "7700" || squawk === "7600" || squawk === "7500";

const rankIn = (order: readonly CategoryId[], id: CategoryId): number => {
  const index = order.indexOf(id);
  return index === -1 ? order.length + DEFAULT_CATEGORY_ORDER.indexOf(id) : index;
};

export const categoryRank = (id: CategoryId | null, order: readonly CategoryId[] = DEFAULT_CATEGORY_ORDER): number =>
  id === null ? Number.POSITIVE_INFINITY : rankIn(order, id);

export const sortCategories = (
  categories: Category[],
  order: readonly CategoryId[] = DEFAULT_CATEGORY_ORDER
): Category[] => [...categories].sort((left, right) => rankIn(order, left.id) - rankIn(order, right.id));

const unique = (values: string[]): string[] => [...new Set(values)];

/** Parses the tracker's `categories` array; returns null when the field is absent (old tracker). */
export const normalizeCategories = (value: unknown): Category[] | null => {
  if (!Array.isArray(value)) return null;
  const byId = new Map<CategoryId, Category>();
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    if (!isCategoryId(record.id) || byId.has(record.id)) continue;
    const label = typeof record.label === "string" && record.label.trim() ? record.label.trim() : CATEGORY_LABELS[record.id];
    const details = Array.isArray(record.details)
      ? unique(record.details.filter((detail): detail is string => typeof detail === "string" && detail.trim() !== ""))
      : [];
    byId.set(record.id, { id: record.id, label, details });
  }
  return [...byId.values()];
};

const decodeWatchlistNote = (note: string): string =>
  note.replace(/%(25|2C)/gi, (escape) => (escape === "%25" ? "%" : ","));

const legacyTokenCategory = (token: string): { id: CategoryId; detail: string | null } | null => {
  const key = token.toLowerCase();
  switch (key) {
    case "watchlist":
    case "military":
    case "police":
    case "firefighting":
    case "medical":
    case "government":
    case "notable":
    case "helicopter":
      return { id: key, detail: null };
    case "circling":
    case "very_low_altitude":
      return { id: "unusual_behaviour", detail: key };
    case "first_sighting":
    case "first_time":
    case "new":
      return { id: "new", detail: null };
    case "many_times":
    case "regular":
      return { id: "regular", detail: null };
  }
  if (key.startsWith("emergency_") && key.length > "emergency_".length) {
    return { id: "emergency", detail: key.slice("emergency_".length) };
  }
  if (key.startsWith("rare_type_") && key.length > "rare_type_".length) {
    return { id: "rare_type", detail: token.slice("rare_type_".length) };
  }
  if (key.startsWith("watchlist:")) {
    const note = decodeWatchlistNote(token.slice("watchlist:".length).trim());
    return { id: "watchlist", detail: note || null };
  }
  return null;
};

/** Derives categories from the old tracker's comma-separated `interesting_reason`. */
export const categoriesFromLegacyReason = (reason: string | null): Category[] => {
  const byId = new Map<CategoryId, Category>();
  for (const token of (reason ?? "").split(",").map((part) => part.trim()).filter(Boolean)) {
    const match = legacyTokenCategory(token);
    if (!match) continue;
    const category = byId.get(match.id) ?? { id: match.id, label: CATEGORY_LABELS[match.id], details: [] };
    if (match.detail && !category.details.includes(match.detail)) category.details.push(match.detail);
    byId.set(match.id, category);
  }
  return sortCategories([...byId.values()]);
};

/** Adds `emergency` for a live emergency squawk the tracker has not classified yet. */
export const withEmergencySquawk = (categories: Category[], squawk: string | null): Category[] => {
  if (!isEmergencySquawk(squawk) || categories.some(({ id }) => id === "emergency")) return categories;
  return [{ id: "emergency", label: CATEGORY_LABELS.emergency, details: [`squawk_${squawk}`] }, ...categories];
};

/** The tracker's primary_category is defined as the first entry, so it is derived rather than trusted separately. */
export const resolveCategories = (
  apiCategories: unknown,
  legacyReason: string | null,
  squawk: string | null = null
): { categories: Category[]; primaryCategory: CategoryId | null } => {
  const categories = withEmergencySquawk(normalizeCategories(apiCategories) ?? categoriesFromLegacyReason(legacyReason), squawk);
  return { categories, primaryCategory: categories[0]?.id ?? null };
};

export const formatCategory = ({ id, label, details }: Category): string => {
  if (details.length === 0) return label;
  if (id === "watchlist") return `${label}: ${details.join(", ")}`;
  if (id === "rare_type") return `${label} ${details.join(", ")}`;
  return `${label} (${details.map((detail) => detail.replaceAll("_", " ")).join(", ")})`;
};

export const formatCategories = (categories: Category[], separator: string): string =>
  categories.map(formatCategory).join(separator);

export interface VisitCount {
  label: string;
  value: number | null;
}

/** "Visits (30 days)" from the new tracker; lifetime visits or samples from the old one. */
export const visitCount = (visits30d: number | null, legacyVisits: number | null): VisitCount =>
  visits30d !== null ? { label: "Visits (30 days)", value: visits30d } : { label: "Visits", value: legacyVisits };
