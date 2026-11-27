import { useEffect, useRef, useState } from "react";
import type { SimulationState, WatchFlight } from "../../lib/simulation/types";
import type { DemoRole } from "../../lib/shared-case";

export type KpiDrawerKind = "flights" | "stand" | "gates" | "pending";
type FlightId = "sw412" | "sw2847";

export function availableGates(state: SimulationState) {
  const conflict = state.gateConflict;
  return state.gates.filter((gate) => {
    if (gate.label === "C14") return false;
    if (gate.label === "C19" && (conflict.detected || conflict.approved)) return false;
    return gate.status === "available";
  });
}

export type PendingItem = {
  id: string;
  title: string;
  why: string;
  owner: string;
  kind: "delay" | "approve" | "relocate" | "task";
  taskId?: string;
  ready: boolean;
};

export function pendingItems(state: SimulationState): PendingItem[] {
  const conflict = state.gateConflict;
  const inbound = state.flights.find((flight) => flight.id === "sw2847");
  const items: PendingItem[] = [];
  if (inbound && !inbound.delayApplied) {
    items.push({
      id: "delay",
      title: "Publish the SW 2847 delay",
      why: "The inbound is still filed on time. A 25-minute slip is what opens the C14 overlap.",
      owner: "Dispatch",
      kind: "delay",
      ready: true,
    });
  }
  if (conflict.detected && !conflict.approved && !conflict.rejected) {
    items.push({
      id: "approve",
      title: "Approve SW 412 → C19",
      why: conflict.reason || "The delayed arrival overlaps boarding at C14. C19 can take the departure.",
      owner: "Aircraft & Route Planning",
      kind: "approve",
      ready: true,
    });
  }
  if (conflict.approved) {
    items.push({
      id: "relocate",
      title: "Aircraft relocation · SW 412",
      why: "The gate is assigned to C19. The aircraft is still physically on stand C14. This session records the assignment, not the tow.",
      owner: "Station Ops",
      kind: "relocate",
      ready: false,
    });
  }
  for (const task of state.stationTasks) {
    if (task.status === "done") continue;
    const signage = task.id === "signage";
    const ready = signage ? conflict.approved : conflict.detected;
    items.push({
      id: task.id,
      taskId: task.id,
      title: signage ? "Update gate signage" : "Brief the ramp crew",
      why: ready
        ? signage
          ? "The new gate can go on the displays."
          : "The ramp can be briefed on the overlap."
        : signage
          ? "Signage waits until the gate change is approved."
          : "The ramp brief waits until a gate conflict is open.",
      owner: "Station Ops",
      kind: "task",
      ready,
    });
  }
  return items;
}

function roleBlock(role: DemoRole, action: "delay" | "gate" | "station" | "offer"): string | null {
  if (action === "delay" && role !== "dispatch") return "Dispatch publishes the inbound delay.";
  if (action === "gate" && role !== "station-ops") return "Station Ops approves or rejects the gate.";
  if (action === "station" && role !== "station-ops") return "Station Ops confirms signage and the ramp.";
  if (action === "offer" && role !== "customer-service") return "Customer Service sends the rebooking offer.";
  return null;
}

function impactLine(flight: WatchFlight, state: SimulationState) {
  const people = state.passengers.filter((passenger) => passenger.flight === flight.flight);
  if (people.length === 0) return `${flight.flight}: no passengers are loaded.`;
  const missed = people.filter((passenger) => passenger.connection?.missed).map((passenger) => passenger.name);
  return `${flight.flight}: ${people.length} passenger${people.length === 1 ? "" : "s"}${missed.length ? `. Missed connection: ${missed.join(", ")}` : ""}.`;
}

function gateStory(label: string, state: SimulationState) {
  const conflict = state.gateConflict;
  const slot = state.gates.find((gate) => gate.label === label);
  if (label === "C14") return "Occupied. SW 412 is physically on this stand.";
  if (label === "C19" && conflict.approved) return "Reserved for SW 412. The aircraft has not moved.";
  if (label === "C19" && conflict.detected) return "Held for the SW 412 proposal.";
  if (slot?.status === "occupied" && slot.flight) return `Assigned to ${slot.flight}. No time is loaded.`;
  return "Available. No flight is scheduled here.";
}

function feasibility(gate: string, flightId: FlightId, state: SimulationState) {
  const conflict = state.gateConflict;
  if (flightId === "sw2847") return "SW 2847 stays at C14. This session does not reassign the arrival.";
  if (conflict.approved) return "SW 412 is already assigned to C19.";
  if (!conflict.detected) return "Publish the SW 2847 delay before a gate change is available.";
  if (gate !== "C19") return "SW 412 can move only to C19.";
  return "C19 can take SW 412. Station Ops still has to approve it.";
}
function shortStatus(flight: WatchFlight) {
  if (flight.delayApplied || flight.status.toLowerCase().includes("delay")) return "Delayed +25 min";
  if (flight.status.toLowerCase().includes("board")) return "Boarding";
  return flight.status;
}

const TITLES: Record<KpiDrawerKind, string> = {
  flights: "Active flights",
  stand: "Aircraft on stand",
  gates: "Available gates",
  pending: "Pending actions",
};

export function WatchKpiDrawer({
  kind,
  state,
  role,
  busy,
  onClose,
  onViewFlight,
  onLocate,
  onPublishDelay,
  onApproveGate,
  onRejectGate,
  onCompleteTask,
  onOfferFlight,
}: {
  kind: KpiDrawerKind;
  state: SimulationState;
  role: DemoRole;
  busy: boolean;
  onClose: () => void;
  onViewFlight: (id: FlightId) => void;
  onLocate: (id: FlightId) => void;
  onPublishDelay: () => void;
  onApproveGate: () => void;
  onRejectGate: () => void;
  onCompleteTask: (taskId: string) => void;
  onOfferFlight: (passengerId: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [flightFilter, setFlightFilter] = useState<"all" | "delayed" | "boarding">("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [openFlight, setOpenFlight] = useState<FlightId | null>(null);
  const [impactFor, setImpactFor] = useState<FlightId | null>(null);
  const [picked, setPicked] = useState<FlightId[]>([]);
  const [bulk, setBulk] = useState<string | null>(null);
  const [readinessOn, setReadinessOn] = useState(false);
  const [gateFlight, setGateFlight] = useState<FlightId>("sw412");
  const [checks, setChecks] = useState<Record<string, string>>({});
  const [compare, setCompare] = useState<string[]>([]);
  const [reviewFor, setReviewFor] = useState<string | null>(null);
  const conflict = state.gateConflict;

  useEffect(() => {
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, kind]);

  const flights = state.flights.filter((flight) => {
    if (flightFilter === "delayed" && !flight.delayApplied) return false;
    if (flightFilter === "boarding" && !flight.status.toLowerCase().includes("board")) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${flight.flight} ${flight.route} ${flight.gate}`.toLowerCase().includes(needle);
  });
  const delayed = state.flights.filter((flight) => flight.delayApplied).length;
  const openGates = availableGates(state);
  const held = state.gates.filter((gate) => !openGates.some((item) => item.id === gate.id));
  const pending = pendingItems(state);
  const onStand = state.flights.find((flight) => flight.id === "sw412");

  return (
    <div className="fw-drawer-back" onClick={onClose}>
      <aside
        className="fw-drawer"
        role="dialog"
        aria-labelledby="kpi-drawer-title"
        data-testid="kpi-drawer"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="fw-drawer-head">
          <div>
            <h2 id="kpi-drawer-title">{TITLES[kind]}</h2>
            <p>MCI · Concourse C</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose}>
            Close
          </button>
        </header>
        {notice ? <p className="fw-drawer-notice">{notice}</p> : null}
        <div className="fw-drawer-body">
          {kind === "flights" ? (
            <>
              <label className="fm-search">
                <span className="sr-only">Search active flights</span>
                <input value={query} placeholder="Search flights" onChange={(event) => setQuery(event.target.value)} />
              </label>
              <div className="ops-filters" role="tablist" aria-label="Active flight filter">
                {(
                  [
                    ["all", "All"],
                    ["delayed", "Delayed"],
                    ["boarding", "Boarding"],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={flightFilter === id} className={flightFilter === id ? "is-selected" : ""} onClick={() => setFlightFilter(id)}>
                    {label}
                  </button>
                ))}
              </div>
              {flights.length === 0 ? <p className="fm-empty">No flights match this view.</p> : null}
              <ul className="fw-drawer-list">
                {flights.map((flight) => {
                  const flightId = flight.id as FlightId;
                  const open = openFlight === flightId;
                  const people = state.passengers.filter((passenger) => passenger.flight === flight.flight);
                  const delayBlock = roleBlock(role, "delay");
                  const gateBlock = roleBlock(role, "gate");
                  const canDelay = flightId === "sw2847" && !flight.delayApplied && !delayBlock && !busy;
                  const canMove = flightId === "sw412" && conflict.detected && !conflict.approved && !conflict.rejected && !gateBlock && !busy;
                  return (
                    <li key={flight.id}>
                      <label className="fw-check">
                        <input
                          type="checkbox"
                          checked={picked.includes(flightId)}
                          onChange={() => setPicked((current) => (current.includes(flightId) ? current.filter((item) => item !== flightId) : [...current, flightId]))}
                        />
                        <strong>{flight.flight}</strong>
                      </label>
                      <span className={flight.delayApplied ? "is-late" : undefined}>{shortStatus(flight)}</span>
                      <span>
                        {flight.route} · Gate {flight.gate}
                      </span>
                      <button type="button" onClick={() => setOpenFlight(open ? null : flightId)}>
                        {open ? "Hide workspace" : flight.type === "departure" ? "Manage departure" : "Open flight"}
                      </button>
                      {open ? (
                        <div className="fw-work">
                          <div className="fw-times">
                            <div>
                              <span>{flight.type === "arrival" ? "Scheduled arrival" : "Scheduled departure"}</span>
                              <strong>{flight.originalEta}</strong>
                            </div>
                            <div>
                              <span>{flight.type === "arrival" ? "Estimated arrival" : "Estimated departure"}</span>
                              <strong className={flight.originalEta !== flight.currentEta ? "is-late" : undefined}>{flight.currentEta}</strong>
                            </div>
                          </div>
                          {flightId === "sw2847" ? (
                            <Action
                              label={flight.delayApplied ? "ETA updated" : busy ? "Publishing…" : "Update ETA"}
                              disabled={!canDelay}
                              reason={flight.delayApplied ? "The 25-minute delay is already published." : delayBlock}
                              onClick={() => {
                                onPublishDelay();
                                setNotice("Publishing the 25-minute delay on SW 2847.");
                              }}
                            />
                          ) : null}
                          {flightId === "sw412" && conflict.detected && !conflict.approved ? (
                            <div className="fw-work-row">
                              <Action
                                label="Approve C19"
                                disabled={!canMove}
                                reason={conflict.rejected ? "The C19 proposal was declined." : gateBlock}
                                onClick={() => {
                                  onApproveGate();
                                  setNotice("Gate change submitted for SW 412 → C19.");
                                }}
                              />
                              <Action
                                label="Reject C19"
                                disabled={!canMove}
                                reason={gateBlock}
                                onClick={() => {
                                  onRejectGate();
                                  setNotice("C19 proposal rejected. SW 412 stays at C14.");
                                }}
                              />
                            </div>
                          ) : null}
                          {flightId === "sw412" && conflict.approved ? <span>Assigned gate C19. Aircraft still on stand C14.</span> : null}
                          {flightId === "sw2847" ? <span>The arrival stays at C14.</span> : null}
                          <button type="button" onClick={() => setImpactFor(impactFor === flightId ? null : flightId)}>
                            {flight.type === "departure" ? "Passenger impact" : "Analyze impact"}
                          </button>
                          {impactFor === flightId ? (
                            people.length === 0 ? (
                              <p className="fm-empty">No passengers are loaded for this flight.</p>
                            ) : (
                              people.map((passenger) => (
                                <p key={passenger.id} className="fw-impact">
                                  {passenger.name} · seat {passenger.seat}
                                  {passenger.connection
                                    ? ` · ${passenger.connection.flight} ${passenger.connection.departs}${passenger.connection.missed ? " · missed" : ""}`
                                    : " · no connection"}
                                  {passenger.persona === "misconnect" && !passenger.offer ? (
                                    <Action
                                      label="Offer new flight"
                                      disabled={Boolean(roleBlock(role, "offer")) || busy}
                                      reason={roleBlock(role, "offer")}
                                      onClick={() => {
                                        onOfferFlight(passenger.id);
                                        setNotice(`Rebooking offer sent to ${passenger.name}.`);
                                      }}
                                    />
                                  ) : null}
                                </p>
                              ))
                            )
                          ) : null}
                          <button type="button" onClick={() => onViewFlight(flightId)}>
                            View flight
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {picked.length > 0 ? (
                <div className="fw-work">
                  <button
                    type="button"
                    onClick={() =>
                      setBulk(
                        picked
                          .map((id) => state.flights.find((flight) => flight.id === id))
                          .filter((flight): flight is WatchFlight => Boolean(flight))
                          .map((flight) => impactLine(flight, state))
                          .join(" "),
                      )
                    }
                  >
                    Analyze {picked.length} selected
                  </button>
                  {bulk ? <p className="fw-impact">{bulk}</p> : null}
                </div>
              ) : null}
              <p className="fw-drawer-foot">
                {state.flights.length} active flight{state.flights.length === 1 ? "" : "s"} · {delayed} delayed
              </p>
            </>
          ) : null}

          {kind === "stand" ? (
            onStand ? (
              <ul className="fw-drawer-list">
                <li>
                  <strong>{onStand.flight}</strong>
                  <span>Currently at stand C14</span>
                  <span>{conflict.approved ? "Relocation pending" : conflict.detected ? "Holding for a gate decision" : "No relocation is pending"}</span>
                  <p className="fw-move" aria-label="From C14 to C19">
                    <b>C14</b>
                    <span>→</span>
                    <b>{conflict.detected || conflict.approved ? "C19" : onStand.gate}</b>
                  </p>
                  <button type="button" onClick={() => setReadinessOn((value) => !value)}>
                    Check relocation readiness
                  </button>
                  {readinessOn ? (
                    <ul className="fw-ready">
                      <li className={conflict.approved ? "is-done" : ""}>Destination gate {conflict.approved ? "reserved" : "not reserved yet"}</li>
                      <li className={state.passengers.some((passenger) => passenger.alerts.some((alert) => alert.startsWith("Gate changed"))) ? "is-done" : ""}>
                        Passenger notices {state.passengers.some((passenger) => passenger.alerts.some((alert) => alert.startsWith("Gate changed"))) ? "sent" : "not sent"}
                      </li>
                      <li className={state.stationTasks.find((task) => task.id === "ramp")?.status === "done" ? "is-done" : ""}>
                        Ground team {state.stationTasks.find((task) => task.id === "ramp")?.status === "done" ? "briefed" : "confirmation required"}
                      </li>
                      <li>No equipment finding is recorded for this aircraft.</li>
                    </ul>
                  ) : null}
                  <Action
                    label="Request ground support"
                    disabled={Boolean(roleBlock(role, "station")) || busy || state.stationTasks.find((task) => task.id === "ramp")?.status === "done" || !conflict.detected}
                    reason={
                      roleBlock(role, "station") ??
                      (state.stationTasks.find((task) => task.id === "ramp")?.status === "done"
                        ? "The ramp crew is already briefed."
                        : !conflict.detected
                          ? "Ground support waits until a gate conflict is open."
                          : null)
                    }
                    onClick={() => {
                      onCompleteTask("ramp");
                      setNotice("Ramp crew marked as briefed.");
                    }}
                  />
                  <button type="button" onClick={() => onLocate("sw412")}>
                    Locate aircraft
                  </button>
                </li>
              </ul>
            ) : (
              <p className="fm-empty">No aircraft is on stand in this session.</p>
            )
          ) : null}

          {kind === "gates" ? (
            <>
              <p className="fw-drawer-kicker">Open now · {openGates.length}</p>
              {openGates.length === 0 ? <p className="fm-empty">No gate is free for a new assignment.</p> : null}
              <ul className="fw-drawer-list">
                {openGates.map((gate) => {
                  const result = checks[gate.label];
                  const allowed = result === "C19 can take SW 412. Station Ops still has to approve it.";
                  return (
                    <li key={gate.id}>
                      <strong>{gate.label}</strong>
                      <span>Available · Concourse C</span>
                      <label className="fw-field">
                        Assign flight
                        <select value={gateFlight} onChange={(event) => setGateFlight(event.target.value as FlightId)}>
                          {state.flights.map((flight) => (
                            <option key={flight.id} value={flight.id}>
                              {flight.flight} · {flight.route}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="fw-work-row">
                        <button type="button" onClick={() => setChecks((current) => ({ ...current, [gate.label]: feasibility(gate.label, gateFlight, state) }))}>
                          Check assignment feasibility
                        </button>
                        <button
                          type="button"
                          aria-pressed={compare.includes(gate.label)}
                          onClick={() =>
                            setCompare((current) =>
                              current.includes(gate.label) ? current.filter((item) => item !== gate.label) : [...current, gate.label].slice(-2),
                            )
                          }
                        >
                          Compare
                        </button>
                      </div>
                      {result ? <p className="fw-impact">{result}</p> : null}
                      {allowed ? (
                        <Action
                          label="Approve C19"
                          disabled={Boolean(roleBlock(role, "gate")) || busy}
                          reason={roleBlock(role, "gate")}
                          onClick={() => {
                            onApproveGate();
                            setNotice("Gate change submitted for SW 412 → C19.");
                          }}
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {compare.length === 2 ? (
                <div className="fw-work">
                  {compare.map((label) => (
                    <p key={label}>
                      <strong>{label}.</strong> {gateStory(label, state)}
                    </p>
                  ))}
                </div>
              ) : null}
              <p className="fw-drawer-kicker">Reservations</p>
              <ul className="fw-drawer-list">
                {held.map((gate) => (
                  <li key={gate.id}>
                    <strong>{gate.label}</strong>
                    <span>{gateStory(gate.label, state)}</span>
                    <button
                      type="button"
                      aria-pressed={compare.includes(gate.label)}
                      onClick={() =>
                        setCompare((current) =>
                          current.includes(gate.label) ? current.filter((item) => item !== gate.label) : [...current, gate.label].slice(-2),
                        )
                      }
                    >
                      Compare
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {kind === "pending" ? (
            pending.length === 0 ? (
              <p className="fm-empty">No actions are waiting.</p>
            ) : (
              <ul className="fw-drawer-list">
                {pending.map((item) => (
                  <li key={item.id}>
                    <span className="fw-drawer-kicker">{item.kind === "task" ? "Station task" : "Operational task"}</span>
                    <strong>{item.title}</strong>
                    <span>Responsible team · {item.owner}</span>
                    <span>{item.ready ? "Ready" : "Waiting on a dependency"}</span>
                    <span>{item.why}</span>
                    {item.kind === "delay" ? (
                      <Action
                        label={busy ? "Publishing…" : "Update ETA"}
                        disabled={Boolean(roleBlock(role, "delay")) || busy}
                        reason={roleBlock(role, "delay")}
                        onClick={() => {
                          onPublishDelay();
                          setNotice("Publishing the 25-minute delay on SW 2847.");
                        }}
                      />
                    ) : null}
                    {item.kind === "approve" ? (
                      <div className="fw-work-row">
                        <Action
                          label="Approve"
                          disabled={Boolean(roleBlock(role, "gate")) || busy}
                          reason={roleBlock(role, "gate")}
                          onClick={() => {
                            onApproveGate();
                            setNotice("Gate change submitted for SW 412 → C19.");
                          }}
                        />
                        <Action
                          label="Reject"
                          disabled={Boolean(roleBlock(role, "gate")) || busy}
                          reason={roleBlock(role, "gate")}
                          onClick={() => {
                            onRejectGate();
                            setNotice("C19 proposal rejected. SW 412 stays at C14.");
                          }}
                        />
                      </div>
                    ) : null}
                    {item.kind === "task" && item.ready && item.taskId ? (
                      <Action
                        label="Mark complete"
                        disabled={Boolean(roleBlock(role, "station")) || busy}
                        reason={roleBlock(role, "station")}
                        onClick={() => {
                          onCompleteTask(item.taskId!);
                          setNotice("Station task marked complete.");
                        }}
                      />
                    ) : null}
                    <button type="button" onClick={() => setReviewFor(reviewFor === item.id ? null : item.id)}>
                      {reviewFor === item.id ? "Hide coordination" : "Request coordination"}
                    </button>
                    {reviewFor === item.id ? (
                      <div className="fw-work">
                        <p>Aircraft Planning · {conflict.reason || gateStory("C19", state)}</p>
                        <p>Scheduling · {state.stationTasks.map((task) => `${task.id} ${task.status}`).join(", ") || "No station tasks."}</p>
                        <p>
                          Compliance / Safety ·{" "}
                          {conflict.approved
                            ? "The reassignment is approved. The aircraft move is still separate."
                            : conflict.detected
                              ? "The gate change still needs a human approval."
                              : "No compliance hold is recorded."}
                        </p>
                        <button
                          type="button"
                          onClick={() => setNotice("Reevaluated from the live session. The recommendation did not change.")}
                        >
                          Request reevaluation
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      </aside>
    </div>
  );
}

function Action({
  label,
  disabled,
  reason,
  onClick,
}: {
  label: string;
  disabled: boolean;
  reason: string | null;
  onClick: () => void;
}) {
  const button = (
    <button type="button" disabled={disabled} onClick={onClick}>
      {label}
    </button>
  );
  if (!disabled || !reason) return button;
  return (
    <span className="fm-tip" data-tip={reason}>
      {button}
    </span>
  );
}
