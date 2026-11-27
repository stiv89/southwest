import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SimulationState } from "../../lib/simulation/types";
import { AIRPORTS } from "../../lib/weather-traffic";
import {
  clockToMinutes,
  minutesToClock,
  WEATHER_MAX,
  WEATHER_MIN,
  WEATHER_PLAY_RATE,
  WEATHER_TIMELINE,
  type ScenarioClock,
} from "../../lib/weather-time";
import type { DemoRole } from "../../lib/shared-case";
import type { WatchFlight } from "../../lib/simulation/types";
import { reviewWeatherImpact, type WeatherFinding } from "../../orchestration/orchestrator";
import { RouteMap, type MapFocus, type MapLayers, type StationMarker } from "./RouteMap";

type ForecastPeriod = {
  from: string;
  to: string;
  summary: string;
  windDirection: number | null;
  windSpeedKt: number;
  windShift: boolean;
  lowVisibility: boolean;
  storms: boolean;
};

type StationReport = {
  station: string;
  rawMetar: string;
  observedAt: string;
  visibility: string;
  ceiling: string;
  flightCategory: string;
  windDirection: number | null;
  windSpeedKt: number;
  windGustKt: number | null;
  temperatureC: number | null;
  dewpointC: number | null;
  altimeterHg: number | null;
  weather: string;
  observationStale: boolean;
};

type TafReport = {
  station: string;
  rawTaf: string;
  issuedAt: string | null;
  periods: ForecastPeriod[];
};

type RegionReport = {
  source: string;
  stale: boolean;
  fetchedAt: string;
  stations: StationReport[];
  tafs: TafReport[];
  error?: string;
};

type KpiId = "category" | "wind" | "visibility" | "ceiling";

const CODES: Record<string, { code: string; position: [number, number] }> = {
  KMCI: { code: "MCI", position: AIRPORTS.MCI },
  KDEN: { code: "DEN", position: AIRPORTS.DEN },
  KSTL: { code: "STL", position: AIRPORTS.STL },
  KOMA: { code: "OMA", position: AIRPORTS.OMA },
  KMDW: { code: "MDW", position: AIRPORTS.MDW },
};

const SCENARIO_LAYERS: MapLayers = {
  radar: false,
  wind: true,
  clouds: true,
  visibility: true,
  airports: true,
  traffic: true,
  precip: true,
};

const LIVE_LAYERS: MapLayers = {
  radar: true,
  wind: true,
  clouds: false,
  visibility: false,
  airports: true,
  traffic: false,
  precip: false,
};

function scenarioWind(minute: ScenarioClock) {
  if (minute >= 15 * 60) return { direction: 280, speed: 18, text: "280° 18 kt" };
  return { direction: 240, speed: 12, text: "240° 12 kt" };
}

function scenarioStations(minute: ScenarioClock): StationMarker[] {
  const wind = scenarioWind(minute);
  return [
    {
      icao: "KMCI",
      code: "MCI",
      position: AIRPORTS.MCI,
      flightCategory: "VFR",
      windDirection: wind.direction,
      windSpeedKt: wind.speed,
      visibility: "10 sm",
      ceiling: minute >= 15 * 60 ? "SCT 8,000 ft" : "BKN 4,500 ft",
      observedAt: "",
    },
    {
      icao: "KDEN",
      code: "DEN",
      position: AIRPORTS.DEN,
      flightCategory: "",
      windDirection: null,
      windSpeedKt: 0,
      visibility: "Not in this scenario",
      ceiling: "Not in this scenario",
      observedAt: "",
    },
  ];
}

function Compass({ degrees }: { degrees: number | null }) {
  const rotate = degrees ?? 0;
  return (
    <svg className="wx-compass" viewBox="0 0 72 72" aria-hidden="true">
      <circle cx="36" cy="36" r="30" fill="none" stroke="#d5deea" strokeWidth="2" />
      <text x="36" y="14" textAnchor="middle" fill="#64748b" fontSize="9" fontWeight="700">N</text>
      <g transform={`rotate(${rotate} 36 36)`}>
        <path d="M36 16l4 22h-8z" fill="#304cb2" />
        <path d="M36 56l-4-18h8z" fill="#142d58" opacity="0.28" />
      </g>
    </svg>
  );
}

function clockLabel(iso: string) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "Unknown time";
  return new Date(time).toLocaleString(undefined, { hour: "2-digit", minute: "2-digit", month: "short", day: "numeric" });
}

const SHIFT_MINUTE = 15 * 60;

function timeKind(flight: WatchFlight) {
  return flight.type === "arrival" ? "estimated arrival" : "estimated departure";
}

function timeTag(flight: WatchFlight) {
  return flight.type === "arrival" ? "ETA" : "ETD";
}

function relationTo(changeMin: number, flight: WatchFlight) {
  const at = clockToMinutes(flight.currentEta);
  if (!Number.isFinite(at)) return `${flight.flight} has no clock in the session`;
  const delta = changeMin - at;
  if (delta === 0) return `at the same time as ${flight.flight}'s ${timeKind(flight)}`;
  const minutes = Math.abs(delta);
  const unit = minutes === 1 ? "minute" : "minutes";
  return `${minutes} ${unit} ${delta > 0 ? "after" : "before"} ${flight.flight}'s ${timeKind(flight)}`;
}

export function Weather({
  state,
  role,
  onOpenFlight,
  onRecordWeatherNote,
}: {
  state: SimulationState;
  role: DemoRole;
  onOpenFlight: (flightId: "sw412" | "sw2847") => void;
  onRecordWeatherNote: (note: { source: "scenario" | "live"; station: string; summary: string }) => Promise<unknown>;
}) {
  const mapCardRef = useRef<HTMLElement>(null);
  const reviewToken = useRef(0);
  const [mode, setMode] = useState<"scenario" | "live">("scenario");
  const [layers, setLayers] = useState<MapLayers>(SCENARIO_LAYERS);
  const [region, setRegion] = useState<RegionReport | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [stationId, setStationId] = useState("KMCI");
  const [query, setQuery] = useState("");
  const [scenarioMinute, setScenarioMinute] = useState<ScenarioClock>(WEATHER_MIN);
  const [playing, setPlaying] = useState(false);
  const [tafIndex, setTafIndex] = useState(0);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [kpi, setKpi] = useState<KpiId | null>(null);
  const [basemapNote, setBasemapNote] = useState<string | null>(null);
  const [radarDown, setRadarDown] = useState(false);
  const [findings, setFindings] = useState<WeatherFinding[] | null>(null);
  const [reviewSummary, setReviewSummary] = useState<string | null>(null);
  const [reviewKey, setReviewKey] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [showRecommendation, setShowRecommendation] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [flightId, setFlightId] = useState("sw2847");
  const liveMode = mode === "live";

  const loadLive = useCallback((refresh = false) => {
    setLoading(true);
    setLiveError(null);
    void fetch(refresh ? "/api/weather/region?refresh=1" : "/api/weather/region")
      .then(async (response) => {
        const body = (await response.json()) as RegionReport & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Live weather is unavailable.");
        return body;
      })
      .then((report) => {
        setRegion(report);
        setRadarDown(false);
      })
      .catch((error: unknown) => {
        setLiveError(error instanceof Error ? error.message : "Live weather is unavailable.");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (liveMode) loadLive(false);
  }, [liveMode, loadLive]);

  useEffect(() => {
    if (!playing || liveMode) return;
    const tick = window.setInterval(() => {
      setScenarioMinute((current) => {
        const next = Math.min(WEATHER_MAX, current + WEATHER_PLAY_RATE / 2);
        if (next >= WEATHER_MAX) setPlaying(false);
        return next;
      });
    }, 500);
    return () => window.clearInterval(tick);
  }, [playing, liveMode]);

  const liveStations = useMemo<StationMarker[]>(() => {
    if (!region) return [];
    return region.stations
      .map((station) => {
        const known = CODES[station.station];
        if (!known) return null;
        return {
          icao: station.station,
          code: known.code,
          position: known.position,
          flightCategory: station.flightCategory,
          windDirection: station.windDirection,
          windSpeedKt: station.windSpeedKt,
          visibility: station.visibility,
          ceiling: station.ceiling,
          observedAt: station.observedAt,
        };
      })
      .filter((item): item is StationMarker => Boolean(item));
  }, [region]);

  const stations = liveMode ? liveStations : scenarioStations(scenarioMinute);
  const selectedStation = liveMode ? region?.stations.find((station) => station.station === stationId) ?? null : null;
  const selectedTaf = region?.tafs.find((taf) => taf.station === stationId) ?? null;
  const periods = selectedTaf?.periods ?? [];
  const activePeriod = periods[Math.min(tafIndex, Math.max(0, periods.length - 1))] ?? null;

  useEffect(() => {
    if (!playing || !liveMode || periods.length < 2) return;
    const tick = window.setInterval(() => {
      setTafIndex((current) => {
        if (current >= periods.length - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, 1200);
    return () => window.clearInterval(tick);
  }, [playing, liveMode, periods.length]);

  const scenarioWindNow = scenarioWind(scenarioMinute);
  const scenarioKnown = !liveMode && stationId === "KMCI";
  const unavailable = loading ? "Loading" : "Unavailable";
  const kpis = liveMode
    ? selectedStation
      ? {
          category: selectedStation.flightCategory || "Unknown",
          wind: `${selectedStation.windDirection ?? "VRB"}° ${selectedStation.windSpeedKt} kt${selectedStation.windGustKt ? ` G${selectedStation.windGustKt}` : ""}`,
          visibility: selectedStation.visibility,
          ceiling: selectedStation.ceiling,
        }
      : { category: unavailable, wind: unavailable, visibility: unavailable, ceiling: unavailable }
    : scenarioKnown
      ? {
          category: "VFR",
          wind: scenarioWindNow.text,
          visibility: "10 sm",
          ceiling: scenarioMinute >= 15 * 60 ? "SCT 8,000 ft" : "BKN 4,500 ft",
        }
      : {
          category: "Not in this scenario",
          wind: "Not in this scenario",
          visibility: "Not in this scenario",
          ceiling: "Not in this scenario",
        };

  const matches = Object.entries(CODES).filter(([icao, item]) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${icao} ${item.code}`.toLowerCase().includes(needle);
  });

  const fresh = region ? clockLabel(region.fetchedAt) : null;
  const monitored = (["sw2847", "sw412"] as const)
    .map((id) => state.flights.find((flight) => flight.id === id))
    .filter((flight): flight is WatchFlight => Boolean(flight));
  const notablePeriod = periods.find((period) => period.windShift || period.lowVisibility || period.storms) ?? activePeriod;
  const scenarioPending = !liveMode && scenarioKnown && scenarioMinute < SHIFT_MINUTE;
  const scenarioDone = !liveMode && scenarioKnown && scenarioMinute >= SHIFT_MINUTE;
  const currentWind = liveMode
    ? selectedStation
      ? { direction: selectedStation.windDirection, speed: selectedStation.windSpeedKt, text: `${selectedStation.windDirection ?? "VRB"}° ${selectedStation.windSpeedKt} kt` }
      : null
    : scenarioKnown
      ? { direction: scenarioWindNow.direction, speed: scenarioWindNow.speed, text: scenarioWindNow.text }
      : null;
  const nextWind = scenarioPending
    ? { direction: 280, speed: 18, text: "280° 18 kt", at: "15:00" }
    : liveMode && notablePeriod
      ? { direction: notablePeriod.windDirection, speed: notablePeriod.windSpeedKt, text: `${notablePeriod.windDirection ?? "VRB"}° ${notablePeriod.windSpeedKt} kt`, at: clockLabel(notablePeriod.from) }
      : null;
  const relation = scenarioPending
    ? `${monitored.map((flight) => relationTo(SHIFT_MINUTE, flight)).join(". ")}.`
    : scenarioDone
      ? "This scripted change is already on the scenario clock."
      : liveMode
        ? "Classroom flight times use the scenario clock. They are not timestamps on this TAF."
        : "This airport has no scripted weather change.";
  const reviewInput = {
    source: liveMode ? "live" as const : "scenario" as const,
    station: liveMode ? stationId : "KMCI",
    observedLabel: liveMode ? (selectedStation ? clockLabel(selectedStation.observedAt) : "not loaded") : minutesToClock(scenarioMinute),
    currentWind: currentWind?.text ?? "unavailable",
    nextWind: nextWind?.text ?? null,
    nextAt: nextWind?.at ?? null,
    relation,
    flags: {
      windShift: Boolean(liveMode && notablePeriod?.windShift),
      lowVisibility: Boolean(liveMode && notablePeriod?.lowVisibility),
      storms: Boolean(liveMode && notablePeriod?.storms),
    },
    flights: monitored.map((flight) => ({ flight: flight.flight, when: `${timeTag(flight)} ${flight.currentEta} · classroom` })),
  };
  const noteSent = (state.weatherNotes ?? []).some((note) => note.summary === reviewSummary && note.station === reviewInput.station);

  function opsTag(flight: WatchFlight) {
    if (flight.delayApplied) {
      const delta = clockToMinutes(flight.currentEta) - clockToMinutes(flight.originalEta);
      if (delta > 0) return `+${delta} min delay`;
    }
    if (flight.id === "sw412" && state.gateConflict.approved) return "Gate changed";
    return flight.status.split(" · ")[0] || flight.status;
  }

  function conditionAt(minute: number) {
    const wind = scenarioWind(minute);
    return `${wind.text} · ${minute >= SHIFT_MINUTE ? "SCT 8,000 ft" : "BKN 4,500 ft"}`;
  }

  function chooseMode(next: "scenario" | "live") {
    setMode(next);
    setPlaying(false);
    setLayers(next === "live" ? LIVE_LAYERS : SCENARIO_LAYERS);
    reviewToken.current += 1;
    setReviewing(false);
    setFindings(null);
    setReviewSummary(null);
    setReviewKey("");
    setShowRecommendation(false);
    setCompareOpen(false);
    setKpi(null);
    setFocus({ kind: "corridor", token: Date.now() });
  }

  function toggle(layer: keyof MapLayers) {
    setLayers((current) => ({ ...current, [layer]: !current[layer] }));
  }

  function selectStation(icao: string) {
    setStationId(icao);
    setTafIndex(0);
    setFocus({ kind: "station", id: icao, token: Date.now() });
  }

  function analyze(reevaluate = false) {
    if (reviewing) return;
    if (liveMode && !selectedStation) return;
    if (!liveMode && !scenarioKnown) return;
    const key = JSON.stringify(reviewInput);
    const token = reviewToken.current + 1;
    reviewToken.current = token;
    setReviewing(true);
    setNoteError(null);
    window.setTimeout(() => {
      if (token !== reviewToken.current) return;
      const review = reviewWeatherImpact(reviewInput);
      const same = reevaluate && key === reviewKey;
      setFindings(
        same
          ? [...review.findings, { agent: "Orchestrator", text: "Reevaluated from the current weather state. The finding did not change." }]
          : review.findings,
      );
      setReviewSummary(review.summary);
      setReviewKey(key);
      setShowRecommendation(false);
      setReviewing(false);
    }, 400);
  }

  function locateFlight(id: "sw412" | "sw2847") {
    setFlightId(id);
    setFocus({ kind: "flight", id, token: Date.now() });
    mapCardRef.current?.scrollIntoView({ block: "nearest" });
  }

  function showChange() {
    const station = liveMode ? stationId : "KMCI";
    selectStation(station);
    if (!liveMode) {
      setScenarioMinute(SHIFT_MINUTE);
      setPlaying(false);
    }
    mapCardRef.current?.scrollIntoView({ block: "nearest" });
  }

  async function publishNote() {
    if (!reviewSummary || role !== "dispatch" || noteSent || noteBusy) return;
    setNoteBusy(true);
    setNoteError(null);
    try {
      await onRecordWeatherNote({ source: reviewInput.source, station: reviewInput.station, summary: reviewSummary });
    } catch (error) {
      setNoteError(error instanceof Error ? error.message : "The weather note was not saved.");
    } finally {
      setNoteBusy(false);
    }
  }

  const layerControls: { id: keyof MapLayers; label: string; disabled?: boolean; reason?: string }[] = [
    { id: "airports", label: "Airports" },
    { id: "radar", label: "Radar", disabled: !liveMode, reason: liveMode ? undefined : "Radar is the live NEXRAD composite. Scenario mode uses scripted precipitation instead." },
    { id: "wind", label: "Wind" },
    { id: "clouds", label: "Clouds" },
    { id: "visibility", label: "Visibility" },
    { id: "traffic", label: "Scenario traffic", disabled: liveMode, reason: "Live aircraft positions are not connected. The two classroom flights stay in Scenario." },
    { id: "precip", label: "Scenario precipitation", disabled: liveMode, reason: "This polygon is the classroom timeline, not observed radar." },
  ];

  return (
    <section className="page-screen wx-desk" aria-labelledby="weather-heading">
      <header className="fw-head">
        <div>
          <h2 id="weather-heading">Weather</h2>
          <p>{liveMode ? "Live observations · NOAA Aviation Weather Center" : "Scenario timeline · classroom weather"}</p>
        </div>
        <div className="wx-head-tools">
          {liveMode && fresh ? <span className={region?.stale ? "is-late" : ""}>{region?.stale ? `Stale cache · ${fresh}` : `Fetched ${fresh}`}</span> : null}
          <div className="mode-switch" role="group" aria-label="Weather source">
            <button type="button" aria-pressed={mode === "scenario"} onClick={() => chooseMode("scenario")}>Scenario</button>
            <button type="button" aria-pressed={mode === "live"} onClick={() => chooseMode("live")}>Live</button>
          </div>
        </div>
      </header>

      {liveMode && loading && !region ? <p className="wx-banner">Requesting observations…</p> : null}
      {liveMode && liveError ? (
        <p className="wx-banner is-error">
          {liveError}
          <button type="button" onClick={() => loadLive(true)}>Retry</button>
        </p>
      ) : null}
      {liveMode && region?.stale ? (
        <p className="wx-banner">
          Showing the last saved observation because the latest request failed.
          <button type="button" onClick={() => loadLive(true)}>Retry</button>
        </p>
      ) : null}
      {basemapNote ? <p className="wx-banner">{basemapNote}</p> : null}

      <div className="wx-kpis">
        {(
          [
            ["category", "Flight category", kpis.category],
            ["wind", "Wind", kpis.wind],
            ["visibility", "Visibility", kpis.visibility],
            ["ceiling", "Ceiling", kpis.ceiling],
          ] as const
        ).map(([id, label, value]) => (
          <button key={id} type="button" className={kpi === id ? "wx-kpi is-open" : "wx-kpi"} aria-pressed={kpi === id} onClick={() => setKpi(kpi === id ? null : id)}>
            <span>{label}</span>
            <strong>{value}</strong>
          </button>
        ))}
      </div>
      {kpi ? (
        <article className="fw-card wx-report">
          <h2>{kpi === "category" ? "Flight category" : kpi[0].toUpperCase() + kpi.slice(1)}</h2>
          <p>{kpis[kpi]}</p>
          <p className="wx-source">
            {liveMode
              ? `${stationId} · ${selectedStation ? clockLabel(selectedStation.observedAt) : "No observation"} · Aviation Weather Center`
              : `Scenario value at ${minutesToClock(scenarioMinute)}. Not a METAR.`}
          </p>
          {selectedStation?.observationStale ? <p className="wx-source">This observation is older than 90 minutes.</p> : null}
          <button type="button" onClick={() => onOpenFlight("sw2847")}>Open SW 2847</button>
        </article>
      ) : null}

      <div className="wx-layout">
        <article className="fw-card wx-map-card" ref={mapCardRef}>
          <header className="fw-card-head">
            <div>
              <h2>Regional map</h2>
              <p className="wx-source">{liveMode ? "Live weather layers use observations and NEXRAD." : "Scenario traffic is the classroom pair only."}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                const node = mapCardRef.current;
                if (!node) return;
                if (document.fullscreenElement) void document.exitFullscreen();
                else void node.requestFullscreen();
              }}
            >
              Full screen
            </button>
          </header>
          <div className="wx-map-tools">
            <label>
              <span className="sr-only">Search airports</span>
              <input value={query} placeholder="Search KMCI, DEN…" onChange={(event) => setQuery(event.target.value)} />
            </label>
            <div className="wx-search-list">
              {matches.map(([icao, item]) => (
                <button key={icao} type="button" onClick={() => selectStation(icao)}>
                  {item.code} · {icao}
                </button>
              ))}
              {matches.length === 0 ? <span>No airport in this region matches.</span> : null}
            </div>
            <div className="wx-regions" role="group" aria-label="Region">
              <button type="button" onClick={() => selectStation("KMCI")}>MCI</button>
              <button type="button" onClick={() => selectStation("KDEN")}>DEN</button>
              <button type="button" onClick={() => setFocus({ kind: "corridor", token: Date.now() })}>DEN–MCI</button>
            </div>
          </div>
          <div className="wx-map-frame" data-testid="weather-map">
            <RouteMap
              state={state}
              live={liveMode}
              scenarioMinute={scenarioMinute}
              selectedId={flightId}
              layers={layers}
              stations={stations}
              focus={focus}
              onSelectFlight={(id) => {
                setFlightId(id);
                setFocus({ kind: "flight", id, token: Date.now() });
              }}
              onSelectStation={selectStation}
              onOpenAircraft={onOpenFlight}
              onBasemapNote={setBasemapNote}
              onRadarError={() => setRadarDown(true)}
            />
            <fieldset className="wx-layers">
              <legend>Layers</legend>
              {layerControls.map((control) => (
                <label key={control.id} title={control.reason}>
                  <input type="checkbox" checked={layers[control.id]} disabled={control.disabled} onChange={() => toggle(control.id)} />
                  {control.label}
                </label>
              ))}
              {radarDown && layers.radar ? <span>Radar tiles did not load.</span> : null}
            </fieldset>
            <div className="wx-scrubber" data-testid="weather-timebar" role="group" aria-label={liveMode ? "Forecast periods" : "Scenario time"}>
              <button
                type="button"
                data-testid="weather-play"
                aria-pressed={playing}
                disabled={liveMode && periods.length < 2}
                onClick={() => setPlaying((value) => !value)}
              >
                {playing ? "Pause" : "Play"}
              </button>
              {liveMode ? (
                periods.length === 0 ? (
                  <span>No TAF periods were returned for {stationId}.</span>
                ) : (
                  periods.map((period, index) => (
                    <button key={`${period.from}-${period.to}`} type="button" className={index === tafIndex ? "is-active" : ""} onClick={() => { setTafIndex(index); setPlaying(false); }}>
                      {clockLabel(period.from)}
                    </button>
                  ))
                )
              ) : (
                WEATHER_TIMELINE.map((slot) => (
                  <button
                    key={slot.id}
                    type="button"
                    className={Math.abs(scenarioMinute - slot.minutes) < 4 ? "is-active" : ""}
                    data-testid={`weather-time-${slot.id}`}
                    onClick={() => { setScenarioMinute(slot.minutes); setPlaying(false); }}
                  >
                    {slot.label}
                  </button>
                ))
              )}
              <span>{liveMode ? (activePeriod ? clockLabel(activePeriod.from) : "") : minutesToClock(scenarioMinute)}</span>
            </div>
          </div>
        </article>

        <article className="fw-card" data-testid="weather-panel">
          <header className="fw-card-head">
            <div>
              <h2>{stationId} conditions</h2>
              <p className="wx-source">{liveMode ? "Decoded from the METAR and TAF." : "Scripted scenario. No METAR is loaded in this mode."}</p>
            </div>
          </header>
          {liveMode && !selectedStation && !loading ? <p>No observation is available for {stationId}.</p> : null}
          {liveMode && selectedStation ? (
            <>
              <p className="wx-raw">{selectedStation.rawMetar || "The METAR text was not included."}</p>
              <ul className="wx-facts">
                <li><span>Category</span><strong>{selectedStation.flightCategory}</strong></li>
                <li><span>Wind</span><strong>{kpis.wind}</strong></li>
                <li><span>Visibility</span><strong>{selectedStation.visibility}</strong></li>
                <li><span>Ceiling</span><strong>{selectedStation.ceiling}</strong></li>
                <li><span>Temp / dew</span><strong>{selectedStation.temperatureC ?? "—"} / {selectedStation.dewpointC ?? "—"} °C</strong></li>
                <li><span>Altimeter</span><strong>{selectedStation.altimeterHg == null ? "—" : `${(selectedStation.altimeterHg * 0.02953).toFixed(2)} inHg`}</strong></li>
                <li><span>Weather</span><strong>{selectedStation.weather || "None reported"}</strong></li>
              </ul>
              <h3>TAF</h3>
              {selectedTaf?.rawTaf ? <p className="wx-raw">{selectedTaf.rawTaf}</p> : <p>No TAF was returned for {stationId}.</p>}
              {activePeriod ? <p className="wx-source">Selected period · {activePeriod.summary}</p> : null}
            </>
          ) : null}
          {!liveMode && scenarioKnown ? (
            <ul className="wx-facts">
              <li><span>Category</span><strong>VFR · scenario</strong></li>
              <li><span>Wind</span><strong>{kpis.wind}</strong></li>
              <li><span>Visibility</span><strong>{kpis.visibility}</strong></li>
              <li><span>Ceiling</span><strong>{kpis.ceiling}</strong></li>
              <li><span>Next scripted change</span><strong>15:00 · 280° 18 kt · SCT 8,000 ft</strong></li>
            </ul>
          ) : null}
          {!liveMode && !scenarioKnown ? <p>This airport has no scripted weather. KMCI is the only scenario station.</p> : null}
        </article>
      </div>

      <article className="fw-card wx-impact">
        <header className="fw-card-head">
          <div>
            <h2>Operational impact</h2>
            <p>Weather-related operational assessment</p>
          </div>
          <span className="wx-source">{liveMode ? "Live" : "Scenario"}</span>
        </header>
        <div className="wx-impact-grid">
          <section>
            <h3>{scenarioDone ? "Wind change in effect" : liveMode ? "Forecast on file" : "Upcoming wind shift"}</h3>
            <p className="wx-source">
              {scenarioPending ? "Expected at 15:00 · MCI" : scenarioDone ? "In effect at 15:00 · MCI" : liveMode && nextWind ? `${nextWind.at} · ${stationId}` : relation}
            </p>
            {currentWind && (scenarioPending || scenarioDone || nextWind) ? (
              <div className="wx-wind-pair">
                <div>
                  <Compass degrees={scenarioDone ? 240 : currentWind.direction} />
                  <strong>{scenarioDone ? 12 : currentWind.speed} kt</strong>
                  <span>{scenarioDone ? "Earlier · 240°" : `Current · ${currentWind.direction ?? "VRB"}°`}</span>
                </div>
                <div>
                  <Compass degrees={scenarioPending ? 280 : scenarioDone ? currentWind.direction : nextWind?.direction ?? null} />
                  <strong>{scenarioPending ? 18 : scenarioDone ? currentWind.speed : nextWind?.speed ?? "—"} kt</strong>
                  <span>{scenarioPending ? "Forecast · 280°" : scenarioDone ? `Now · ${currentWind.direction ?? "VRB"}°` : `TAF · ${nextWind?.direction ?? "VRB"}°`}</span>
                </div>
              </div>
            ) : (
              <p>{relation}</p>
            )}
            {currentWind ? <p>{relation}</p> : null}
            <div className="wx-impact-actions">
              <button type="button" onClick={() => setCompareOpen((open) => !open)} disabled={!scenarioKnown && !liveMode}>Compare conditions</button>
              <button type="button" onClick={showChange} disabled={liveMode && !selectedStation}>Show on map</button>
            </div>
            {compareOpen && scenarioKnown ? (
              <ul className="wx-compare">
                {monitored.map((flight) => (
                  <li key={flight.id}>At {flight.flight} {timeTag(flight)} {flight.currentEta} · {conditionAt(clockToMinutes(flight.currentEta))}</li>
                ))}
                <li>At 15:00 · {conditionAt(SHIFT_MINUTE)}</li>
              </ul>
            ) : null}
            {compareOpen && liveMode ? (
              <ul className="wx-compare">
                <li>Observed · {currentWind?.text ?? "No observation"} · {selectedStation?.visibility ?? "—"} · {selectedStation?.ceiling ?? "—"}</li>
                <li>TAF · {notablePeriod ? notablePeriod.summary : "No TAF period was returned."}</li>
                <li>Classroom ETA and ETD stay on the scenario clock.</li>
              </ul>
            ) : null}
          </section>

          <section>
            <h3>Flight exposure</h3>
            <p className="wx-source">{monitored.length} monitored flights · classroom</p>
            <ul className="wx-flights">
              {monitored.map((flight) => (
                <li key={flight.id}>
                  <button type="button" className="wx-flight" onClick={() => onOpenFlight(flight.id as "sw412" | "sw2847")}>
                    <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 6l4 18 16 5-2 4-14-3-2 14 7 5v3l-9-2-9 2v-3l7-5-2-14-14 3-2-4 16-5z" /></svg>
                    <span>
                      <strong>{flight.flight}</strong>
                      <em>{flight.route} · {timeTag(flight)} {flight.currentEta}</em>
                    </span>
                    <span className="wx-flight-meta">
                      <span className="wx-tag">{opsTag(flight)}</span>
                      <span className="wx-tag is-weather">{findings ? "No weather impact confirmed" : "Weather impact not assessed"}</span>
                    </span>
                  </button>
                  <button type="button" onClick={() => locateFlight(flight.id as "sw412" | "sw2847")}>Map</button>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3>Weather assessment</h3>
            {findings ? (
              <ul className="wx-findings">
                {findings.map((finding, index) => (
                  <li key={`${finding.agent}-${index}`}>
                    <span>{finding.agent}</span>
                    <p>{finding.text}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No confirmed weather-related impact yet.</p>
            )}
            <p className="wx-source">The existing delay and gate change stay operational. This reading does not assume weather caused them.</p>
            <div className="wx-impact-actions">
              <button type="button" onClick={() => analyze(false)} disabled={reviewing || (liveMode ? !selectedStation : !scenarioKnown)}>
                {reviewing ? "Reading weather…" : "Analyze weather impact"}
              </button>
              {findings ? <button type="button" onClick={() => analyze(true)} disabled={reviewing}>Reevaluate</button> : null}
              {findings ? (
                <button type="button" aria-pressed={showRecommendation} onClick={() => setShowRecommendation((open) => !open)}>View recommendations</button>
              ) : null}
              <button
                type="button"
                onClick={() => void publishNote()}
                disabled={!reviewSummary || noteSent || noteBusy || role !== "dispatch"}
                title={role !== "dispatch" ? "Dispatch publishes the weather note." : noteSent ? "This note is already on the desk." : undefined}
              >
                {noteSent ? "Note sent" : noteBusy ? "Sending…" : "Create weather alert"}
              </button>
            </div>
            <p className="wx-source">Aircraft & Route Planning · Compliance / Safety</p>
            {showRecommendation ? <p>No operational recommendation was produced. {reviewSummary}</p> : null}
            {noteError ? <p className="wx-source is-late">{noteError}</p> : null}
          </section>
        </div>
      </article>
    </section>
  );
}
