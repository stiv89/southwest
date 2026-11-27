import { useEffect, useRef, useState } from "react";
import type { SimulationState } from "../../lib/simulation/types";
import type { DemoRole } from "../../lib/shared-case";
import { availableGates, pendingItems, WatchKpiDrawer, type KpiDrawerKind } from "./WatchKpiDrawer";
import { ApronBoard } from "./ApronBoard";
import { FlightOperations } from "./FlightOperations";
import type { FlightPanelId } from "./FlightRecordModal";
import { RampScene, type GateLabel, type RampCameraFocus, type RampSelection } from "./RampScene";

const ARRIVAL_OCCUPANCY = 20;
const DEPARTURE_LEAD = 5;
const DEPARTURE_OCCUPANCY = 30;

function deskMetrics(state: SimulationState) {
  return {
    flights: state.flights.length,
    onStand: state.flights.some((flight) => flight.id === "sw412") ? 1 : 0,
    available: availableGates(state).length,
    pending: pendingItems(state).length,
  };
}

function deskTime(clockValue?: string): string {
  if (!clockValue) return "";
  const [hourText, minute] = clockValue.split(":");
  const hour = Number(hourText);
  const suffix = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${minute} ${suffix}`;
}

function minutes(clock: string): number {
  const [hours, mins] = clock.split(":").map(Number);
  return hours * 60 + mins;
}

function clock(total: number): string {
  const hours = Math.floor(total / 60) % 24;
  const mins = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function leftOf(minute: number, start: number, span: number): string {
  return `${((minute - start) / span) * 100}%`;
}

function widthOf(start: number, end: number, span: number): string {
  return `${((end - start) / span) * 100}%`;
}

const HOURS = [1, 2, 4, 8] as const;

export function FlightWatch({
  state,
  role,
  initialSelection = null,
  onPublishDelay,
  onApproveGate,
  onRejectGate,
  onCompleteTask,
  onOfferFlight,
  onOpenFlight,
  locateRequest = null,
  actionBusy = false,
}: {
  state: SimulationState;
  role: DemoRole;
  initialSelection?: RampSelection | null;
  onPublishDelay: () => void;
  onApproveGate: () => void;
  onRejectGate: () => void;
  onCompleteTask: (taskId: string) => void;
  onOfferFlight: (passengerId: string) => void;
  onOpenFlight: (id: FlightPanelId) => void;
  locateRequest?: { id: FlightPanelId; token: number } | null;
  actionBusy?: boolean;
}) {
  const [selection, setSelection] = useState<RampSelection | null>(initialSelection);
  const [hours, setHours] = useState<(typeof HOURS)[number]>(2);
  const [moveHint, setMoveHint] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<"2d" | "3d">("2d");
  const [zoom, setZoom] = useState(1);
  const [cameraFocus, setCameraFocus] = useState<RampCameraFocus>("overview");
  const [frameToken, setFrameToken] = useState(0);
  const [detailsOn, setDetailsOn] = useState(false);
  const [drawer, setDrawer] = useState<KpiDrawerKind | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const inbound = state.flights.find((flight) => flight.id === "sw2847");
  const departure = state.flights.find((flight) => flight.id === "sw412");
  const conflict = state.gateConflict;
  const noticeSent = state.passengers.some((passenger) =>
    passenger.alerts.some((alert) => alert.startsWith("Gate changed")),
  );

  const arrivalStart = inbound ? minutes(inbound.currentEta) : 0;
  const arrivalEnd = arrivalStart + ARRIVAL_OCCUPANCY;
  const departureMoment = departure ? minutes(departure.currentEta) : 0;
  const departureStart = departureMoment - DEPARTURE_LEAD;
  const departureEnd = departureStart + DEPARTURE_OCCUPANCY;
  const overlapStart = Math.max(arrivalStart, departureStart);
  const overlapEnd = Math.min(arrivalEnd, departureEnd);
  const showOverlap = conflict.detected && !conflict.approved && overlapEnd > overlapStart;
  const windowCenter = 14 * 60 + 15;
  const windowSpan = hours * 60;
  const windowStart = windowCenter - windowSpan / 2;
  const tickStep = hours <= 2 ? 15 : hours === 4 ? 30 : 60;
  const ticks: number[] = [];
  for (let tick = Math.ceil(windowStart / tickStep) * tickStep; tick <= windowStart + windowSpan; tick += tickStep) {
    ticks.push(tick);
  }
  const overlapStartFrac = (overlapStart - windowStart) / windowSpan;
  const overlapSpanFrac = (overlapEnd - overlapStart) / windowSpan;

  const c14Selected = selection?.kind === "gate" && selection.id === "C14";
  const arrivalSelected = c14Selected || (selection?.kind === "flight" && selection.id === "sw2847");
  const departureOnC14 = !conflict.approved && (c14Selected || (selection?.kind === "flight" && selection.id === "sw412"));
  const c19Selected =
    (selection?.kind === "gate" && selection.id === "C19") ||
    (conflict.approved && selection?.kind === "flight" && selection.id === "sw412");

  const metrics = deskMetrics(state);
  const updateEvent = state.activity.find((event) => event.message === "Gate change approved" || event.message === "Gate conflict opened");
  const gateLabels: GateLabel[] = [
    {
      id: "C14",
      detail: conflict.approved ? "Relocation pending" : conflict.detected ? "Conflict" : "Occupied",
      tone: conflict.detected ? "amber" : "confirmed",
    },
    { id: "C15", detail: "Available", tone: "idle" },
    {
      id: "C19",
      detail: conflict.approved ? "Reserved" : conflict.detected ? "Conflict" : "Available",
      tone: conflict.approved ? "proposed" : conflict.detected ? "amber" : "idle",
    },
  ];

  function openFlight(id: FlightPanelId) {
    setSelection({ kind: "flight", id });
    onOpenFlight(id);
  }

  useEffect(() => {
    if (!locateRequest) return;
    setSelection({ kind: "flight", id: locateRequest.id });
    setCameraFocus("pair");
    setFrameToken((value) => value + 1);
    mapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [locateRequest]);
  const liveLabel = conflict.approved ? "Relocation pending" : conflict.detected ? "Gate conflict" : "Normal operations";

  return (
    <section className="page-screen watch-screen ops-desk" aria-labelledby="flight-watch-heading">
      <header className="fw-head">
        <div>
          <h2 id="flight-watch-heading">Flight Watch</h2>
          <p>Kansas City International · Concourse C</p>
        </div>
        <span className={`fw-live is-${conflict.approved ? "pending" : conflict.detected ? "watch" : "ok"}`}>{liveLabel}</span>
      </header>
      <div className="watch-kpis" data-testid="watch-kpis">
        <Kpi label="Active flights" value={String(metrics.flights).padStart(2, "0")} icon="flights" pressed={drawer === "flights"} onClick={() => setDrawer("flights")} />
        <Kpi label="Aircraft on stand" value={String(metrics.onStand).padStart(2, "0")} icon="stand" pressed={drawer === "stand"} onClick={() => setDrawer("stand")} />
        <Kpi label="Available gates" value={String(metrics.available).padStart(2, "0")} icon="open" pressed={drawer === "gates"} onClick={() => setDrawer("gates")} />
        <Kpi label="Pending actions" value={String(metrics.pending).padStart(2, "0")} icon="pending" pressed={drawer === "pending"} onClick={() => setDrawer("pending")} />
      </div>
      <div className="fw-board">
        <article className="fw-card">
          <header className="fw-card-head">
            <div>
              <h2>Airport overview</h2>
              <ul className="fw-legend">
                <li><i className="is-occupied" />Occupied</li>
                <li><i className="is-available" />Available</li>
                <li><i className="is-reserved" />Reserved</li>
                <li><i className="is-relocating" />Relocation pending</li>
                <li><i className="is-conflict" />Conflict</li>
              </ul>
            </div>
            <div className="fw-controls">
              <div className="mode-switch" role="group" aria-label="Map view">
                <button type="button" aria-pressed={mapMode === "2d"} onClick={() => setMapMode("2d")}>2D</button>
                <button type="button" aria-pressed={mapMode === "3d"} onClick={() => setMapMode("3d")}>3D</button>
              </div>
              <div className="ops-zoom" role="group" aria-label="Map zoom">
                <button type="button" onClick={() => setZoom((value) => Math.max(0.8, Number((value - 0.15).toFixed(2))))}>−</button>
                <button type="button" onClick={() => setZoom((value) => Math.min(1.6, Number((value + 0.15).toFixed(2))))}>+</button>
                <button
                  type="button"
                  onClick={() => {
                    setSelection({ kind: "flight", id: "sw412" });
                    setCameraFocus("pair");
                    setFrameToken((value) => value + 1);
                  }}
                >
                  Center
                </button>
              </div>
            </div>
          </header>
          <div className="fw-map" ref={mapRef}>
            {mapMode === "2d" ? (
              <ApronBoard
                state={state}
                selection={selection}
                zoom={zoom}
                onSelect={(next) => {
                  setSelection(next);
                  if (next?.kind === "flight") onOpenFlight(next.id);
                }}
                onReassign={(flightId, gateId) => {
                  if (flightId !== "sw412" || gateId !== "C19") {
                    setMoveHint("The arrival stays at C14. Drag SW 412 onto C19.");
                    return;
                  }
                  if (!conflict.detected) {
                    setMoveHint("Publish the 25-minute delay before moving SW 412.");
                    return;
                  }
                  setMoveHint(null);
                  onApproveGate();
                }}
              />
            ) : (
              <RampScene
                mode="gate-map"
                mapView="3d"
                labels={gateLabels}
                arrivalLabel={inbound?.flight ?? "SW 2847"}
                selection={selection}
                cameraFocus={cameraFocus}
                zoomLevel={zoom}
                frameToken={frameToken}
                visibleGateIds={["C14", "C15", "C19"]}
                aircraftCaption={conflict.approved ? "On stand C14 · assigned to C19" : "On stand C14"}
                onSelect={(next) => {
                  setSelection(next);
                  if (next?.kind === "flight") onOpenFlight(next.id);
                }}
              />
            )}
          </div>
          {moveHint ? <p className="fw-hint">{moveHint}</p> : null}
        </article>
        <article className="fw-card fw-updates" data-testid="incident-panel">
          <header className="fw-card-head">
            <h2>Operational updates</h2>
          </header>
          <div className="fw-update-meta">
            <span className={`watch-pill is-${conflict.approved ? "ok" : conflict.detected ? "watch" : "idle"}`} data-testid="ramp-scenario-tag">
              {conflict.approved ? "Approved" : conflict.detected ? "Needs decision" : "Clear"}
            </span>
            {updateEvent?.clock ? <time>{deskTime(updateEvent.clock)}</time> : null}
          </div>
          {conflict.detected ? (
            <div className="fw-update-body">
              <p className="fw-kicker">Gate reassignment</p>
              <p className="fw-flight">
                <button type="button" className="flight-link" onClick={() => openFlight("sw412")}>{departure?.flight ?? "SW 412"}</button>
                <span>{departure?.route ?? "MCI → DEN"}</span>
              </p>
              <p className="fw-move" aria-label="From C14 to C19">
                <b>C14</b>
                <span>→</span>
                <b>C19</b>
              </p>
              <ul className="fw-facts" data-testid="ops-chain">
                <li className={conflict.approved ? "is-done" : ""}>Reassignment {conflict.approved ? "approved" : "waiting"}</li>
                <li className={noticeSent ? "is-done" : ""}>Passengers notified</li>
                <li className={conflict.approved ? "is-pending" : ""}>Aircraft relocation {conflict.approved ? "pending" : "not started"}</li>
              </ul>
              <p className="fw-owner">Aircraft & Route Planning</p>
              {detailsOn ? (
                <div className="fw-detail" data-testid="ai-review">
                  <p>
                    {conflict.reason || "A 25-minute delay on SW 2847 overlaps SW 412 at C14. C19 can take the departure."}
                  </p>
                  <button type="button" className="flight-link" onClick={() => openFlight("sw2847")}>
                    {inbound?.flight ?? "SW 2847"} · inbound to C14
                  </button>
                  <button type="button" className="flight-link" onClick={() => openFlight("sw412")}>
                    {departure?.flight ?? "SW 412"} · on stand C14
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="fw-clear">No gate decisions are waiting.</p>
          )}
          <div className="fw-update-foot">
            {conflict.detected ? (
              <button type="button" className="fw-details" onClick={() => setDetailsOn((value) => !value)}>
                View incident details
              </button>
            ) : null}
            {conflict.detected && !conflict.approved ? (
              <button type="button" className="ops-confirm" data-testid="ops-confirm-gate" disabled={actionBusy} onClick={onApproveGate}>
                Confirm reassignment · SW 412 → C19
              </button>
            ) : null}
          </div>
        </article>
      </div>
      <article className="fw-card" data-testid="gate-occupancy">
        <header className="fw-card-head">
          <div>
            <h2>Gate occupancy</h2>
            <p>Scheduled gate utilization</p>
          </div>
          <div className="ops-zoom" role="group" aria-label="Time window">
            {HOURS.map((value) => (
              <button key={value} type="button" aria-pressed={hours === value} onClick={() => setHours(value)}>
                {value}h
              </button>
            ))}
          </div>
        </header>
      <div className="gate-timeline" data-testid="gate-timeline" aria-label="Gate occupancy timeline">
        <div className="gate-timeline-scale">
          <span className="gate-timeline-gutter" />
          <div className="gate-timeline-axis-wrap">
            <span />
            <div className="gate-timeline-axis">
              {ticks.map((tick) => (
                <span key={tick} style={{ left: leftOf(tick, windowStart, windowSpan) }}>
                  {clock(tick)}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className={["c14-stack", conflict.detected && !conflict.approved ? "is-conflict" : ""].filter(Boolean).join(" ")}>
          <button
            type="button"
            className={["gate-lane-label", c14Selected ? "is-selected" : ""].filter(Boolean).join(" ")}
            onClick={() => setSelection({ kind: "gate", id: "C14" })}
          >
            C14
          </button>
          <button
            type="button"
            className={["flight-row", arrivalSelected ? "is-selected" : ""].filter(Boolean).join(" ")}
            data-testid="timeline-row-sw2847"
            aria-pressed={arrivalSelected}
            onClick={() => openFlight("sw2847")}
          >
            <span className="flight-row-name flight-link">SW 2847</span>
            <span className="gate-lane-track gate-lane-track--slim">
              {inbound ? (
                <Occupancy flight={inbound.flight} kind="ARR" start={arrivalStart} end={arrivalEnd} marker={arrivalStart} windowStart={windowStart} windowSpan={windowSpan} />
              ) : null}
              {inbound?.delayApplied ? (
                <span className="gate-origin-mark" style={{ left: leftOf(minutes(inbound.originalEta), windowStart, windowSpan) }} title="Original arrival">
                  {inbound.originalEta}
                </span>
              ) : null}
            </span>
          </button>
          <button
            type="button"
            className={["flight-row", departureOnC14 ? "is-selected" : ""].filter(Boolean).join(" ")}
            data-testid="timeline-row-sw412"
            aria-pressed={departureOnC14}
            onClick={() => openFlight("sw412")}
          >
            <span className="flight-row-name flight-link">SW 412</span>
            <span className="gate-lane-track gate-lane-track--slim">
              {departure && !conflict.approved ? (
                <Occupancy
                  flight={departure.flight}
                  kind="DEP"
                  start={departureStart}
                  end={departureEnd}
                  marker={departureMoment}
                  windowStart={windowStart}
                  windowSpan={windowSpan}
                />
              ) : (
                <span className="flight-row-released">Assigned to C19</span>
              )}
            </span>
          </button>
          {showOverlap ? (
            <span
              className="gate-overlap-span"
              data-testid="gate-overlap"
              style={{ ["--start" as string]: overlapStartFrac, ["--span" as string]: overlapSpanFrac }}
            />
          ) : null}
        </div>

        <div className="gate-lane">
          <button
            type="button"
            className={["gate-lane-label", selection?.kind === "gate" && selection.id === "C19" ? "is-selected" : ""].filter(Boolean).join(" ")}
            onClick={() => setSelection({ kind: "gate", id: "C19" })}
          >
            C19
          </button>
          <button
            type="button"
            className={["flight-row", c19Selected ? "is-selected" : ""].filter(Boolean).join(" ")}
            data-testid="timeline-row-c19"
            aria-pressed={c19Selected}
            onClick={() => setSelection({ kind: "gate", id: "C19" })}
          >
            <span className="flight-row-name">{conflict.detected ? departure?.flight : "Open"}</span>
            <span className="gate-lane-track gate-lane-track--slim">
              {departure && conflict.detected && !conflict.approved ? (
                <Occupancy
                  flight={departure.flight}
                  kind="DEP"
                  start={departureStart}
                  end={departureEnd}
                  marker={departureMoment}
                  proposed
                  windowStart={windowStart}
                  windowSpan={windowSpan}
                />
              ) : null}
              {departure && conflict.approved ? (
                <Occupancy
                  flight={departure.flight}
                  kind="DEP"
                  start={departureStart}
                  end={departureEnd}
                  marker={departureMoment}
                  windowStart={windowStart}
                  windowSpan={windowSpan}
                />
              ) : null}
            </span>
          </button>
        </div>
      </div>
      </article>
        <FlightOperations
          state={state}
          selectedId={selection?.kind === "flight" ? selection.id : null}
          busy={actionBusy}
          onSelect={(id) => setSelection({ kind: "flight", id })}
          onOpen={openFlight}
          onViewAircraft={(id) => {
            setSelection({ kind: "flight", id });
            setCameraFocus("pair");
            setFrameToken((value) => value + 1);
            mapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }}
          onPublishDelay={onPublishDelay}
          onApproveGate={onApproveGate}
        />

      {drawer ? (
        <WatchKpiDrawer
          kind={drawer}
          state={state}
          role={role}
          busy={actionBusy}
          onClose={() => setDrawer(null)}
          onViewFlight={openFlight}
          onLocate={(id) => {
            setSelection({ kind: "flight", id });
            setCameraFocus("pair");
            setFrameToken((value) => value + 1);
            mapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }}
          onPublishDelay={onPublishDelay}
          onApproveGate={onApproveGate}
          onRejectGate={onRejectGate}
          onCompleteTask={onCompleteTask}
          onOfferFlight={onOfferFlight}
        />
      ) : null}

    </section>
  );
}

function Kpi({
  label,
  value,
  icon,
  pressed,
  onClick,
}: {
  label: string;
  value: string;
  icon: "flights" | "stand" | "open" | "pending";
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={pressed ? "watch-kpi is-open" : "watch-kpi"} aria-pressed={pressed} onClick={onClick}>
      <span className={`watch-kpi-icon is-${icon}`} aria-hidden="true">
        {icon === "flights" ? "✈" : icon === "stand" ? "●" : icon === "open" ? "○" : "▲"}
      </span>
      <strong>{value}</strong>
      <span className="watch-kpi-label">{label}</span>
      <span className="watch-kpi-go">View details</span>
      <span className="watch-kpi-arrow" aria-hidden="true">↗</span>
    </button>
  );
}

function Occupancy({
  flight,
  kind,
  start,
  end,
  marker,
  proposed = false,
  windowStart,
  windowSpan,
}: {
  flight: string;
  kind: "ARR" | "DEP";
  start: number;
  end: number;
  marker: number;
  proposed?: boolean;
  windowStart: number;
  windowSpan: number;
}) {
  return (
    <span
      className={["gate-block", kind === "ARR" ? "is-arrival" : "is-departure", proposed ? "is-proposed" : ""]
        .filter(Boolean)
        .join(" ")}
      style={{ left: leftOf(start, windowStart, windowSpan), width: widthOf(start, end, windowSpan) }}
      data-testid={proposed ? "proposed-block" : `block-${flight.replace(/\s/g, "")}`}
    >
      <span className="gate-block-label">
        {flight} · {kind}
      </span>
      <span className="gate-block-marker" style={{ left: `${((marker - start) / (end - start)) * 100}%` }} />
    </span>
  );
}
