import type { DepartmentScreenId } from "../../lib/department-nav";
import type { DemoRole } from "../../lib/shared-case";
import { buildGroundTasks } from "../../lib/simulation/task-center";
import type { DemoPassenger, SimulationState, WatchFlight } from "../../lib/simulation/types";

const CITY: Record<string, string> = {
  MCI: "Kansas City",
  DEN: "Denver",
  LAS: "Las Vegas",
  PHX: "Phoenix",
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function ends(route: string) {
  const parts = route.split("→").map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 ? [parts[0], parts[parts.length - 1]] : [route, ""];
}

function city(code: string) {
  return CITY[code] ?? "";
}

function needsAction(passenger: DemoPassenger) {
  return Boolean(passenger.connection?.missed && passenger.offerStatus !== "accepted");
}

type OpenScreen = (screen: DepartmentScreenId, bucket?: "all" | "action" | "clear" | "rebooked") => void;
type OpenFlight = (id: "sw412" | "sw2847") => void;
type OpenTask = (taskId: string) => void;

export function Overview({
  state,
  role,
  onOpen,
  onOpenFlight,
  onOpenTask,
}: {
  state: SimulationState;
  role: DemoRole;
  onOpen: (screen: DepartmentScreenId, bucket?: "all" | "action" | "clear" | "rebooked") => void;
  onOpenFlight: (id: "sw412" | "sw2847") => void;
  onOpenTask: (taskId: string) => void;
}) {
  return (
    <section className="page-screen ov" aria-labelledby="overview-heading">
      <header className="ov-head">
        <div>
          <h2 id="overview-heading">Overview</h2>
          <p>MCI · Operations overview</p>
        </div>
        <span className="ov-live"><i /> Simulation active</span>
      </header>
      {role === "customer-service" ? <CustomerOverview state={state} onOpen={onOpen} onOpenFlight={onOpenFlight} /> : null}
      {role === "dispatch" ? <DispatchOverview state={state} onOpen={onOpen} onOpenFlight={onOpenFlight} /> : null}
      {role === "station-ops" ? <StationOverview state={state} onOpen={onOpen} onOpenTask={onOpenTask} /> : null}
      <p className="ov-foot">Classroom simulation · Not for live airline operations</p>
    </section>
  );
}

function CustomerOverview({
  state,
  onOpen,
  onOpenFlight,
}: {
  state: SimulationState;
  onOpen: OpenScreen;
  onOpenFlight: OpenFlight;
}) {
  const people = state.passengers;
  const action = people.filter(needsAction);
  const rebooked = people.filter((passenger) => passenger.offerStatus === "accepted");
  const covered = people.filter((passenger) => !needsAction(passenger) && passenger.offerStatus !== "accepted");
  const departure = state.flights.find((flight) => flight.id === "sw412");
  const drafts = (state.passengerMessages ?? []).filter((message) => message.status === "draft");
  const conflict = state.gateConflict;
  const route = ends(departure?.route ?? "MCI → DEN");

  return (
    <>
      <div className="ov-stats">
        <Stat n={people.length} label="Affected passengers" onClick={() => onOpen("affected-passengers", "all")} />
        <Stat n={action.length} label="Needs action" tone="warn" onClick={() => onOpen("affected-passengers", "action")} />
        <Stat n={covered.length} label="Protected" tone="ok" onClick={() => onOpen("affected-passengers", "clear")} />
        <Stat n={rebooked.length} label="Rebooked" onClick={() => onOpen("rebooking", "rebooked")} />
      </div>
      {conflict.detected ? (
        <button type="button" className="ov-disruption" onClick={() => onOpenFlight("sw412")}>
          <div className="ov-line">
            <div>
              <strong>Active disruption</strong>
              <p>{departure?.flight ?? "SW 412"} · Gate reassignment</p>
            </div>
            <span className="ov-pill">{conflict.rejected ? "Declined" : "Ongoing"}</span>
          </div>
          <div className="ov-route">
            <div><small>Departure</small><b>{route[0]}</b><span>{city(route[0])}</span></div>
            <i>{departure?.flight ?? "SW 412"}</i>
            <div><small>Destination</small><b>{route[1]}</b><span>{city(route[1])}</span></div>
          </div>
          <dl className="ov-facts">
            <div>
              <dt>Assigned gate</dt>
              <dd>{conflict.approved ? <><s>{conflict.fromGate}</s> {conflict.toGate}</> : conflict.fromGate}</dd>
            </div>
            <div><dt>Departure</dt><dd>{departure?.currentEta ?? ""}</dd></div>
            <div><dt>Passenger protection</dt><dd>{covered.length} / {people.length}</dd></div>
          </dl>
        </button>
      ) : <p className="ov-empty">No active disruption is recorded in this session.</p>}
      <div className="ov-split">
        <section className="ov-card">
          <button type="button" className="ov-card-link" onClick={() => onOpen(action.length ? "rebooking" : "messages")}>
            <h3>Action required</h3>
            <span aria-hidden="true">→</span>
          </button>
          {action.length === 0 && drafts.length === 0 ? <p className="ov-empty">Nothing is waiting on this desk.</p> : null}
          {action.map((passenger) => {
            const dest = passenger.connection ? ends(passenger.connection.route)[1] : "";
            const waiting = passenger.offerStatus === "offered" ? "Awaiting offer acceptance" : "The loaded option has not been sent";
            return (
              <button key={passenger.id} type="button" className="ov-row" onClick={() => onOpen("rebooking", "action")}>
                <span>
                  <strong>{passenger.name}</strong>
                  <small>Missed connection{dest ? ` · ${dest}` : ""}</small>
                  <em>{waiting}</em>
                </span>
                <span aria-hidden="true">→</span>
              </button>
            );
          })}
          {drafts.map((draft) => (
            <button key={draft.id} type="button" className="ov-row" onClick={() => onOpen("messages")}>
              <span>
                <strong>{draft.title}</strong>
                <small>{draft.passengerIds.length} {draft.passengerIds.length === 1 ? "recipient" : "recipients"} · {draft.flight}</small>
                <em>Draft ready for review</em>
              </span>
              <span aria-hidden="true">→</span>
            </button>
          ))}
        </section>
        <section className="ov-card ov-recovery">
          <h3>Passenger recovery</h3>
          <Ring part={covered.length} total={people.length} />
          <ul>
            <li><i className="is-ok" /> Protected <b>{covered.length}</b></li>
            <li><i className="is-warn" /> Needs action <b>{action.length}</b></li>
            {rebooked.length ? <li><i className="is-blue" /> Rebooked <b>{rebooked.length}</b></li> : null}
          </ul>
        </section>
      </div>
      <Activity state={state} role="customer-service" onOpen={() => onOpen("activity")} />
    </>
  );
}

function DispatchOverview({
  state,
  onOpen,
  onOpenFlight,
}: {
  state: SimulationState;
  onOpen: OpenScreen;
  onOpenFlight: OpenFlight;
}) {
  const flights = state.flights;
  const delayed = flights.filter((flight) => flight.delayApplied);
  const notes = state.weatherNotes ?? [];
  const conflict = state.gateConflict;
  const overlap = conflict.detected && !conflict.rejected ? 1 : 0;
  const departure = flights.find((flight) => flight.id === "sw412");
  const arrival = flights.find((flight) => flight.id === "sw2847");

  return (
    <>
      <div className="ov-stats">
        <Stat n={flights.length} label="Flights in session" onClick={() => onOpen("flight-watch")} />
        <Stat n={delayed.length} label="Delayed" tone={delayed.length ? "warn" : undefined} onClick={() => onOpen("flight-watch")} />
        <Stat n={overlap} label="Gate overlap" tone={overlap ? "warn" : undefined} onClick={() => onOpen("flight-watch")} />
        <Stat n={notes.length} label="Weather notes" onClick={() => onOpen("weather")} />
      </div>
      {conflict.detected && departure && arrival ? (
        <button type="button" className="ov-disruption" onClick={() => onOpenFlight("sw412")}>
          <div className="ov-line">
            <div>
              <strong>Active disruption</strong>
              <p>{arrival.flight} overlaps {departure.flight} at {conflict.fromGate}</p>
            </div>
            <span className="ov-pill">{conflict.rejected ? "Declined" : conflict.approved ? "Relocation pending" : "Awaiting approval"}</span>
          </div>
          <dl className="ov-facts">
            <div><dt>{arrival.flight}</dt><dd>{arrival.originalEta} → {arrival.currentEta}</dd></div>
            <div><dt>{departure.flight}</dt><dd>Departs {departure.currentEta}</dd></div>
            <div><dt>Assigned gate</dt><dd>{conflict.approved ? <><s>{conflict.fromGate}</s> {conflict.toGate}</> : `${conflict.fromGate} · ${conflict.toGate} proposed`}</dd></div>
          </dl>
          <p className="ov-note">{conflict.approved ? `${departure.flight} is still physically on ${conflict.fromGate}.` : "Station Ops confirms the gate. Dispatch does not move the aircraft."}</p>
        </button>
      ) : <p className="ov-empty">No active disruption is recorded in this session.</p>}
      <div className="ov-split">
        <section className="ov-card">
          <button type="button" className="ov-card-link" onClick={() => onOpen("flight-watch")}>
            <h3>Action required</h3>
            <span aria-hidden="true">→</span>
          </button>
          {conflict.detected && !conflict.approved && !conflict.rejected ? (
            <button type="button" className="ov-row" onClick={() => onOpen("flight-watch")}>
              <span>
                <strong>Gate proposal</strong>
                <small>{departure?.flight} · {conflict.fromGate} to {conflict.toGate}</small>
                <em>Waiting for Station Ops to confirm the gate.</em>
              </span>
              <span aria-hidden="true">→</span>
            </button>
          ) : null}
          {conflict.approved ? (
            <button type="button" className="ov-row" onClick={() => onOpenFlight("sw412")}>
              <span>
                <strong>Aircraft still on {conflict.fromGate}</strong>
                <small>{departure?.flight} assigned to {conflict.toGate}</small>
                <em>Movement is not confirmed.</em>
              </span>
              <span aria-hidden="true">→</span>
            </button>
          ) : null}
          {!conflict.detected ? <p className="ov-empty">Nothing is waiting on this desk.</p> : null}
        </section>
        <FlightList flights={flights} onOpen={onOpenFlight} />
      </div>
      <Activity state={state} role="dispatch" onOpen={() => onOpen("activity")} />
    </>
  );
}

function StationOverview({
  state,
  onOpen,
  onOpenTask,
}: {
  state: SimulationState;
  onOpen: OpenScreen;
  onOpenTask: OpenTask;
}) {
  const conflict = state.gateConflict;
  const tasks = buildGroundTasks(state);
  const openTasks = tasks.filter((task) => task.status !== "completed");
  const occupied = 1;
  const reserved = conflict.approved ? 1 : 0;
  const c19Open = !(conflict.approved || (conflict.detected && !conflict.rejected));
  const available = 1 + (c19Open ? 1 : 0);
  const conflictGates = conflict.detected && !conflict.approved && !conflict.rejected ? 1 : 0;
  const departure = state.flights.find((flight) => flight.id === "sw412");

  return (
    <>
      <div className="ov-stats">
        <Stat n={occupied} label="Occupied" onClick={() => onOpen("gate-map")} />
        <Stat n={available} label="Available" tone="ok" onClick={() => onOpen("gate-map")} />
        <Stat n={reserved} label="Reserved" onClick={() => onOpen("gate-map")} />
        <Stat n={openTasks.length} label="Open tasks" tone={openTasks.length ? "warn" : undefined} onClick={() => onOpen("tasks")} />
      </div>
      <button type="button" className="ov-disruption" onClick={() => onOpen("gate-map")}>
        <div className="ov-line">
          <div>
            <strong>{conflict.detected ? "Gate reassignment" : "Concourse C"}</strong>
            <p>{departure?.flight ?? "SW 412"} · physically on C14</p>
          </div>
          {conflict.detected ? <span className="ov-pill">{conflict.approved ? "Relocation pending" : conflict.rejected ? "Declined" : "Awaiting approval"}</span> : null}
        </div>
        <dl className="ov-facts">
          <div><dt>C14</dt><dd>Occupied</dd></div>
          <div><dt>C15</dt><dd>Available</dd></div>
          <div><dt>C19</dt><dd>{conflict.approved ? "Reserved" : conflictGates ? "Conflict" : "Available"}</dd></div>
        </dl>
        {conflict.approved ? <p className="ov-note">Assigned to {conflict.toGate}. The aircraft has not left C14.</p> : null}
      </button>
      <div className="ov-split">
        <section className="ov-card">
          <button type="button" className="ov-card-link" onClick={() => onOpen("tasks")}>
            <h3>Action required</h3>
            <span aria-hidden="true">→</span>
          </button>
          {openTasks.length === 0 ? <p className="ov-empty">Nothing is waiting on this desk.</p> : openTasks.slice(0, 3).map((task) => (
            <button key={task.id} type="button" className="ov-row" onClick={() => onOpenTask(task.id)}>
              <span>
                <strong>{task.title}</strong>
                <small>{task.flight} · {task.gate}</small>
                <em>{task.status === "blocked" ? task.dependency || task.summary : task.summary}</em>
              </span>
              <span aria-hidden="true">→</span>
            </button>
          ))}
        </section>
        <section className="ov-card">
          <h3>Ground progress</h3>
          <ul className="ov-legend">
            {tasks.filter((task) => !task.manual).map((task) => (
              <li key={task.id}><i className={task.status === "completed" ? "is-ok" : "is-warn"} /> {task.title} <b>{task.status === "completed" ? "Done" : task.status === "blocked" ? "Blocked" : "Open"}</b></li>
            ))}
          </ul>
        </section>
      </div>
      <Activity state={state} role="station-ops" onOpen={() => onOpen("activity")} />
    </>
  );
}

function relevant(role: DemoRole, message: string, detail: string) {
  const text = `${message} ${detail}`;
  if (role === "customer-service") return /passenger|rebook|offer|message|draft|connection|gate change/i.test(text);
  if (role === "dispatch") return /schedule|gate|weather|delay|overlap|conflict|flight/i.test(text);
  return /task|gate|signage|ramp|relocat|brief|aircraft/i.test(text);
}

function FlightList({ flights, onOpen }: { flights: WatchFlight[]; onOpen: (id: "sw412" | "sw2847") => void }) {
  return (
    <section className="ov-card">
      <h3>Flights</h3>
      {flights.map((flight) => (
        <button key={flight.id} type="button" className="ov-row" onClick={() => onOpen(flight.id === "sw2847" ? "sw2847" : "sw412")}>
          <span>
            <strong>{flight.flight}</strong>
            <small>{flight.route}</small>
            <em>{flight.delayApplied ? `Now ${flight.currentEta}` : flight.currentEta} · {flight.status}</em>
          </span>
          <span aria-hidden="true">→</span>
        </button>
      ))}
    </section>
  );
}

function Activity({ state, role, onOpen }: { state: SimulationState; role: DemoRole; onOpen: () => void }) {
  const matched = state.activity.filter((event) => relevant(role, event.message, event.detail));
  const rows = (matched.length ? matched : state.activity).slice(0, 4);
  return (
    <section className="ov-card ov-activity">
      <div className="ov-line">
        <h3>Recent activity</h3>
        <button type="button" onClick={onOpen}>Latest updates</button>
      </div>
      {rows.length === 0 ? <p className="ov-empty">No activity is recorded.</p> : (
        <ul>
          {rows.map((event) => (
            <li key={event.id}>
              <button type="button" onClick={onOpen}>
                <strong>{event.message}</strong>
                <small>{event.detail}</small>
              </button>
              <time>{event.clock}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Stat({ n, label, tone, onClick }: { n: number; label: string; tone?: "warn" | "ok"; onClick: () => void }) {
  return (
    <button type="button" className={tone ? `ov-stat is-${tone}` : "ov-stat"} onClick={onClick}>
      <strong>{pad(n)}</strong>
      <span>{label}</span>
    </button>
  );
}

function Ring({ part, total }: { part: number; total: number }) {
  const radius = 42;
  const turn = 2 * Math.PI * radius;
  const fraction = total ? part / total : 0;
  return (
    <svg className="ov-ring" viewBox="0 0 120 120" role="img" aria-label={`${part} of ${total} protected`}>
      <circle cx="60" cy="60" r={radius} className="ov-ring-track" />
      <circle
        cx="60"
        cy="60"
        r={radius}
        className="ov-ring-value"
        strokeDasharray={`${turn * fraction} ${turn}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="58" textAnchor="middle">{total ? Math.round(fraction * 100) : 0}%</text>
      <text x="60" y="76" textAnchor="middle">Protected</text>
    </svg>
  );
}
