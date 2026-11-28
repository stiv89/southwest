import { useEffect, useMemo, useState } from "react";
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
  focusTaskId = null,
}: {
  state: SimulationState;
  role: DemoRole;
  onCompleteTask: (taskId: string) => void;
  onApproveGate: () => void;
  onRejectGate: () => void;
  onOpenFlight: (flightId: "sw412" | "sw2847") => void;
  onDesk: (body: Record<string, unknown>) => void;
  focusTaskId?: string | null;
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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!focusTaskId) return;
    setSelectedId(focusTaskId);
    const target = tasks.find((task) => task.id === focusTaskId);
    if (target?.status === "completed") setDoneOpen(true);
  }, [focusTaskId, tasks]);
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
  const activeTasks = visible.filter((task) => task.status !== "completed");
  const doneTasks = visible.filter((task) => task.status === "completed");
  const filterChips = [
    flight !== "all" ? { id: "flight", label: flight, clear: () => setFlight("all") } : null,
    gate !== "all" ? { id: "gate", label: gate, clear: () => setGate("all") } : null,
    department !== "all" ? { id: "department", label: department, clear: () => setDepartment("all") } : null,
    priority !== "all" ? { id: "priority", label: priority || "Priority not set", clear: () => setPriority("all") } : null,
  ].filter((chip): chip is { id: string; label: string; clear: () => void } => Boolean(chip));
  const progressPct = progress.total ? Math.round((progress.completed / progress.total) * 100) : 0;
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

  function confirmThen(key: string, run: () => void) {
    if (armed === key) {
      setArmed(null);
      run();
      return;
    }
    setArmed(key);
  }

  function selectTask(id: string) {
    setSelectedId(id);
    setMenuOpen(false);
    setArmed(null);
    setCreating(false);
  }

  const summary = desk?.analysis?.findings[0]?.text ?? "";
  const stale = Boolean(desk?.analysis && desk.analysis.revision !== state.revision);

  return (
    <section className="page-screen gt-screen" aria-labelledby="station-tasks-heading" data-testid="station-tasks">
      <header className="fw-head">
        <div>
          <h2 id="station-tasks-heading">Ground operations</h2>
          <p>MCI · Station Operations</p>
        </div>
        <button type="button" className="gt-new" onClick={() => { setCreating((value) => !value); setMenuOpen(false); }}>+ New task</button>
      </header>
      <div className="gt-metrics">
        {(["ready", "progress", "blocked", "completed"] as const).map((status) => (
          <button key={status} type="button" className={metric === status ? "is-on" : ""} aria-pressed={metric === status} onClick={() => setMetric(metric === status ? "all" : status)}>
            <span>{STATUS_LABEL[status]}</span>
            <strong>{pad(counts[status])}</strong>
          </button>
        ))}
      </div>
      <article className="gt-progress">
        <div>
          <strong>{state.gateConflict.detected ? "Gate reassignment" : "No open incident"}</strong>
          <span>{state.gateConflict.detected ? "SW 412 · Incident workflow" : "Tasks appear when the session records work."}</span>
        </div>
        <div className="gt-bar" aria-hidden="true"><i style={{ width: `${progressPct}%` }} /></div>
        <b>{progressPct}%</b>
        <span>{progress.completed} of {progress.total} tasks completed</span>
      </article>
      <div className="gt-split">
        <div className="gt-master">
          <div className="gt-search">
            <input aria-label="Search tasks" placeholder="Search tasks" value={query} onChange={(event) => setQuery(event.target.value)} />
            <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>Filters</button>
            <button type="button" aria-pressed={view === "list"} onClick={() => setView(view === "list" ? "board" : "list")}>{view === "list" ? "List" : "Kanban"}</button>
          </div>
          {filtersOpen ? (
            <div className="gt-popover">
              <label>Flight<select value={flight} onChange={(event) => setFlight(event.target.value)}><option value="all">All</option><option>SW 412</option><option>SW 2847</option></select></label>
              <label>Gate<select value={gate} onChange={(event) => setGate(event.target.value)}><option value="all">All</option><option>C14</option><option>C19</option></select></label>
              <label>Department<select value={department} onChange={(event) => setDepartment(event.target.value)}><option value="all">All</option>{DEPARTMENTS.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label>Priority<select value={priority} onChange={(event) => setPriority(event.target.value)}><option value="all">All</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option><option value="">Not set</option></select></label>
            </div>
          ) : null}
          {filterChips.length ? (
            <div className="gt-chips">
              {filterChips.map((chip) => <button key={chip.id} type="button" onClick={chip.clear}>{chip.label}</button>)}
            </div>
          ) : null}
          {creating ? (
            <form className="gt-create" onSubmit={(event) => { event.preventDefault(); if (!draft.title.trim()) return; onDesk({ action: "create", actor: ROLE_LABEL[role], ...draft }); setCreating(false); setDraft({ ...draft, title: "" }); }}>
              <input aria-label="Task title" placeholder="Task title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
              <select aria-label="Task flight" value={draft.flight} onChange={(event) => setDraft({ ...draft, flight: event.target.value })}><option value="">No flight</option><option>SW 412</option><option>SW 2847</option></select>
              <input aria-label="Task gate" placeholder="Gate" value={draft.gate} onChange={(event) => setDraft({ ...draft, gate: event.target.value })} />
              <select aria-label="Task department" value={draft.department} onChange={(event) => setDraft({ ...draft, department: event.target.value })}>{DEPARTMENTS.map((item) => <option key={item}>{item}</option>)}</select>
              <button type="submit" disabled={!draft.title.trim()}>Create</button>
            </form>
          ) : null}
        {view === "list" ? (
          <>
            <p className="gt-group">Active · {activeTasks.length}</p>
            <ul className="gt-list">
              {activeTasks.length === 0 ? <li className="wx-source">No active tasks in this view.</li> : activeTasks.map((task) => (
                <li key={task.id}>
                  <button type="button" className={task.id === selected?.id ? "is-on" : ""} onClick={() => selectTask(task.id)}>
                    <i className={`gt-dot is-${task.status}`} />
                    <strong>{task.title}</strong>
                    <span>{task.flight || "No flight"} · {task.gate || "No gate"}</span>
                    <em>{STATUS_LABEL[task.status]}</em>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="gt-group" aria-expanded={doneOpen} onClick={() => setDoneOpen((open) => !open)}>Completed · {doneTasks.length}</button>
            {doneOpen ? (
              <ul className="gt-list">
                {doneTasks.map((task) => (
                  <li key={task.id}>
                    <button type="button" className={task.id === selected?.id ? "is-on" : ""} onClick={() => selectTask(task.id)}>
                      <i className="gt-dot is-completed" />
                      <strong>{task.title}</strong>
                      <span>{task.flight || "No flight"} · {task.gate || "No gate"}</span>
                      <em>Completed</em>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <div className="gt-board">
            {(["ready", "progress", "blocked", "completed"] as const).map((status) => (
              <section key={status}>
                <h3>{STATUS_LABEL[status]}</h3>
                {visible.filter((task) => task.status === status).map((task) => (
                  <button key={task.id} type="button" className={task.id === selected?.id ? "is-on" : ""} onClick={() => selectTask(task.id)}>
                    <strong>{task.title}</strong>
                    <span>{task.flight || "No flight"}</span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        )}
        </div>
        {selected ? (
          <article className="gt-detail">
            <header className="gt-detail-head">
              <div>
                <p>{selected.code} · {STATUS_LABEL[selected.status]}</p>
                <h3>{selected.title}</h3>
                <p>
                  {selected.flightId ? <button type="button" onClick={() => onOpenFlight(selected.flightId as "sw412" | "sw2847")}>{selected.flight}</button> : "No flight"}
                  <span>{selected.gate || "No gate"}</span>
                  <span>{selected.department}</span>
                </p>
              </div>
              <div className="gt-menu">
                <button type="button" aria-expanded={menuOpen} aria-label="More actions" onClick={() => setMenuOpen((open) => !open)}>More</button>
                {menuOpen ? (
                  <div role="menu">
                    <button type="button" onClick={() => { setMenuOpen(false); requestSupport(selected); }}>Request support</button>
                    {selected.status === "ready" && selected.kind !== "relocation" ? <button type="button" onClick={() => { setMenuOpen(false); send("start"); }}>Start task</button> : null}
                    {selected.manual && selected.status !== "completed" ? <button type="button" disabled={Boolean(desk?.blocker)} onClick={() => { setMenuOpen(false); confirmThen("close", () => send("close")); }}>Close desk task</button> : null}
                    {desk?.blocker ? <button type="button" onClick={() => { setMenuOpen(false); send("unblock"); }}>Clear blocker</button> : null}
                  </div>
                ) : null}
              </div>
            </header>
            <p className="gt-lead">{selected.summary}</p>
            {selected.dependency ? <p className="gt-note">{selected.dependency}</p> : null}
            {selected.kind === "signage" && departure ? (
              <div className="gt-fids" aria-label="Flight information display preview">
                <p className="gt-fids-kicker">Departures · MCI</p>
                <div className="gt-fids-row">
                  <div><span>City</span><strong>{departure.route.split("→")[1]?.trim() || departure.route}</strong><em>Southwest · {departure.flight}</em></div>
                  <div><span>Gate</span><strong>{state.gateConflict.approved ? state.gateConflict.toGate : departure.gate}</strong></div>
                  <div><span>Time</span><strong>{departure.currentEta}</strong></div>
                </div>
                <p>{state.gateConflict.approved ? `Gate changed · ${state.gateConflict.fromGate} → ${state.gateConflict.toGate}` : "Display still follows the current gate."}</p>
                <p>Aircraft remains physically at {state.gateConflict.fromGate}.</p>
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
            <div className="gt-primary">
              {selected.kind === "signage" ? (
                <button type="button" className="ac-primary" disabled={Boolean(stationBlock) || !state.gateConflict.approved || signageDone} onClick={() => confirmThen("signage", () => onCompleteTask("signage"))}>{armed === "signage" ? "Confirm publish" : "Publish display update"}</button>
              ) : null}
              {selected.kind === "ramp" ? (
                <button type="button" className="ac-primary" disabled={Boolean(stationBlock) || !rampReady} onClick={() => confirmThen("ramp", () => onCompleteTask("ramp"))}>{armed === "ramp" ? "Yes, record briefing" : "Confirm briefing"}</button>
              ) : null}
              {selected.kind === "gate" && selected.status === "ready" ? (
                <button type="button" className="ac-primary" disabled={Boolean(gateBlock)} onClick={() => confirmThen("approve", onApproveGate)}>{armed === "approve" ? "Confirm gate move" : "Approve gate"}</button>
              ) : null}
              {selected.kind === "relocation" ? <button type="button" className="ac-primary" disabled>Confirm movement</button> : null}
              {selected.manual && selected.status !== "completed" ? (
                <button type="button" className="ac-primary" disabled={Boolean(desk?.blocker)} onClick={() => confirmThen("close", () => send("close"))}>{armed === "close" ? "Confirm close" : "Close desk task"}</button>
              ) : null}
            </div>
            {stationBlock && (selected.kind === "signage" || selected.kind === "ramp") ? <p className="gt-note">{stationBlock}</p> : null}
            {gateBlock && selected.kind === "gate" && selected.status === "ready" ? <p className="gt-note">{gateBlock}</p> : null}
            {selected.kind === "ramp" && !rampReady && selected.status !== "completed" ? <p className="gt-note">{checks.length} of 3 checks recorded. They do not verify equipment.</p> : null}
            {selected.kind === "gate" && selected.status === "ready" ? <button type="button" className="ac-quiet" disabled={Boolean(gateBlock)} onClick={() => confirmThen("reject", onRejectGate)}>{armed === "reject" ? "Confirm reject" : "Reject gate"}</button> : null}
            <details className="gt-fold">
              <summary>Task details</summary>
              <div className="gt-tools">
                <label>Assign<select value={selected.department} onChange={(event) => send("assign", { assignee: event.target.value })}>{DEPARTMENTS.map((item) => <option key={item}>{item}</option>)}</select></label>
                <label>Priority<select value={selected.priority} onChange={(event) => send("priority", { priority: event.target.value })}><option value="">Not set</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label>
                <input aria-label="Deadline" placeholder="Deadline" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
                <button type="button" disabled={!deadline.trim()} onClick={() => { send("deadline", { deadline }); setDeadline(""); }}>Set deadline</button>
              </div>
              {selected.deadline ? <p className="gt-note">Deadline {selected.deadline}</p> : null}
              {selected.manual && selected.status !== "completed" ? (
                <div className="gt-tools">
                  <input aria-label="Edit title" placeholder="Edit title" value={editTitle} onChange={(event) => setEditTitle(event.target.value)} />
                  <button type="button" disabled={!editTitle.trim()} onClick={() => { send("edit", { title: editTitle }); setEditTitle(""); }}>Save title</button>
                </div>
              ) : null}
            </details>
            <details className="gt-fold">
              <summary>Agent assistance</summary>
              {summary ? <p>{summary}</p> : <p className="gt-note">No reading yet. Support reads this session and does not complete the task.</p>}
              {stale ? <p className="gt-note">This reading is older than the current session.</p> : null}
              {desk?.analysis && desk.analysis.findings.length > 1 ? (
                <ul className="ac-findings">{desk.analysis.findings.slice(1).map((finding) => <li key={finding.agent}><span>{finding.agent}</span><p>{finding.text}</p></li>)}</ul>
              ) : null}
              <button type="button" className="ac-quiet" onClick={() => requestSupport(selected)}>{stale ? "Refresh reading" : "Request support"}</button>
            </details>
            <details className="gt-fold">
              <summary>Activity and evidence</summary>
              <div className="gt-tools">
                <input aria-label="Task note" placeholder="Note or evidence" value={note} onChange={(event) => setNote(event.target.value)} />
                <button type="button" disabled={!note.trim()} onClick={() => { send("note", { text: note }); setNote(""); }}>Add note</button>
                <button type="button" disabled={!note.trim()} onClick={() => { send("evidence", { text: note }); setNote(""); }}>Record evidence</button>
                <input aria-label="Blocker" placeholder="Blocker" value={blocker} onChange={(event) => setBlocker(event.target.value)} />
                <button type="button" disabled={!blocker.trim() || Boolean(desk?.blocker) || selected.status === "completed" || selected.kind === "relocation"} onClick={() => { send("block", { text: blocker }); setBlocker(""); }}>Report blocker</button>
              </div>
              <ol className="ac-history">
                {(desk?.notes ?? []).map((item) => <li key={item.id}><strong>{item.kind === "evidence" ? "Evidence" : "Note"} · {item.clock || ""}</strong><p>{item.text}</p></li>)}
                {state.activity.filter((event) => event.detail.includes(selected.id) || event.detail.includes(selected.title)).slice(0, 6).map((event) => (
                  <li key={event.id}><strong>{event.message} · {event.clock || ""}</strong><p>{event.detail}</p></li>
                ))}
              </ol>
            </details>
          </article>
        ) : <p className="gt-note">Select a task.</p>}
      </div>
      <p className="gt-note">Classroom simulation. Not for live airline operations.</p>
    </section>
  );
}
