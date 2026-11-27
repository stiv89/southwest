import { useMemo, useState } from "react";
import { buildGroundTasks, incidentProgress, type GroundTask, type TaskKind, type TaskStatus } from "../../lib/simulation/task-center";
import type { SimulationState } from "../../lib/simulation/types";
import { ROLE_LABEL, type DemoRole } from "../../lib/shared-case";
import { reviewOperationalAlert } from "../../orchestration/orchestrator";

const DEPARTMENTS = ["Dispatch", "Station Ops", "Customer Service"] as const;
const STATUS_LABEL: Record<TaskStatus, string> = {
  ready: "Ready",
  progress: "In progress",
  blocked: "Blocked",
  completed: "Completed",
};
const SPECIALIST: Record<TaskKind, "Aircraft & Route Planning" | "Customer Service" | "Scheduling" | "Communications"> = {
  monitor: "Aircraft & Route Planning",
  gate: "Aircraft & Route Planning",
  signage: "Communications",
  ramp: "Scheduling",
  relocation: "Aircraft & Route Planning",
  manual: "Scheduling",
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function roleBlock(role: DemoRole, action: "gate" | "station") {
  if (action === "gate" && role !== "station-ops") return "Station Ops approves or rejects the gate.";
  if (action === "station" && role !== "station-ops") return "Station Ops confirms signage and the ramp.";
  return null;
}

export function StationTasks({
  state,
  role,
  onCompleteTask,
  onApproveGate,
  onRejectGate,
  onOpenFlight,
  onDesk,
}: {
  state: SimulationState;
  role: DemoRole;
  onCompleteTask: (taskId: string) => void;
  onApproveGate: () => void;
  onRejectGate: () => void;
  onOpenFlight: (flightId: "sw412" | "sw2847") => void;
  onDesk: (body: Record<string, unknown>) => void;
}) {
  const tasks = useMemo(() => buildGroundTasks(state), [state]);
  const progress = incidentProgress(tasks);
  const [selectedId, setSelectedId] = useState("signage");
  const [view, setView] = useState<"list" | "board">("list");
  const [metric, setMetric] = useState<TaskStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [flight, setFlight] = useState("all");
  const [gate, setGate] = useState("all");
  const [department, setDepartment] = useState("all");
  const [priority, setPriority] = useState("all");
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ title: "", flight: "SW 412", gate: "C19", department: "Station Ops" });
  const [note, setNote] = useState("");
  const [blocker, setBlocker] = useState("");
  const [deadline, setDeadline] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const selected = tasks.find((task) => task.id === selectedId) ?? tasks[0];
  const desk = selected ? state.taskDesk?.[selected.id] : undefined;
  const counts = {
    ready: tasks.filter((task) => task.status === "ready").length,
    progress: tasks.filter((task) => task.status === "progress").length,
    blocked: tasks.filter((task) => task.status === "blocked").length,
    completed: tasks.filter((task) => task.status === "completed").length,
  };
  const visible = tasks.filter((task) => {
    if (metric !== "all" && task.status !== metric) return false;
    if (flight !== "all" && task.flight !== flight) return false;
    if (gate !== "all" && !task.gate.includes(gate)) return false;
    if (department !== "all" && task.department !== department) return false;
    if (priority !== "all" && task.priority !== priority) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${task.title} ${task.code} ${task.flight} ${task.gate} ${task.department}`.toLowerCase().includes(needle);
  });
  const stationBlock = roleBlock(role, "station");
  const gateBlock = roleBlock(role, "gate");
  const departure = state.flights.find((item) => item.id === "sw412");
  const checks = desk?.checks ?? [];
  const signageDone = selected?.kind === "signage" && selected.status === "completed";
  const rampReady = checks.length === 3 && state.gateConflict.detected && selected?.status !== "completed";

  function send(action: string, extra: Record<string, unknown> = {}) {
    if (!selected && action !== "create") return;
    onDesk({ taskId: selected?.id, action, actor: ROLE_LABEL[role], ...extra });
  }

  function requestSupport(task: GroundTask) {
    const reading = reviewOperationalAlert({
      title: task.title,
      specialist: task.kind === "manual" ? (task.department === "Customer Service" ? "Customer Service" : SPECIALIST.manual) : SPECIALIST[task.kind],
      facts: [task.summary, task.dependency, task.flight, task.gate].filter(Boolean),
      close: task.kind === "relocation"
        ? "This task stays blocked. The session cannot confirm that the aircraft left C14."
        : task.kind === "manual"
          ? "This desk task does not change a gate or an aircraft."
          : "This reading does not complete the task.",
    });
    onDesk({ taskId: task.id, action: "analyze", actor: ROLE_LABEL[role], findings: reading.findings });
  }

  return (
    <section className="page-screen gt-screen" aria-labelledby="station-tasks-heading" data-testid="station-tasks">
      <header className="fw-head">
        <div>
          <h2 id="station-tasks-heading">Ground operations tasks</h2>
          <p>MCI · Station Operations</p>
        </div>
        <button type="button" onClick={() => setCreating((value) => !value)}>New task</button>
      </header>
      <div className="ac-kpis">
        {(["ready", "progress", "blocked", "completed"] as const).map((status) => (
          <button key={status} type="button" className={metric === status ? "ac-kpi is-on" : "ac-kpi"} aria-pressed={metric === status} onClick={() => setMetric(metric === status ? "all" : status)}>
            <strong>{pad(counts[status])}</strong>
            <span>{STATUS_LABEL[status]}</span>
          </button>
        ))}
      </div>
      <article className="oa-card">
        <h3>Task progress</h3>
        <p>{progress.completed} of {progress.total} completed</p>
        <p className="wx-source">{state.gateConflict.detected ? "SW 412 · Gate reassignment incident" : "No gate incident is open."}</p>
      </article>
      {creating ? (
        <form className="oa-card gt-create" onSubmit={(event) => { event.preventDefault(); onDesk({ action: "create", actor: ROLE_LABEL[role], ...draft }); setCreating(false); setDraft({ ...draft, title: "" }); }}>
          <input aria-label="Task title" placeholder="Task title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          <select aria-label="Task flight" value={draft.flight} onChange={(event) => setDraft({ ...draft, flight: event.target.value })}>
            <option value="">No flight</option>
            <option>SW 412</option>
            <option>SW 2847</option>
          </select>
          <input aria-label="Task gate" placeholder="Gate" value={draft.gate} onChange={(event) => setDraft({ ...draft, gate: event.target.value })} />
          <select aria-label="Task department" value={draft.department} onChange={(event) => setDraft({ ...draft, department: event.target.value })}>
            {DEPARTMENTS.map((item) => <option key={item}>{item}</option>)}
          </select>
          <button type="submit" disabled={!draft.title.trim()}>Create task</button>
        </form>
      ) : null}
      <div className="oa-filters">
        <input aria-label="Search tasks" placeholder="Search tasks" value={query} onChange={(event) => setQuery(event.target.value)} />
        <label>Flight<select value={flight} onChange={(event) => setFlight(event.target.value)}><option value="all">All</option><option>SW 412</option><option>SW 2847</option></select></label>
        <label>Gate<select value={gate} onChange={(event) => setGate(event.target.value)}><option value="all">All</option><option>C14</option><option>C19</option></select></label>
        <label>Department<select value={department} onChange={(event) => setDepartment(event.target.value)}><option value="all">All</option>{DEPARTMENTS.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Priority<select value={priority} onChange={(event) => setPriority(event.target.value)}><option value="all">All</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option><option value="">Not set</option></select></label>
        <div className="ac-tabs">
          <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
          <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>Kanban</button>
        </div>
      </div>
      <div className="gt-split">
        {view === "list" ? (
          <ul className="gt-list">
            {visible.length === 0 ? <li className="wx-source">No tasks match this view.</li> : visible.map((task) => (
              <li key={task.id}>
                <button type="button" className={task.id === selected?.id ? "is-on" : ""} onClick={() => setSelectedId(task.id)}>
                  <strong>{task.title}</strong>
                  <span>{task.flight || "No flight"} · {task.gate || "No gate"} · {task.department}</span>
                  <em>{STATUS_LABEL[task.status]} · {task.priority ? `${task.priority} priority` : "Priority not set"}</em>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="gt-board">
            {(["ready", "progress", "blocked", "completed"] as const).map((status) => (
              <section key={status}>
                <h3>{STATUS_LABEL[status]}</h3>
                {visible.filter((task) => task.status === status).map((task) => (
                  <button key={task.id} type="button" className={task.id === selected?.id ? "is-on" : ""} onClick={() => setSelectedId(task.id)}>
                    <strong>{task.title}</strong>
                    <span>{task.flight || "No flight"}</span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        )}
        {selected ? (
          <article className="ia-inspector">
            <header>
              <div>
                <p className="wx-source">{selected.code}</p>
                <h3>{selected.title}</h3>
              </div>
              <span className={`ac-life is-${selected.status === "completed" ? "complete" : selected.status === "blocked" ? "error" : selected.status === "progress" ? "running" : "idle"}`}>{STATUS_LABEL[selected.status]}</span>
            </header>
            <dl className="ac-facts">
              <div><dt>Flight</dt><dd>{selected.flightId ? <button type="button" onClick={() => onOpenFlight(selected.flightId as "sw412" | "sw2847")}>{selected.flight}</button> : "No flight"}</dd></div>
              <div><dt>Location</dt><dd>{selected.gate || "No gate"}</dd></div>
              <div><dt>Priority</dt><dd>{selected.priority || "Not set"}</dd></div>
              <div><dt>Deadline</dt><dd>{selected.deadline || "Not set"}</dd></div>
              <div><dt>Responsible department</dt><dd>{selected.department}</dd></div>
            </dl>
            <p>{selected.summary}</p>
            {selected.dependency ? <p className="wx-source">{selected.dependency}</p> : null}
            {selected.kind === "signage" && departure ? (
              <div className="gt-fids" aria-label="Flight information display preview">
                <p>DEPARTURES · MCI</p>
                <strong>{departure.route.split("→")[1]?.trim() || departure.route}</strong>
                <span>Southwest · {departure.flight}</span>
                <p>GATE</p>
                <strong>{state.gateConflict.approved ? state.gateConflict.toGate : departure.gate}</strong>
                <span>{departure.currentEta}</span>
                {state.gateConflict.approved ? <p>GATE CHANGED · previous <s>{state.gateConflict.fromGate}</s> {state.gateConflict.toGate}</p> : <p>Display still follows the current gate.</p>}
                <p className="wx-source">The aircraft remains physically on {state.gateConflict.fromGate}.</p>
              </div>
            ) : null}
            {selected.kind === "ramp" ? (
              <ul className="ac-check">
                {[
                  ["destination", "Destination gate readiness confirmed"],
                  ["crew", "Ground crew briefing acknowledged"],
                  ["equipment-reminder", "Equipment reminder included"],
                ].map(([id, label]) => (
                  <li key={id} className={checks.includes(id) ? "is-done" : ""}>
                    <button type="button" disabled={checks.includes(id) || selected.status === "completed"} onClick={() => send("check", { check: id })}>{label}</button>
                  </li>
                ))}
              </ul>
            ) : null}
            {selected.kind === "ramp" ? <p className="wx-source">{checks.length} of 3 confirmations. These record the briefing. They do not verify equipment.</p> : null}
            {selected.kind === "relocation" ? (
              <div className="ac-gates">
                <div><span>Physical stand</span><strong>{state.gateConflict.fromGate}</strong></div>
                <div><span>Assigned gate</span><strong>{state.gateConflict.toGate}</strong></div>
              </div>
            ) : null}
            <div className="ac-actions">
              {selected.kind === "signage" ? (
                <button type="button" disabled={Boolean(stationBlock) || !state.gateConflict.approved || signageDone} title={stationBlock || undefined} onClick={() => onCompleteTask("signage")}>Publish display update</button>
              ) : null}
              {selected.kind === "ramp" ? (
                <button type="button" disabled={Boolean(stationBlock) || !rampReady} title={stationBlock || (!rampReady ? "Record the three briefing checks first." : undefined)} onClick={() => onCompleteTask("ramp")}>Confirm briefing</button>
              ) : null}
              {selected.kind === "gate" && selected.status === "ready" ? (
                <>
                  <button type="button" disabled={Boolean(gateBlock)} title={gateBlock || undefined} onClick={onApproveGate}>Approve gate</button>
                  <button type="button" disabled={Boolean(gateBlock)} title={gateBlock || undefined} onClick={onRejectGate}>Reject gate</button>
                </>
              ) : null}
              {selected.kind === "relocation" ? <button type="button" disabled title="The session cannot confirm that the aircraft left C14.">Confirm movement</button> : null}
              {selected.status === "ready" && selected.kind !== "relocation" ? <button type="button" onClick={() => send("start")}>Start task</button> : null}
              {selected.manual && selected.status !== "completed" ? <button type="button" disabled={Boolean(desk?.blocker)} onClick={() => send("close")}>Close desk task</button> : null}
              <button type="button" onClick={() => requestSupport(selected)}>Request support</button>
            </div>
            {stationBlock && (selected.kind === "signage" || selected.kind === "ramp") ? <p className="wx-source">{stationBlock}</p> : null}
            {gateBlock && selected.kind === "gate" && selected.status === "ready" ? <p className="wx-source">{gateBlock}</p> : null}
            <div className="gt-tools">
              <label>Assign<select value={selected.department} onChange={(event) => send("assign", { assignee: event.target.value })}>{DEPARTMENTS.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label>Priority<select value={selected.priority} onChange={(event) => send("priority", { priority: event.target.value })}><option value="">Not set</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label>
              <input aria-label="Deadline" placeholder="Deadline" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
              <button type="button" disabled={!deadline.trim()} onClick={() => { send("deadline", { deadline }); setDeadline(""); }}>Set deadline</button>
            </div>
            {selected.manual && selected.status !== "completed" ? (
              <div className="gt-tools">
                <input aria-label="Edit title" placeholder="Edit title" value={editTitle} onChange={(event) => setEditTitle(event.target.value)} />
                <button type="button" disabled={!editTitle.trim()} onClick={() => { send("edit", { title: editTitle }); setEditTitle(""); }}>Save title</button>
              </div>
            ) : null}
            <div className="gt-tools">
              <input aria-label="Task note" placeholder="Operational note" value={note} onChange={(event) => setNote(event.target.value)} />
              <button type="button" disabled={!note.trim()} onClick={() => { send("note", { text: note }); setNote(""); }}>Add note</button>
              <button type="button" disabled={!note.trim()} onClick={() => { send("evidence", { text: note }); setNote(""); }}>Record evidence</button>
            </div>
            <div className="gt-tools">
              <input aria-label="Blocker" placeholder="Blocker" value={blocker} onChange={(event) => setBlocker(event.target.value)} />
              <button type="button" disabled={!blocker.trim() || Boolean(desk?.blocker) || selected.status === "completed" || selected.kind === "relocation"} onClick={() => { send("block", { text: blocker }); setBlocker(""); }}>Report blocker</button>
              {desk?.blocker ? <button type="button" onClick={() => send("unblock")}>Clear blocker</button> : null}
            </div>
            <h4>Agent assistance</h4>
            {desk?.analysis ? (
              <ul className="ac-findings">
                {desk.analysis.findings.map((finding) => <li key={finding.agent}><span>{finding.agent}</span><p>{finding.text}</p></li>)}
              </ul>
            ) : <p className="wx-source">No reading yet. Request support reads this session. It does not complete the task.</p>}
            {desk?.analysis && desk.analysis.revision !== state.revision ? <p className="wx-source">This reading is older than the current session.</p> : null}
            <h4>History</h4>
            <ol className="ac-history">
              {(desk?.notes ?? []).map((item) => <li key={item.id}><strong>{item.kind === "evidence" ? "Evidence" : "Note"} · {item.clock || ""}</strong><p>{item.text}</p></li>)}
              {state.activity.filter((event) => event.detail.includes(selected.id) || event.detail.includes(selected.title)).slice(0, 6).map((event) => (
                <li key={event.id}><strong>{event.message} · {event.clock || ""}</strong><p>{event.detail}</p></li>
              ))}
            </ol>
          </article>
        ) : <p>Select a task.</p>}
      </div>
    </section>
  );
}
