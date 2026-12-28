import { formatCategories, formatCategory, visitCount } from "../categories";
import type { InterestingAircraft } from "../domain";
import type { AircraftInfoMap } from "../useAircraftInfoLookup";
import { useDragScroll } from "../useDragScroll";
import { CategoryPill } from "./CategoryPill";

interface InterestingAircraftListProps {
  aircraft: InterestingAircraft[];
  loading: boolean;
  error: string | null;
  emptyMessage: string;
  infoByHex: AircraftInfoMap;
  onSelect: (aircraft: InterestingAircraft) => void;
}

const formatSeen = (timestamp: number | null): string => {
  if (timestamp === null) return "Unknown";
  return new Date(timestamp * 1000).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
};

/** The pill names the primary category; the column adds its details and the remaining categories. */
const formatReason = ({ categories }: InterestingAircraft): string => {
  const [primary, ...rest] = categories;
  if (!primary) return "—";
  const parts = [...(primary.details.length > 0 ? [formatCategory(primary)] : []), formatCategories(rest, ", ")];
  return parts.filter(Boolean).join(", ") || "—";
};

export function InterestingAircraftList({
  aircraft,
  loading,
  error,
  emptyMessage,
  infoByHex,
  onSelect
}: InterestingAircraftListProps) {
  const { dragScrollRef, dragScrollHandlers } = useDragScroll<HTMLDivElement>();

  if (loading && aircraft.length === 0) {
    return <div className="center-state">Loading interesting aircraft...</div>;
  }

  if (error && aircraft.length === 0) {
    return <div className="center-state center-state--error">Interesting aircraft unavailable</div>;
  }

  if (aircraft.length === 0) {
    return <div className="center-state">{emptyMessage}</div>;
  }

  return (
    <div
      className="aircraft-list aircraft-list--drag-scroll"
      aria-label="Interesting aircraft"
      ref={dragScrollRef}
      {...dragScrollHandlers}
    >
      {error && <div className="inline-error">Connection error - retrying (showing stale interesting aircraft)</div>}
      {aircraft.map((item) => (
        <button className="aircraft-row interesting-row" key={item.hex} type="button" onClick={() => onSelect(item)}>
          <span className="aircraft-row__identity">
            <strong>{item.lastFlight ?? item.hex}</strong>
            {infoByHex.get(item.hex)?.registration && infoByHex.get(item.hex)?.registration !== item.lastFlight && (
              <small>{infoByHex.get(item.hex)?.registration}</small>
            )}
            <CategoryPill categories={item.categories} primaryCategory={item.primaryCategory} />
          </span>
          <span className="aircraft-row__metric">
            <small>Reason</small>
            {formatReason(item)}
          </span>
          <span className="aircraft-row__metric aircraft-row__metric--owner">
            <small>{visitCount(item.visits30d, item.legacyVisits).label}</small>
            {visitCount(item.visits30d, item.legacyVisits).value?.toLocaleString() ?? "Unknown"}
          </span>
          <span className="aircraft-row__metric">
            <small>Last seen</small>
            {formatSeen(item.lastSeen)}
          </span>
          <span aria-hidden="true" className="aircraft-row__chevron">
            ›
          </span>
        </button>
      ))}
    </div>
  );
}
