import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, Marker, Polygon, Polyline, TileLayer, Tooltip, ZoomControl, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CARTO_ATTRIBUTION, OSM_ATTRIBUTION, OSM_TILES, RADAR_ATTRIBUTION, RADAR_TILES, cartoTileUrl } from "../../lib/basemap";
import { precipZonesAt } from "../../lib/weather-precip";
import {
  AIRPORTS,
  buildRegionalTraffic,
  flightPoseAt,
  routeProgressPoints,
  type RegionalFlight,
} from "../../lib/weather-traffic";
import type { ScenarioClock } from "../../lib/weather-time";
import type { SimulationState } from "../../lib/simulation/types";

export type MapLayers = {
  radar: boolean;
  wind: boolean;
  clouds: boolean;
  visibility: boolean;
  airports: boolean;
  traffic: boolean;
  precip: boolean;
};

export type StationMarker = {
  icao: string;
  code: string;
  position: [number, number];
  flightCategory: string;
  windDirection: number | null;
  windSpeedKt: number;
  visibility: string;
  ceiling: string;
  observedAt: string;
};

export type MapFocus =
  | { kind: "station"; id: string; token: number }
  | { kind: "corridor"; token: number }
  | { kind: "flight"; id: string; token: number };

const CATEGORY_COLOR: Record<string, string> = {
  VFR: "#157a45",
  MVFR: "#304cb2",
  IFR: "#e31837",
  LIFR: "#7c3aed",
};

function airportIcon(code: string, category: string | undefined, hint?: string) {
  const color = CATEGORY_COLOR[category ?? ""] ?? "#142d58";
  return L.divIcon({
    className: "wx-dot",
    iconSize: hint ? [120, 44] : [36, 24],
    iconAnchor: [18, 12],
    html: `<div class="wx-dot__wrap"><span class="wx-dot__code" style="color:${color}">${code}</span>${
      hint ? `<span class="wx-dot__hint">${hint}</span>` : ""
    }</div>`,
  });
}

function windIcon(direction: number | null, speed: number) {
  const rotate = direction == null ? 0 : direction;
  return L.divIcon({
    className: "wx-wind",
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    html: `<span class="wx-wind__barb" style="transform:rotate(${rotate}deg)" title="${speed} kt">${speed}</span>`,
  });
}

function trafficIcon(flight: string, degrees: number, selected: boolean) {
  const size = selected ? 36 : 26;
  const fill = selected ? "#304cb2" : "#142d58";
  return L.divIcon({
    className: "wx-plane",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<span class="wx-plane__btn ${selected ? "is-selected" : ""}" title="${flight}" style="--heading:${degrees}deg">
      <svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><path fill="${fill}" d="M32 3l5 20 18 6-2 5-16-4-2 16 8 6v4l-11-3-11 3v-4l8-6-2-16-16 4-2-5 18-6z"/></svg>
    </span>`,
  });
}

function Basemap({ onFallback }: { onFallback: (reason: string) => void }) {
  const carto = cartoTileUrl();
  const [useOsm, setUseOsm] = useState(!carto);
  const reported = useRef(false);
  useEffect(() => {
    if (!carto && !reported.current) {
      reported.current = true;
      onFallback("No CARTO key is configured. OpenStreetMap is the basemap.");
    }
  }, [carto, onFallback]);
  if (useOsm || !carto) {
    return <TileLayer url={OSM_TILES} attribution={OSM_ATTRIBUTION} maxZoom={19} />;
  }
  return (
    <TileLayer
      url={carto}
      attribution={CARTO_ATTRIBUTION}
      maxZoom={20}
      eventHandlers={{
        tileerror: () => {
          if (reported.current) return;
          reported.current = true;
          setUseOsm(true);
          onFallback("CARTO tiles failed. OpenStreetMap is the fallback.");
        },
      }}
    />
  );
}

function MapCamera({ focus, flights }: { focus: MapFocus | null; flights: RegionalFlight[] }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    if (focus.kind === "corridor") {
      map.fitBounds([AIRPORTS.DEN, AIRPORTS.MCI], { padding: [40, 40], maxZoom: 6 });
      return;
    }
    if (focus.kind === "flight") {
      const flight = flights.find((item) => item.id === focus.id);
      if (!flight) return;
      map.fitBounds([flight.origin, flight.destination], { padding: [48, 48], maxZoom: 6 });
      return;
    }
    const station = Object.entries(AIRPORTS).find(([code]) => `K${code}` === focus.id || code === focus.id);
    if (station) map.setView(station[1], 8);
  }, [focus, flights, map]);
  return null;
}

export function RouteMap({
  state,
  live,
  scenarioMinute,
  selectedId,
  layers,
  stations,
  focus,
  onSelectFlight,
  onSelectStation,
  onOpenAircraft,
  onBasemapNote,
  onRadarError,
}: {
  state: SimulationState;
  live: boolean;
  scenarioMinute: ScenarioClock;
  selectedId: string;
  layers: MapLayers;
  stations: StationMarker[];
  focus: MapFocus | null;
  onSelectFlight: (id: string) => void;
  onSelectStation: (icao: string) => void;
  onOpenAircraft: (id: "sw412" | "sw2847") => void;
  onBasemapNote: (note: string) => void;
  onRadarError: () => void;
}) {
  const traffic = useMemo(
    () => buildRegionalTraffic(state).filter((flight) => flight.simulationId),
    [state],
  );
  const selected = traffic.find((flight) => flight.id === selectedId) ?? traffic[0];
  const precip = layers.precip && !live ? precipZonesAt(scenarioMinute) : [];
  const route = selected && layers.traffic && !live ? routeProgressPoints(selected, scenarioMinute) : null;

  const groundHint = traffic
    .map((flight) => {
      const pose = flightPoseAt(flight, scenarioMinute);
      if (!pose?.groundLabel) return null;
      return `${flight.flight} · ${pose.groundLabel}`;
    })
    .filter(Boolean)
    .join(" · ");

  return (
    <MapContainer center={[39.1, -98.4]} zoom={5.25} zoomSnap={0.25} zoomControl={false} scrollWheelZoom style={{ height: "100%", width: "100%" }}>
      <ZoomControl position="topright" />
      <Basemap onFallback={onBasemapNote} />
      {layers.radar && live ? (
        <TileLayer
          url={RADAR_TILES}
          attribution={RADAR_ATTRIBUTION}
          opacity={0.6}
          maxZoom={10}
          eventHandlers={{ tileerror: () => onRadarError() }}
        />
      ) : null}
      <MapCamera focus={focus} flights={traffic} />
      {precip.map((zone, index) => (
        <Polygon
          key={`${zone.intensity}-${index}`}
          positions={zone.ring}
          pathOptions={{
            color: zone.intensity === "moderate" ? "#4f78b8" : "#8aaed4",
            weight: 1,
            fillColor: zone.intensity === "moderate" ? "#6d96d4" : "#a9c4e8",
            fillOpacity: zone.intensity === "moderate" ? 0.38 : 0.22,
          }}
        />
      ))}
      {route ? (
        <>
          <Polyline positions={route.flown} pathOptions={{ color: "#304cb2", weight: 3, opacity: 0.95 }} />
          <Polyline positions={route.remaining} pathOptions={{ color: "#304cb2", weight: 2, opacity: 0.45, dashArray: "6 8" }} />
        </>
      ) : null}
      {layers.airports
        ? stations.map((station) => (
            <Marker
              key={station.icao}
              position={station.position}
              icon={airportIcon(
                station.code,
                station.flightCategory,
                [
                  station.icao === "KMCI" && !live ? groundHint : "",
                  layers.visibility ? station.visibility : "",
                  layers.clouds ? station.ceiling : "",
                ]
                  .filter(Boolean)
                  .join(" · ") || undefined,
              )}
              eventHandlers={{ click: () => onSelectStation(station.icao) }}
            >
              <Tooltip direction="top" opacity={1}>
                <strong>{station.code}</strong>
                <br />
                {station.flightCategory || "No category"}
                {layers.visibility ? ` · ${station.visibility}` : ""}
                {layers.clouds ? ` · ${station.ceiling}` : ""}
                {layers.wind && station.windDirection != null ? ` · ${station.windDirection}° ${station.windSpeedKt} kt` : ""}
              </Tooltip>
            </Marker>
          ))
        : null}
      {layers.wind
        ? stations.map((station) =>
            station.windDirection == null ? null : (
              <Marker key={`${station.icao}-wind`} position={station.position} icon={windIcon(station.windDirection, station.windSpeedKt)} interactive={false} />
            ),
          )
        : null}
      {layers.traffic && !live
        ? traffic.map((flight) => {
            const pose = flightPoseAt(flight, scenarioMinute);
            if (!pose) return null;
            const position = pose.airborne
              ? pose.position
              : pose.atAirport === "destination"
                ? flight.destination
                : flight.origin;
            return (
              <Marker
                key={flight.id}
                position={position}
                icon={trafficIcon(flight.flight, pose.bearing - 90, flight.id === selectedId)}
                zIndexOffset={flight.id === selectedId ? 500 : 200}
                eventHandlers={{
                  click: () => {
                    onSelectFlight(flight.id);
                    if (flight.simulationId) onOpenAircraft(flight.simulationId);
                  },
                }}
              >
                <Tooltip direction="top" opacity={1}>
                  {flight.flight} · classroom scenario · {flight.status}
                </Tooltip>
              </Marker>
            );
          })
        : null}
    </MapContainer>
  );
}
