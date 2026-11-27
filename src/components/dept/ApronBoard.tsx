import type { ReactNode } from "react";
import type { ConcourseGateId } from "../../lib/concourse-layout";
import type { SimulationState } from "../../lib/simulation/types";
import type { RampSelection } from "./RampScene";

const BOARD_GATES = ["C14", "C15", "C19"] as const;

type FlightId = "sw412" | "sw2847";

type StandFlight = { id: FlightId; label: string };

type GateTone = "occupied" | "available" | "reserved" | "relocating" | "conflict";

function flightsForGate(id: ConcourseGateId, state: SimulationState): {
  parked: StandFlight | null;
  inbound: StandFlight | null;
  status: string;
  tone: GateTone;
  flightId?: FlightId;
} {
  const departure = state.flights.find((flight) => flight.id === "sw412");
  const inbound = state.flights.find((flight) => flight.id === "sw2847");
  const conflict = state.gateConflict;
  const slot = state.gates.find((gate) => gate.label === id);

  if (id === "C14") {
    return {
      parked: { id: "sw412", label: departure?.flight ?? "SW 412" },
      inbound: { id: "sw2847", label: inbound?.flight ?? "SW 2847" },
      status: conflict.approved ? "Relocation pending" : conflict.detected ? "Conflict" : "Occupied",
      tone: conflict.approved ? "relocating" : conflict.detected ? "conflict" : "occupied",
      flightId: "sw412",
    };
  }

  if (id === "C19" && conflict.approved) {
    return {
      parked: null,
      inbound: null,
      status: `Reserved · ${departure?.flight ?? "SW 412"}`,
      tone: "reserved",
      flightId: "sw412",
    };
  }

  if (id === "C19" && conflict.detected) {
    return {
      parked: null,
      inbound: null,
      status: `Conflict · ${departure?.flight ?? "SW 412"}`,
      tone: "conflict",
      flightId: "sw412",
    };
  }

  if (slot?.status === "occupied" && slot.flight) {
    return { parked: null, inbound: null, status: `Reserved · ${slot.flight}`, tone: "reserved" };
  }

  return { parked: null, inbound: null, status: "Available", tone: "available" };
}

export function ApronBoard({
  state,
  selection,
  onSelect,
  onReassign,
  badge = null,
  zoom = 1,
}: {
  state: SimulationState;
  selection: RampSelection | null;
  onSelect: (selection: RampSelection | null) => void;
  onReassign?: (flightId: FlightId, gateId: ConcourseGateId) => void;
  badge?: ReactNode;
  zoom?: number;
}) {
  const moving = state.gateConflict.detected;
  return (
    <div className="ramp-stage apron-board" data-testid="ramp-scene" style={{ ["--fw-zoom" as string]: zoom ?? 1 }}>
      {badge}
      <div className="apron-gates">
        {BOARD_GATES.map((id) => {
          const stand = flightsForGate(id, state);
          const selected =
            (selection?.kind === "gate" && selection.id === id) ||
            (selection?.kind === "flight" &&
              (stand.parked?.id === selection.id || stand.inbound?.id === selection.id));
          const canDrop = id === "C19" && !state.gateConflict.approved;
          return (
            <div
              key={id}
              className={["apron-col", selected ? "is-selected" : "", canDrop ? "is-drop" : ""].filter(Boolean).join(" ")}
              onDragOver={
                canDrop
                  ? (event) => {
                      event.preventDefault();
                    }
                  : undefined
              }
              onDrop={
                canDrop
                  ? (event) => {
                      event.preventDefault();
                      const flightId = event.dataTransfer.getData("text/flight-id");
                      if (flightId === "sw412" || flightId === "sw2847") onReassign?.(flightId, id);
                    }
                  : undefined
              }
            >
              <button type="button" className="apron-gate-head" onClick={() => onSelect({ kind: "gate", id })}>
                {id}
              </button>
              <span className="apron-bridge" aria-hidden="true" />
              <div className="apron-stand">
                {stand.parked ? <PlaneButton flight={stand.parked} onSelect={onSelect} /> : null}
                {stand.inbound ? (
                  <button
                    type="button"
                    className="apron-flight"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/flight-id", stand.inbound!.id);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={() => onSelect({ kind: "flight", id: stand.inbound!.id })}
                  >
                    <span className="flight-link">{stand.inbound.label}</span>
                  </button>
                ) : null}
                {stand.flightId ? (
                  <button type="button" className={`apron-status is-${stand.tone}`} onClick={() => onSelect({ kind: "flight", id: stand.flightId! })}>
                    {stand.status}
                  </button>
                ) : (
                  <span className={`apron-status is-${stand.tone}`}>{stand.status}</span>
                )}
                {canDrop && state.gateConflict.detected ? <span className="apron-drop-hint">Drop SW 412 here</span> : null}
              </div>
            </div>
          );
        })}
      </div>
      {moving ? (
        <div className="apron-route" aria-hidden="true">
          <span>C14</span>
          <i />
          <span>C19</span>
        </div>
      ) : null}
      <div className="apron-taxiway" aria-hidden="true" />
    </div>
  );
}

function PlaneButton({ flight, onSelect }: { flight: StandFlight; onSelect: (selection: RampSelection) => void }) {
  return (
    <button
      type="button"
      className="apron-plane"
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData("text/flight-id", flight.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onClick={() => onSelect({ kind: "flight", id: flight.id })}
    >
      <PlaneIcon />
      <span className="apron-flight">
        <span className="flight-link">{flight.label}</span>
      </span>
    </button>
  );
}

function PlaneIcon() {
  return (
    <svg className="apron-plane-icon" viewBox="0 0 88 96" aria-hidden="true">
      <path
        d="M44 4l7 24 29 12v8L52 44l-2 34 10 8v6L44 86 28 92v-6l10-8-2-34L8 48v-8l29-12 7-24z"
        fill="#2f6adf"
      />
      <path d="M40 10l4-7 4 7" fill="#e23b3b" />
      <circle cx="24" cy="40" r="4.5" fill="#e23b3b" />
      <circle cx="64" cy="40" r="4.5" fill="#e23b3b" />
      <path d="M44 16v58" stroke="rgba(255,255,255,0.55)" strokeWidth="3" />
    </svg>
  );
}
