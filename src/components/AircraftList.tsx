import type { Aircraft, ConnectionState } from "../domain";
import type { AircraftInfoMap } from "../useAircraftInfoLookup";
import { CategoryPill } from "./CategoryPill";

interface AircraftListProps {
  aircraft: Aircraft[];
  connection: ConnectionState;
  emptyMessage?: string;
  infoByHex: AircraftInfoMap;
  onSelect: (aircraft: Aircraft) => void;
}

const formatNumber = (value: number | null, unit: string): string =>
  value === null ? "Unknown" : `${Math.round(value).toLocaleString()} ${unit}`;

export function AircraftList({ aircraft, connection, emptyMessage = "Nothing in range", infoByHex, onSelect }: AircraftListProps) {
  if (connection === "loading" && aircraft.length === 0) {
    return <div className="center-state">Scanning the sky...</div>;
  }

  if (connection === "error" && aircraft.length === 0) {
    return <div className="center-state center-state--error">Aircraft data unavailable</div>;
  }

  if (aircraft.length === 0) {
    return <div className="center-state">{emptyMessage}</div>;
  }

  return (
    <div className="aircraft-list" aria-label="Aircraft in range">
      {aircraft.map((item) => (
        <button className="aircraft-row" key={item.hex} type="button" onClick={() => onSelect(item)}>
          <span className="aircraft-row__identity">
            <strong>{item.callsign ?? item.hex}</strong>
            {item.registration && item.registration !== item.callsign && <small>{item.registration}</small>}
            <CategoryPill categories={item.categories} primaryCategory={item.primaryCategory} />
          </span>
          <span className="aircraft-row__metric aircraft-row__metric--owner">
            <small>Owner</small>
            {item.owner ?? infoByHex.get(item.hex)?.owner ?? "Loading..."}
          </span>
          <span className="aircraft-row__metric">
            <small>Altitude</small>
            {formatNumber(item.altitude, "ft")}
          </span>
          <span className="aircraft-row__metric">
            <small>Distance</small>
            {item.distance === null ? "Unknown" : `${item.distance.toFixed(1)} mi`}
          </span>
          <span aria-hidden="true" className="aircraft-row__chevron">
            ›
          </span>
        </button>
      ))}
    </div>
  );
}
