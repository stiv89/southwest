import { useMemo, useRef, useState } from "react";
import type { ConcourseGateId } from "../../lib/concourse-layout";
import { buildGroundTasks } from "../../lib/simulation/task-center";
import type { SimulationState } from "../../lib/simulation/types";
import { GateApron, type ApronGateView } from "./GateApron";
import { RampScene, type GateLabel, type RampSelection } from "./RampScene";

const BOARD = ["C14", "C15", "C19"] as const;
const STAND_X = { C14: 168, C15: 450, C19: 732 };

function cityOf(route: string | undefined) {
  return route?.split("→")[1]?.trim() || route || "";
}

function notified(state: SimulationState) {
  return state.passengers.some((passenger) => passenger.alerts.some((alert) => alert.startsWith("Gate changed")));
}

export function GateMap({
  state,
  onOpenFlight,
  onOpenTask,
}: {
  state: SimulationState;
  onOpenFlight: (id: "sw412" | "sw2847") => void;
  onOpenTask: (taskId: string) => void;
}) {
  const { gateConflict, flights } = state;
  const departure = flights.find((flight) => flight.id === "sw412");
  const tasks = useMemo(() => buildGroundTasks(state), [state]);
  const [mapView, setMapView] = useState<"2d" | "3d">("2d");
  const [selection, setSelection] = useState<RampSelection>({ kind: "gate", id: "C14" });
  const [zoom, setZoom] = useState(1);
  const [frameToken, setFrameToken] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);

  const signageDone = state.stationTasks.some((task) => task.id === "signage" && task.status === "done");
  const signageStarted = Boolean(state.taskDesk?.signage?.started) && !signageDone;
  const passengersTold = notified(state);
  const planned = gateConflict.detected && !gateConflict.rejected;
  const moved = false;
  const physical = "C14";
  const assigned = gateConflict.approved ? gateConflict.toGate : departure?.gate || "C14";

  const views: ApronGateView[] = BOARD.map((id) => {
    let status: ApronGateView["status"] = "Available";
    if (id === "C14") status = "Occupied";
    if (id === "C19" && gateConflict.approved) status = "Reserved";
    if (id === "C19" && gateConflict.detected && !gateConflict.approved && !gateConflict.rejected) status = "Conflict";
    return {
      id,
      status,
      flight: id === "C15" ? "" : departure?.flight ?? "SW 412",
      selected: selection.kind === "gate" ? selection.id === id : id === physical && selection.kind === "flight",
    };
  });

  const counts = {
    occupied: views.filter((gate) => gate.status === "Occupied").length,
    available: views.filter((gate) => gate.status === "Available").length,
    reserved: views.filter((gate) => gate.status === "Reserved").length,
    conflict: views.filter((gate) => gate.status === "Conflict").length,
  };

  const selectedId: ConcourseGateId = selection.kind === "gate" ? selection.id : physical;
  const selected = views.find((gate) => gate.id === selectedId) ?? views[0];
  const relatedId =
    selected.id === "C15"
      ? ""
      : !gateConflict.detected
        ? ""
        : !gateConflict.approved
          ? "approve-c19"
          : selected.id === "C19" && !signageDone
            ? "signage"
            : "relocate-sw412";
  const related = tasks.find((task) => task.id === relatedId);
  const steps = gateConflict.detected
    ? [
        { label: "Approved", done: gateConflict.approved, current: false },
        { label: "Passengers notified", done: passengersTold, current: false },
        { label: "Signage update", done: signageDone, current: signageStarted },
        { label: "Aircraft relocated", done: moved, current: false },
      ]
    : [];

  const labels: GateLabel[] = BOARD.map((id) => {
    const view = views.find((gate) => gate.id === id)!;
    const tone: GateLabel["tone"] = view.status === "Conflict" ? "amber" : view.status === "Reserved" ? "confirmed" : "idle";
    return { id, detail: view.flight ? `${view.status} · ${view.flight}` : view.status, tone };
  });

  function choose(next: RampSelection) {
    setSelection(next);
  }

  function fit() {
    setZoom(1);
    setFrameToken((value) => value + 1);
  }

  function fullscreen() {
    const node = stageRef.current;
    if (!node) return;
    if (document.fullscreenElement === node) void document.exitFullscreen();
    else void node.requestFullscreen();
  }

  const sentence =
    selected.id === "C15"
      ? "No aircraft and no incident on this stand."
      : gateConflict.approved
        ? "Gate reassignment approved. Aircraft movement pending."
        : gateConflict.detected
          ? "The overlap is open. The aircraft is still on C14."
          : `${departure?.flight ?? "SW 412"} is on stand C14.`;

  return (
    <section className="page-screen gm-screen" aria-labelledby="gate-map-heading">
      <header className="gm-head">
        <div>
          <h2 id="gate-map-heading">Gate Map</h2>
          <p>MCI · Concourse C</p>
        </div>
        <div className="gm-counts">
          <span><b>{counts.occupied}</b> Occupied</span>
          <span><b>{counts.available}</b> Available</span>
          <span><b>{counts.reserved}</b> Reserved</span>
          {counts.conflict ? <span><b>{counts.conflict}</b> Conflict</span> : null}
        </div>
      </header>
      <div className="gm-stage" ref={stageRef} data-testid="gate-map">
        <div className="gm-map">
          <div className="gm-toolbar" role="toolbar" aria-label="Map tools">
            <button type="button" onClick={() => setZoom((value) => Math.min(1.6, Number((value + 0.2).toFixed(2))))} aria-label="Zoom in">+</button>
            <button type="button" onClick={() => setZoom((value) => Math.max(0.8, Number((value - 0.2).toFixed(2))))} aria-label="Zoom out">−</button>
            <button type="button" onClick={fit}>Fit</button>
            <button type="button" onClick={fullscreen}>Full screen</button>
            <div className="gate-map-view-toggle" role="group" aria-label="Map view">
              <button type="button" className={mapView === "2d" ? "is-active" : undefined} aria-pressed={mapView === "2d"} data-testid="gate-map-top" onClick={() => setMapView("2d")}>2D</button>
              <button type="button" className={mapView === "3d" ? "is-active" : undefined} aria-pressed={mapView === "3d"} data-testid="gate-map-3d" onClick={() => { setMapView("3d"); setFrameToken((value) => value + 1); }}>3D</button>
            </div>
          </div>
          {mapView === "2d" ? (
            <GateApron
              gates={views}
              aircraftX={STAND_X[physical]}
              aircraftSelected={selection.kind === "flight"}
              path={planned && !moved}
              zoom={zoom}
              onSelect={choose}
            />
          ) : (
            <RampScene
              mode="gate-map"
              mapView="3d"
              cameraFocus="pair"
              zoomLevel={zoom}
              frameToken={frameToken}
              labels={labels}
              arrivalLabel="ARR inbound"
              aircraftCaption="Assigned C19 · on stand C14"
              showFlightTags={false}
              visibleGateIds={[...BOARD]}
              relocationPath={planned && !moved}
              selection={selection}
              onSelect={(next) => {
                if (next) choose(next);
              }}
            />
          )}
        </div>
        <aside className="gm-inspector" data-testid="gate-map-panel">
          <p className="gm-kicker">{selection.kind === "flight" ? "Aircraft" : "Gate"}</p>
          <h3>{selection.kind === "flight" ? departure?.flight ?? "SW 412" : `Gate ${selected.id}`}</h3>
          {selected.flight ? (
            <button type="button" className="gm-flight" onClick={() => onOpenFlight("sw412")}>
              {selected.flight} · {cityOf(departure?.route)}
            </button>
          ) : (
            <p className="gm-quiet">No flight</p>
          )}
          <p className={`gm-status is-${selected.status.toLowerCase()}`}>{selected.status}</p>
          <div className="gm-facts">
            <div>
              <span>Aircraft location</span>
              <strong>{selected.id === "C15" ? "None" : physical}</strong>
            </div>
            <div>
              <span>Assigned gate</span>
              <strong>{selected.id === "C15" ? "None" : assigned}</strong>
            </div>
          </div>
          <p className="gm-sentence">{sentence}</p>
          {related ? (
            <button type="button" className="gm-task" onClick={() => onOpenTask(related.id)}>
              <span>Related task</span>
              <strong>{related.title}</strong>
            </button>
          ) : null}
          {steps.length && selected.id !== "C15" ? (
            <div className="gm-progress">
              <p>Reassignment progress</p>
              <ol>
                {steps.map((step) => (
                  <li key={step.label} className={step.done ? "is-done" : step.current ? "is-current" : ""}>
                    {step.label}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </aside>
      </div>
      <p className="gm-note">Classroom simulation. Not for live airline operations.</p>
    </section>
  );
}
