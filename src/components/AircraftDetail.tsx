import { useEffect, useMemo, useState } from "react";
import { fetchAircraftInfo, type AircraftInfo } from "../api";
import { estimateAircraftPrice, formatEstimatedAircraftPrice } from "../aircraftPrice";
import type { Aircraft } from "../domain";

interface AircraftDetailProps {
  aircraft: Aircraft;
  initialInfo?: AircraftInfo | null;
  timesSeen?: number | null;
  onBack: () => void;
}

const show = (value: string | number | null, unit = ""): string => {
  if (value === null || value === "") return "Unknown";
  return `${typeof value === "number" ? Math.round(value).toLocaleString() : value}${unit}`;
};

const formatInterestingReason = (reason: string | null): string => {
  if (!reason) return "Flagged by tracker";
  return reason
    .split(",")
    .map((part) => {
      if (part.startsWith("rare_type_")) return `Rare type: ${part.replace("rare_type_", "")}`;
      if (part === "first_sighting") return "First sighting";
      if (part === "helicopter") return "Helicopter";
      if (part === "military") return "Military";
      if (part === "emergency_squawk") return "Emergency squawk";
      if (part === "low_altitude") return "Low altitude";
      if (part === "circling") return "Circling";
      if (part === "watchlist") return "Watchlist match";
      return part.replaceAll("_", " ");
    })
    .join(" · ");
};

const mergeInfo = (aircraft: Aircraft, info: AircraftInfo | null): Aircraft => {
  if (!info) return aircraft;
  return {
    ...aircraft,
    callsign: info.callsign ?? aircraft.callsign,
    latitude: info.latitude ?? aircraft.latitude,
    longitude: info.longitude ?? aircraft.longitude,
    altitude: info.altitude ?? aircraft.altitude,
    speed: info.speed ?? aircraft.speed,
    distance: info.distance ?? aircraft.distance,
    squawk: info.squawk ?? aircraft.squawk,
    registration: info.registration ?? aircraft.registration,
    manufacturer: info.manufacturer ?? aircraft.manufacturer,
    type: info.type ?? aircraft.type,
    owner: info.owner ?? aircraft.owner,
    origin: info.origin ?? aircraft.origin,
    destination: info.destination ?? aircraft.destination,
    photoUrl: info.photoUrl ?? aircraft.photoUrl,
    photoKind: info.photoKind ?? aircraft.photoKind,
    photoTitle: info.photoTitle ?? aircraft.photoTitle
  };
};

export function AircraftDetail({ aircraft, initialInfo = null, timesSeen = null, onBack }: AircraftDetailProps) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const [info, setInfo] = useState<AircraftInfo | null>(initialInfo);
  const [infoStatus, setInfoStatus] = useState<"loading" | "loaded" | "missing" | "error">("loading");
  const enrichedAircraft = useMemo(() => mergeInfo(aircraft, info), [aircraft, info]);
  const estimatedPrice = estimateAircraftPrice(enrichedAircraft.type);
  const photos = useMemo(() => {
    const candidates = [
      ...(aircraft.photoUrl
        ? [{ url: aircraft.photoUrl, kind: aircraft.photoKind ?? "exact" as const, title: aircraft.photoTitle }]
        : []),
      ...(info?.photos ?? []),
      ...(info?.photoUrl
        ? [{ url: info.photoUrl, kind: info.photoKind ?? "exact" as const, title: info.photoTitle ?? null }]
        : [])
    ];
    return candidates.filter(
      (photo, index, all) => all.findIndex((candidate) => candidate.url === photo.url) === index
    );
  }, [aircraft.photoKind, aircraft.photoTitle, aircraft.photoUrl, info]);
  const displayedPhoto = photos[photoIndex] ?? null;
  const hasPhoto = displayedPhoto !== null;
  const photoLabel =
    displayedPhoto?.kind === "type"
      ? `Representative type photo${displayedPhoto.title ? `: ${displayedPhoto.title}` : ""}`
      : "Aircraft photo";

  useEffect(() => {
    const controller = new AbortController();
    setInfo(initialInfo);
    setInfoStatus(initialInfo ? "loaded" : "loading");
    setPhotoIndex(0);

    fetchAircraftInfo(aircraft.hex, controller.signal, { includeHistory: true })
      .then((details) => {
        if (controller.signal.aborted) return;
        setInfo(details);
        setInfoStatus(details ? "loaded" : "missing");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Unable to load aircraft details", error);
        setInfoStatus("error");
      });

    return () => controller.abort();
  }, [aircraft.hex, initialInfo]);

  useEffect(() => {
    setPhotoIndex(0);
  }, [aircraft.hex, photos.length]);

  return (
    <main className="detail-view">
      <header className="detail-header">
        <button className="back-button" type="button" onClick={onBack} aria-label="Back to previous view">
          ‹ Back
        </button>
        <div>
          <h1>{enrichedAircraft.callsign ?? enrichedAircraft.hex}</h1>
          <span>{enrichedAircraft.registration ?? enrichedAircraft.hex}</span>
        </div>
        {enrichedAircraft.interesting && <span className="interesting-badge">Interesting</span>}
      </header>

      <div className="detail-content">
        <div className="detail-photo">
          {hasPhoto ? (
            <>
              <img
                src={displayedPhoto.url}
                alt={
                  displayedPhoto.kind === "type"
                    ? `${enrichedAircraft.type ?? enrichedAircraft.callsign ?? enrichedAircraft.hex} representative aircraft type`
                    : `${enrichedAircraft.callsign ?? enrichedAircraft.hex} aircraft`
                }
                onError={() => setPhotoIndex((current) => current + 1)}
              />
              <span className="detail-photo__label">{photoLabel}</span>
            </>
          ) : (
            <div className="photo-placeholder">
              {infoStatus === "loading" ? "Searching for a photo..." : "No photo available"}
            </div>
          )}
        </div>

        <dl className="detail-grid">
          {enrichedAircraft.interesting && (
            <div className="detail-interesting-reason">
              <dt>Why interesting?</dt>
              <dd>{formatInterestingReason(enrichedAircraft.interestingReason)}</dd>
            </div>
          )}
          <div><dt>Manufacturer</dt><dd>{show(enrichedAircraft.manufacturer)}</dd></div>
          <div>
            <dt>Type</dt>
            <dd>
              {show(enrichedAircraft.type)}
              {estimatedPrice !== null && (
                <span className="detail-grid__secondary">{formatEstimatedAircraftPrice(estimatedPrice)}</span>
              )}
            </dd>
          </div>
          <div><dt>Times seen</dt><dd>{show(timesSeen)}</dd></div>
          <div><dt>Owner</dt><dd>{show(enrichedAircraft.owner)}</dd></div>
          <div><dt>Origin</dt><dd>{show(enrichedAircraft.origin)}</dd></div>
          <div><dt>Destination</dt><dd>{show(enrichedAircraft.destination)}</dd></div>
          <div><dt>Altitude</dt><dd>{show(enrichedAircraft.altitude, " ft")}</dd></div>
          <div><dt>Speed</dt><dd>{show(enrichedAircraft.speed, " kt")}</dd></div>
          <div><dt>Distance</dt><dd>{enrichedAircraft.distance === null ? "Unknown" : `${enrichedAircraft.distance.toFixed(1)} mi`}</dd></div>
        </dl>
      </div>
    </main>
  );
}
