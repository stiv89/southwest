import { useEffect, useRef, useState } from "react";
import type { DemoRole } from "../../lib/shared-case";
import type { DemoPassenger, SimulationState, WatchFlight } from "../../lib/simulation/types";
import { pendingItems } from "./WatchKpiDrawer";

export type FlightPanelId = "sw412" | "sw2847";
type PanelTab = "overview" | "passengers" | "operations" | "history";
type ReviewArea = "gates" | "passengers" | "staff" | "equipment" | "compliance";

const TABS: { id: PanelTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "passengers", label: "Passengers" },
  { id: "operations", label: "Operations" },
  { id: "history", label: "History" },
];

const AREAS: { id: ReviewArea; label: string; agent: string }[] = [
  { id: "gates", label: "Gate availability", agent: "Aircraft & Route Planning" },
  { id: "passengers", label: "Passenger impact", agent: "Customer Service" },
  { id: "staff", label: "Ground staff", agent: "Scheduling" },
  { id: "equipment", label: "Equipment", agent: "Maintenance" },
  { id: "compliance", label: "Compliance", agent: "Compliance / Safety" },
];

const CITIES: Record<string, string> = { MCI: "Kansas City", DEN: "Denver" };

function ends(route: string) {
  const [from, to] = route.split("→").map((part) => part.trim());
  return { from: from || route, to: to || "" };
}

function roleBlock(role: DemoRole, action: "delay" | "gate" | "station" | "offer") {
  if (action === "delay" && role !== "dispatch") return "Dispatch publishes the inbound delay.";
  if (action === "gate" && role !== "station-ops") return "Station Ops approves or rejects the gate.";
  if (action === "station" && role !== "station-ops") return "Station Ops confirms signage and the ramp.";
  if (action === "offer" && role !== "customer-service") return "Customer Service sends the rebooking offer.";
  return null;
}

function headline(flight: WatchFlight, state: SimulationState) {
  const conflict = state.gateConflict;
  if (flight.id === "sw2847" && flight.delayApplied) return { label: "Delayed +25 min", tone: "late" };
  if (flight.id === "sw412" && conflict.approved) return { label: "Gate changed", tone: "watch" };
  if (flight.id === "sw412" && conflict.detected && !conflict.rejected) return { label: "Gate decision", tone: "watch" };
  if (flight.status.toLowerCase().includes("board") && flight.gate === "C14") return { label: "Boarding", tone: "ok" };
  return { label: flight.status, tone: "idle" };
}

function physicalStand(flight: WatchFlight) {
  if (flight.id === "sw412") return "C14";
  return "Not on stand";
}

function recommendation(flight: WatchFlight, state: SimulationState) {
  const conflict = state.gateConflict;
  if (flight.id === "sw412" && conflict.approved) {
    return { agent: "Aircraft & Route Planning", text: "Coordinate aircraft relocation with Station Ops." };
  }
  if (flight.id === "sw412" && conflict.detected && !conflict.rejected) {
    return { agent: "Aircraft & Route Planning", text: conflict.reason || "C19 can take SW 412. The move still needs Station Ops approval." };
  }
  if (flight.id === "sw2847" && flight.delayApplied) {
    return { agent: "Scheduling", text: "The arrival stays at C14. The overlap is carried by the departure." };
  }
  return { agent: "Scheduling", text: `No gate change is recommended for ${flight.flight}.` };
}

function finding(area: (typeof AREAS)[number], flight: WatchFlight, state: SimulationState) {
  const conflict = state.gateConflict;
  if (area.id === "gates") {
    return [
      "C14 is occupied. SW 412 is physically on this stand.",
      conflict.approved ? "C19 is reserved for SW 412. The aircraft has not moved." : conflict.detected ? "C19 is the only gate offered for SW 412." : "No gate change is open.",
      conflict.reason,
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (area.id === "passengers") {
    const people = state.passengers.filter((passenger) => passenger.flight === flight.flight);
    if (people.length === 0) return "No passengers are loaded for this flight.";
    const missed = people.filter((passenger) => passenger.connection?.missed).map((passenger) => passenger.name);
    return `${people.length} passenger${people.length === 1 ? "" : "s"} loaded${missed.length ? `. Missed connection: ${missed.join(", ")}` : ""}.`;
  }
  if (area.id === "staff") {
    return state.stationTasks.length
      ? state.stationTasks.map((task) => `${task.id} is ${task.status}.`).join(" ")
      : "No station tasks are recorded.";
  }
  if (area.id === "equipment") return "No equipment finding is recorded for this aircraft.";
  if (conflict.approved) return "The reassignment is approved. Moving the aircraft is still a separate action.";
  if (conflict.detected) return "The gate change still needs a human approval.";
  return "No compliance hold is recorded.";
}

function feasibility(gate: string, flight: WatchFlight, state: SimulationState) {
  const conflict = state.gateConflict;
  if (flight.id === "sw2847") return "SW 2847 stays at C14. This session does not reassign the arrival.";
  if (conflict.approved) return "SW 412 is already assigned to C19.";
  if (conflict.rejected) return "The C19 proposal was declined.";
  if (!conflict.detected) return "Publish the SW 2847 delay before a gate change is available.";
  if (gate !== "C19") return "SW 412 can move only to C19.";
  return "C19 can take SW 412. Station Ops still has to approve it.";
}

export function FlightRecordModal({
  flightId,
  state,
  role,
  busy,
  onClose,
  onChangeFlight,
  onLocate,
  onPublishDelay,
  onApproveGate,
  onRejectGate,
  onCompleteTask,
  onOfferFlight,
}: {
  flightId: FlightPanelId;
  state: SimulationState;
  role: DemoRole;
  busy: boolean;
  onClose: () => void;
  onChangeFlight: (id: FlightPanelId) => void;
  onLocate: (id: FlightPanelId) => void;
  onPublishDelay: () => void;
  onApproveGate: () => void;
  onRejectGate: () => void;
  onCompleteTask: (taskId: string) => void;
  onOfferFlight: (passengerId: string) => void;
}) {
  const flight = state.flights.find((item) => item.id === flightId) ?? state.flights[0];
  const [tab, setTab] = useState<PanelTab>("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [passengerId, setPassengerId] = useState<string | null>(null);
  const [gatePick, setGatePick] = useState("C19");
  const [check, setCheck] = useState<string | null>(null);
  const [areas, setAreas] = useState<ReviewArea[]>(["gates", "passengers", "staff"]);
  const [reviewOn, setReviewOn] = useState(false);
  const [review, setReview] = useState<{ status: "running" | "ready"; lines: { agent: string; title: string; body: string }[] } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; run: () => void } | null>(null);
  const reviewTimer = useRef<number | null>(null);

  useEffect(() => {
    setNotice(null);
    setPassengerId(null);
    setCheck(null);
    setReview(null);
    setConfirm(null);
    if (reviewTimer.current) window.clearTimeout(reviewTimer.current);
  }, [flightId]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      onClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  if (!flight) return null;

  const people = state.passengers.filter((passenger) => passenger.flight === flight.flight);
  const shown = people.filter((passenger) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${passenger.name} ${passenger.seat}`.toLowerCase().includes(needle);
  });
  const selected = people.find((passenger) => passenger.id === passengerId) ?? null;
  const status = headline(flight, state);
  const route = ends(flight.route);
  const advice = recommendation(flight, state);
  const conflict = state.gateConflict;
  const stand = physicalStand(flight);
  const shifted = flight.originalEta !== flight.currentEta;
  const history = state.activity.filter((event) => `${event.message} ${event.detail}`.replace(/\s/g, "").includes(flight.flight.replace(/\s/g, "")));
  const waiting = pendingItems(state).filter((item) => {
    if (flight.id === "sw2847") return item.kind === "delay";
    return item.kind !== "delay";
  });
  const notices = people.flatMap((passenger) => passenger.alerts.map((alert) => `${passenger.name}: ${alert}`));
  const legalMove = check === "C19 can take SW 412. Station Ops still has to approve it.";
  const ramp = state.stationTasks.find((task) => task.id === "ramp");
  const signage = state.stationTasks.find((task) => task.id === "signage");

  function ask(title: string, run: () => void) {
    setConfirm({ title, run });
  }

  return (
    <div className="fcp-back" role="presentation" onClick={onClose}>
      <section
        className="fcp"
        role="dialog"
        aria-modal="true"
        aria-labelledby="flight-record-title"
        data-testid="flight-record"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="fcp-head">
          <div className="fcp-title">
            <p>{flight.type === "arrival" ? "Arrival" : "Departure"} · Southwest</p>
            <h2 id="flight-record-title">{flight.flight}</h2>
            <span className={`fcp-status is-${status.tone}`}>{status.label}</span>
          </div>
          <div className="fcp-switch" role="group" aria-label="Flight">
            {state.flights.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === flight.id}
                onClick={() => onChangeFlight(item.id as FlightPanelId)}
              >
                {item.flight}
              </button>
            ))}
          </div>
          <button type="button" className="fcp-close" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="fcp-route">
          <div>
            <strong>{route.from}</strong>
            <span>{CITIES[route.from] ?? route.from}</span>
          </div>
          <i aria-hidden="true" />
          <div>
            <strong>{route.to}</strong>
            <span>{CITIES[route.to] ?? route.to}</span>
          </div>
          <dl>
            <div>
              <dt>Assigned gate</dt>
              <dd>{flight.gate}</dd>
            </div>
            <div>
              <dt>{flight.type === "arrival" ? "Scheduled arrival" : "Scheduled departure"}</dt>
              <dd>{flight.originalEta}</dd>
            </div>
            <div>
              <dt>{flight.type === "arrival" ? "Estimated arrival" : "Estimated departure"}</dt>
              <dd className={shifted ? "is-late" : undefined}>{flight.currentEta}</dd>
            </div>
          </dl>
        </div>

        <div className="fcp-tabs" role="tablist" aria-label="Flight control">
          {TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "is-selected" : ""} onClick={() => setTab(item.id)}>
              {item.label}
            </button>
          ))}
        </div>

        {notice ? <p className="fcp-notice">{notice}</p> : null}

        <div className="fcp-body">
          {tab === "overview" ? (
            <div className="fcp-stack">
              <section>
                <h3>Operational status</h3>
                <div className="fcp-pair">
                  <div>
                    <span>Physical stand</span>
                    <strong>{stand}</strong>
                    <em>{flight.id === "sw412" ? (conflict.approved ? "Relocation pending" : "On stand") : "Inbound. No live position is loaded."}</em>
                  </div>
                  <div>
                    <span>Assigned gate</span>
                    <strong>{flight.gate}</strong>
                    <em>
                      {flight.id === "sw412" && conflict.approved
                        ? "Passengers are instructed to C19. The aircraft is not there."
                        : flight.id === "sw2847"
                          ? "The arrival stays at this gate."
                          : "Assignment matches the stand."}
                    </em>
                  </div>
                </div>
              </section>
              <section>
                <h3>Flight readiness</h3>
                <ul className="fcp-check">
                  {flight.id === "sw412" ? (
                    <>
                      <li className={conflict.approved ? "is-done" : ""}>Gate reassignment {conflict.approved ? "approved" : conflict.detected ? "waiting" : "not open"}</li>
                      <li className={notices.length ? "is-done" : ""}>Passenger updates {notices.length ? "published" : "not published"}</li>
                      <li>Aircraft relocation {conflict.approved ? "pending" : "not started"}</li>
                    </>
                  ) : (
                    <>
                      <li className={flight.delayApplied ? "is-done" : ""}>Inbound delay {flight.delayApplied ? "published" : "not published"}</li>
                      <li className="is-done">Gate remains C14</li>
                      <li>No passenger record is loaded for this arrival</li>
                    </>
                  )}
                </ul>
              </section>
              <section>
                <h3>Pending for this flight</h3>
                {waiting.length === 0 ? <p className="fcp-empty">Nothing is waiting on this flight.</p> : null}
                <ul className="fcp-list">
                  {waiting.map((item) => (
                    <li key={item.id}>
                      <strong>{item.title}</strong>
                      <span>
                        {item.owner} · {item.ready ? "Ready" : "Waiting"}
                      </span>
                      <span>{item.why}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h3>Agent recommendation</h3>
                <p className="fcp-advice">{advice.text}</p>
                <span className="fcp-agent">{advice.agent}</span>
              </section>
            </div>
          ) : null}

          {tab === "passengers" ? (
            <div className="fcp-stack">
              <label className="fm-search">
                <span className="sr-only">Search passengers</span>
                <input value={query} placeholder="Search passengers" onChange={(event) => setQuery(event.target.value)} />
              </label>
              {people.length === 0 ? <p className="fcp-empty">No passengers are loaded for this flight.</p> : null}
              {people.length > 0 && shown.length === 0 ? <p className="fcp-empty">No passenger matches this search.</p> : null}
              <ul className="fcp-list">
                {shown.map((passenger) => (
                  <li key={passenger.id}>
                    <button type="button" className={passenger.id === passengerId ? "is-selected" : ""} onClick={() => setPassengerId(passenger.id === passengerId ? null : passenger.id)}>
                      <strong>{passenger.name}</strong>
                      <span>
                        Seat {passenger.seat} · Group {passenger.boardingGroup}
                        {passenger.connection?.missed ? " · Missed connection" : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {selected ? <PassengerDetail passenger={selected} role={role} busy={busy} onOffer={() => ask(`Send a rebooking offer to ${selected.name}?`, () => {
                onOfferFlight(selected.id);
                setNotice(`Rebooking offer sent to ${selected.name}.`);
                setConfirm(null);
              })} /> : null}
              <section>
                <h3>Notices</h3>
                {notices.length === 0 ? (
                  <p className="fcp-empty">Notices publish when the gate change is approved. None are on file yet.</p>
                ) : (
                  <ul className="fcp-list">
                    {notices.map((line) => (
                      <li key={line}>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : null}

          {tab === "operations" ? (
            <div className="fcp-stack">
              <section>
                <h3>Gate reassignment</h3>
                <label className="fw-field">
                  Compare with
                  <select value={gatePick} onChange={(event) => { setGatePick(event.target.value); setCheck(null); }}>
                    {["C14", "C15", "C19"].map((gate) => (
                      <option key={gate} value={gate}>
                        {gate}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" onClick={() => setCheck(feasibility(gatePick, flight, state))}>
                  Check compatibility
                </button>
                {check ? <p className="fcp-advice">{check}</p> : null}
                {legalMove ? (
                  <div className="fcp-row">
                    <Action
                      label="Approve C19"
                      disabled={Boolean(roleBlock(role, "gate")) || busy}
                      reason={roleBlock(role, "gate")}
                      onClick={() => ask("Approve SW 412 → C19? The aircraft stays on C14 until Station Ops moves it.", () => {
                        onApproveGate();
                        setNotice("Gate change submitted for SW 412 → C19.");
                        setConfirm(null);
                      })}
                    />
                    <Action
                      label="Reject C19"
                      disabled={Boolean(roleBlock(role, "gate")) || busy}
                      reason={roleBlock(role, "gate")}
                      onClick={() => ask("Reject the C19 proposal? SW 412 stays assigned to C14.", () => {
                        onRejectGate();
                        setNotice("C19 proposal rejected. SW 412 stays at C14.");
                        setConfirm(null);
                      })}
                    />
                  </div>
                ) : null}
              </section>
              <section>
                <h3>{flight.type === "arrival" ? "Update ETA" : "Update ETD"}</h3>
                <Action
                  label={flight.delayApplied ? "Delay published" : busy ? "Publishing…" : "Publish +25 min"}
                  disabled={flight.id !== "sw2847" || flight.delayApplied || Boolean(roleBlock(role, "delay")) || busy}
                  reason={
                    flight.id !== "sw2847"
                      ? "Only the inbound SW 2847 delay is in this session."
                      : flight.delayApplied
                        ? "The 25-minute delay is already published."
                        : roleBlock(role, "delay")
                  }
                  onClick={() => ask("Publish the 25-minute delay on SW 2847?", () => {
                    onPublishDelay();
                    setNotice("Publishing the 25-minute delay on SW 2847.");
                    setConfirm(null);
                  })}
                />
              </section>
              <section>
                <h3>Ground coordination</h3>
                <Action
                  label={ramp?.status === "done" ? "Ramp briefed" : "Request ground support"}
                  disabled={Boolean(roleBlock(role, "station")) || busy || ramp?.status === "done" || !conflict.detected}
                  reason={roleBlock(role, "station") ?? (ramp?.status === "done" ? "The ramp crew is already briefed." : !conflict.detected ? "Ground support waits until a gate conflict is open." : null)}
                  onClick={() => ask("Mark the ramp crew as briefed?", () => {
                    onCompleteTask("ramp");
                    setNotice("Ramp crew marked as briefed.");
                    setConfirm(null);
                  })}
                />
                <Action
                  label={signage?.status === "done" ? "Signage updated" : "Update signage"}
                  disabled={Boolean(roleBlock(role, "station")) || busy || signage?.status === "done" || !conflict.approved}
                  reason={roleBlock(role, "station") ?? (signage?.status === "done" ? "Signage is already updated." : "Signage waits until the gate change is approved.")}
                  onClick={() => ask("Mark the gate signage complete?", () => {
                    onCompleteTask("signage");
                    setNotice("Gate signage marked complete.");
                    setConfirm(null);
                  })}
                />
              </section>
              <section>
                <h3>Aircraft</h3>
                <button
                  type="button"
                  onClick={() => {
                    onLocate(flight.id as FlightPanelId);
                    setNotice(flight.id === "sw412" ? "Map centered on stand C14." : "Map centered on the C14 arrival stand. The aircraft is not on stand yet.");
                  }}
                >
                  Locate aircraft
                </button>
                <p className="fcp-advice">{finding(AREAS[1], flight, state)}</p>
              </section>
            </div>
          ) : null}

          {tab === "history" ? (
            history.length === 0 ? (
              <p className="fcp-empty">No actions have been recorded for this flight.</p>
            ) : (
              <ul className="fcp-list">
                {history.map((event) => (
                  <li key={event.id}>
                    <strong>{event.message}</strong>
                    <span>{[event.clock, event.actor].filter(Boolean).join(" · ")}</span>
                    {event.detail ? <span>{event.detail}</span> : null}
                  </li>
                ))}
              </ul>
            )
          ) : null}

          {confirm ? (
            <div className="fcp-confirm">
              <p>{confirm.title}</p>
              <button type="button" className="is-primary" disabled={busy} onClick={confirm.run}>
                Confirm
              </button>
              <button type="button" onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          ) : null}
        </div>

        <footer className="fcp-foot">
          <button type="button" onClick={() => setReviewOn((value) => !value)}>
            {reviewOn ? "Hide review" : "Request AI review"}
          </button>
          {reviewOn ? (
            <div className="fcp-review">
              {AREAS.map((area) => (
                <label key={area.id}>
                  <input
                    type="checkbox"
                    checked={areas.includes(area.id)}
                    onChange={() => setAreas((current) => (current.includes(area.id) ? current.filter((item) => item !== area.id) : [...current, area.id]))}
                  />
                  {area.label}
                </label>
              ))}
              <button
                type="button"
                className="is-primary"
                disabled={areas.length === 0 || review?.status === "running"}
                onClick={() => {
                  const picked = AREAS.filter((area) => areas.includes(area.id));
                  setReview({ status: "running", lines: [] });
                  if (reviewTimer.current) window.clearTimeout(reviewTimer.current);
                  reviewTimer.current = window.setTimeout(() => {
                    setReview({
                      status: "ready",
                      lines: picked.map((area) => ({ agent: area.agent, title: area.label, body: finding(area, flight, state) })),
                    });
                  }, 400);
                }}
              >
                {review?.status === "running" ? "Reading the live session…" : "Run review"}
              </button>
              {review?.status === "ready"
                ? review.lines.map((line) => (
                    <p key={line.title}>
                      <strong>{line.title}</strong> · {line.agent}. {line.body}
                    </p>
                  ))
                : null}
              {review?.status === "ready" ? <span className="fcp-agent">Consolidated from the live incident session.</span> : null}
            </div>
          ) : null}
        </footer>
      </section>
    </div>
  );
}

function PassengerDetail({
  passenger,
  role,
  busy,
  onOffer,
}: {
  passenger: DemoPassenger;
  role: DemoRole;
  busy: boolean;
  onOffer: () => void;
}) {
  const block = roleBlock(role, "offer");
  return (
    <section className="fcp-passenger">
      <h3>{passenger.name}</h3>
      <p>
        Seat {passenger.seat} · Group {passenger.boardingGroup} · Boards until {passenger.boardingEnds}
      </p>
      <p>Instructed gate {passenger.gate}. This is the passenger instruction, not the aircraft stand.</p>
      <p>{passenger.hasToken === undefined ? "Boarding pass status is not loaded for this passenger." : passenger.hasToken ? "Boarding pass is on file." : "No boarding pass is on file."}</p>
      <p>No special assistance is recorded.</p>
      {passenger.connection ? (
        <p>
          Connection {passenger.connection.flight} {passenger.connection.route} · {passenger.connection.departs}
          {passenger.connection.missed ? " · missed" : ""}
        </p>
      ) : (
        <p>No onward connection.</p>
      )}
      {passenger.offer ? (
        <p>
          {passenger.offerStatus === "accepted" ? "Accepted" : "Offered"} {passenger.offer.flight} · seat {passenger.offer.seat}
        </p>
      ) : null}
      {passenger.persona === "misconnect" && !passenger.offer ? (
        <Action label="Request rebooking" disabled={Boolean(block) || busy} reason={block} onClick={onOffer} />
      ) : null}
    </section>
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
  return (
    <span className="fcp-action">
      <button type="button" disabled={disabled} onClick={onClick}>
        {label}
      </button>
      {disabled && reason ? <span>{reason}</span> : null}
    </span>
  );
}
