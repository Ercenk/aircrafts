import { useMemo, useRef, useState } from "react";
import { AircraftDetail } from "./components/AircraftDetail";
import { InterestingAircraftList } from "./components/InterestingAircraftList";
import { StatusLine } from "./components/StatusLine";
import type { Aircraft, InterestingAircraft } from "./domain";
import type { AircraftInfo } from "./api";
import { visitCount } from "./categories";
import { useAircraftInfoLookup } from "./useAircraftInfoLookup";
import { useCategoryOrder } from "./useCategoryOrder";
import { useInterestingAircraft } from "./useInterestingAircraft";
import { useInterestingAutoNav } from "./useInterestingAutoNav";
import { useLiveAircraft } from "./useLiveAircraft";
import { useScreenBlanking } from "./useScreenBlanking";

const THIRTY_DAYS_HOURS = 24 * 30;

const normalizeSearchTerm = (value: string): string => value.trim().toUpperCase();

const searchableFields = (values: Array<string | null | undefined>): string[] =>
  values
    .map((value) => value?.trim().toUpperCase())
    .filter((value): value is string => Boolean(value));

const interestingAircraftMatchesSearch = (
  item: InterestingAircraft,
  query: string,
  info: AircraftInfo | null | undefined
): boolean => {
  if (!query) return true;
  return searchableFields([
    item.lastFlight,
    info?.callsign,
    info?.registration,
    item.hex,
    info?.owner,
    info?.type,
    info?.manufacturer
  ]).some((value) => value.includes(query));
};

const interestingToAircraft = (item: InterestingAircraft): Aircraft => ({
  hex: item.hex,
  callsign: item.lastFlight,
  latitude: null,
  longitude: null,
  altitude: null,
  speed: null,
  distance: null,
  squawk: null,
  registration: null,
  manufacturer: null,
  type: null,
  owner: null,
  origin: item.origin,
  destination: item.destination,
  photoUrl: null,
  photoKind: null,
  photoTitle: null,
  categories: item.categories,
  primaryCategory: item.primaryCategory,
  visits30d: item.visits30d
});

const mergeAircraftInfo = (aircraft: Aircraft, info: AircraftInfo | null | undefined): Aircraft => {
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

export default function App() {
  const { aircraft, connection, lastUpdated } = useLiveAircraft();
  const { isScreenBlank, wakeScreen } = useScreenBlanking(aircraft);
  const [searchQuery, setSearchQuery] = useState("");
  const interestingAircraft = useInterestingAircraft(THIRTY_DAYS_HOURS);
  const categoryOrder = useCategoryOrder();
  const [selectedHex, setSelectedHex] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<Aircraft | null>(null);
  const userDismissedHexesRef = useRef<Set<string>>(new Set());
  const knownHexes = useMemo(
    () => [
      ...aircraft.map((item) => item.hex),
      ...interestingAircraft.aircraft.map((item) => item.hex)
    ],
    [aircraft, interestingAircraft.aircraft]
  );
  const infoByHex = useAircraftInfoLookup(knownHexes, knownHexes.length > 0);
  const enrichedAircraft = useMemo(
    () => aircraft.map((item) => mergeAircraftInfo(item, infoByHex.get(item.hex))),
    [aircraft, infoByHex]
  );
  const normalizedSearchQuery = normalizeSearchTerm(searchQuery);
  const filteredInterestingAircraft = useMemo(
    () =>
      interestingAircraft.aircraft
        .filter((item) =>
          interestingAircraftMatchesSearch(item, normalizedSearchQuery, infoByHex.get(item.hex))
        )
        .sort((left, right) => (right.lastSeen ?? 0) - (left.lastSeen ?? 0)),
    [infoByHex, interestingAircraft.aircraft, normalizedSearchQuery]
  );

  const selectedAircraft = useMemo(
    () => {
      const selected = enrichedAircraft.find((item) => item.hex === selectedHex) ?? selectedSnapshot;
      return selected ? mergeAircraftInfo(selected, infoByHex.get(selected.hex)) : null;
    },
    [enrichedAircraft, infoByHex, selectedHex, selectedSnapshot]
  );
  const selectedVisits = useMemo(() => {
    const listed = interestingAircraft.aircraft.find((item) => item.hex === selectedHex);
    const live = enrichedAircraft.find((item) => item.hex === selectedHex);
    return visitCount(live?.visits30d ?? listed?.visits30d ?? null, listed?.legacyVisits ?? null);
  }, [enrichedAircraft, interestingAircraft.aircraft, selectedHex]);

  const handleSelectAircraft = (item: Aircraft) => {
    userDismissedHexesRef.current.delete(item.hex);
    setSelectedHex(item.hex);
    setSelectedSnapshot(item);
  };

  const handleSelectInterestingAircraft = (item: InterestingAircraft) => {
    handleSelectAircraft(mergeAircraftInfo(interestingToAircraft(item), infoByHex.get(item.hex)));
  };

  const handleManualCloseDetail = () => {
    if (selectedHex) {
      userDismissedHexesRef.current.add(selectedHex);
    }
    setSelectedHex(null);
    setSelectedSnapshot(null);
  };

  const handleAutoCloseDetail = () => {
    setSelectedHex(null);
    setSelectedSnapshot(null);
  };

  useInterestingAutoNav({
    aircraft: enrichedAircraft,
    selectedHex,
    onSelectAircraft: handleSelectAircraft,
    onCloseDetail: handleAutoCloseDetail,
    userDismissedHexes: userDismissedHexesRef.current,
    categoryOrder
  });

  if (isScreenBlank) {
    return (
      <button
        aria-label="Wake display"
        className="screen-blanker"
        type="button"
        onPointerDown={wakeScreen}
      />
    );
  }

  if (selectedAircraft) {
    return (
      <AircraftDetail
        aircraft={selectedAircraft}
        initialInfo={infoByHex.get(selectedAircraft.hex)}
        visits={selectedVisits}
        onBack={handleManualCloseDetail}
      />
    );
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand__icon" aria-hidden="true">✈</span>
          <div><strong>Aircraft Tracker</strong><small>Interesting · last 30 days</small></div>
        </div>
        <StatusLine connection={connection} lastUpdated={lastUpdated} />
      </header>

      <section className="view-content">
        <>
          <div className="aircraft-search" role="search">
              <label className="aircraft-search__label" htmlFor="aircraft-search-input">
                Search tail or flight
              </label>
              <input
                id="aircraft-search-input"
                type="search"
                value={searchQuery}
                autoComplete="off"
                inputMode="search"
                placeholder="KOW25 or N577CS"
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              {searchQuery && (
                <button className="aircraft-search__clear" type="button" onClick={() => setSearchQuery("")}>
                  Clear
                </button>
              )}
          </div>
          <InterestingAircraftList
            aircraft={filteredInterestingAircraft}
            loading={interestingAircraft.connection === "loading"}
            error={interestingAircraft.error}
            emptyMessage={normalizedSearchQuery ? "No interesting aircraft match that tail or flight" : "No interesting aircraft in the last 30 days"}
            infoByHex={infoByHex}
            onSelect={handleSelectInterestingAircraft}
          />
        </>
      </section>
    </main>
  );
}
