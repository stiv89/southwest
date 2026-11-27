import { useMemo, useRef, useState } from "react";
import { AGENT_ROSTER } from "../lib/agent-roster";
import type { SimulationActivityEvent, SimulationState } from "../lib/simulation/types";
import type { DemoSnapshot } from "../types/contracts";
import { InspectAgents } from "./InspectAgents";

type AttentionId = "gate-c14" | "pax-missed";
type Metric = "all" | "attention" | "progress" | "resolved";

interface LogRow {
  id: string;
  title: string;
  detail: string;
  source: string;
  time: string;
  flight: string;
  action: string;
  incident: string;
  outcome: "open" | "closed" | "recorded";
}

const CLAIM_MESSAGES = new Set(["Boarding pass claimed", "Passenger joined mobile demo"]);

const CLOSURE = new Set([
  "Gate change approved",
  "Passenger update published",
  "Station Ops completed task",
  "Proposal rejected",
  "Passenger accepted rebooking",
  "Weather notice filed",
]);

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function flightsIn(text: string) {
  const hits = ["SW 2847", "SW 412"].filter((flight) => text.includes(flight));
  return hits.join(" · ");
}

function classify(event: SimulationActivityEvent, state: SimulationState): Pick<LogRow, "action" | "incident" | "outcome"> {
  const message = event.message;
  if (CLOSURE.has(message)) {
    return {
      action: message.includes("Weather") ? "weather" : message.includes("Passenger") || message.includes("rebooking") ? "passenger" : "decision",
      incident: message.includes("Weather") ? "weather" : "gate-c14",
      outcome: "closed",
    };
  }
  if (message === "Gate conflict opened") {
    const open = state.gateConflict.detected && !state.gateConflict.approved && !state.gateConflict.rejected;
    return { action: "decision", incident: "gate-c14", outcome: open ? "open" : "recorded" };
  }
  if (message === "Connections marked at risk") {
    const waiting = state.passengers.some((passenger) => passenger.connection?.missed && !passenger.offerStatus);
    return { action: "passenger", incident: "passenger", outcome: waiting ? "open" : "recorded" };
  }
  if (message.startsWith("Weather") || message.includes("weather")) return { action: "weather", incident: "weather", outcome: "recorded" };
  if (message.startsWith("Alert") || message.startsWith("Department")) return { action: "alert", incident: "desk", outcome: "recorded" };
  if (CLAIM_MESSAGES.has(message)) return { action: "passenger", incident: "passenger", outcome: "recorded" };
  return { action: "session", incident: "desk", outcome: "recorded" };
}

function buildLog(events: SimulationActivityEvent[], state: SimulationState): LogRow[] {
  return events.map((event, index) => {
    const text = `${event.message} ${event.detail}`;
    const kind = classify(event, state);
    return {
      id: event.id || `event-${index}`,
      title: event.message,
      detail: event.detail,
      source: event.actor || "System",
      time: event.clock || "",
      flight: flightsIn(text),
      ...kind,
    };
  });
}

export function SimulationActivity({
  events,
  state,
  snapshot,
  onReviewRecommendation,
  onOpenAlerts,
  onRetry,
}: {
  events: SimulationActivityEvent[];
  state: SimulationState;
  snapshot: DemoSnapshot;
  onReviewRecommendation: () => void;
  onOpenAlerts: () => void;
  onRetry: () => void;
}) {
  const [view, setView] = useState<"operations" | "inspect">("operations");
  const [open, setOpen] = useState<AttentionId | null>(null);
  const [metric, setMetric] = useState<Metric>("all");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const [flight, setFlight] = useState("all");
  const [action, setAction] = useState("all");
  const [incident, setIncident] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const scrollRef = useRef(0);
  const conflict = state.gateConflict;
  const inbound = state.flights.find((item) => item.id === "sw2847");
  const departure = state.flights.find((item) => item.id === "sw412");
  const awaitingGate = conflict.detected && !conflict.approved && !conflict.rejected;
  const missed = state.passengers.filter((passenger) => passenger.connection?.missed && !passenger.offerStatus);
  const attentionCount = (awaitingGate ? 1 : 0) + missed.length;
  const inProgress =
    state.stationTasks.filter((task) => task.status === "open").length +
    (conflict.approved ? 1 : 0) +
    state.passengers.filter((passenger) => passenger.offerStatus === "offered").length +
    (snapshot.phase === "running" ? 1 : 0);
  const resolved = events.filter((event) => CLOSURE.has(event.message)).length;
  const log = useMemo(() => buildLog(events, state), [events, state]);
  const sources = [...new Set(log.map((row) => row.source))];
  const visible = log.filter((row) => {
    if (metric === "attention" && row.outcome !== "open") return false;
    if (metric === "resolved" && row.outcome !== "closed") return false;
    if (metric === "progress" && row.outcome === "closed") return false;
    if (source !== "all" && row.source !== source) return false;
    if (flight !== "all" && !row.flight.includes(flight)) return false;
    if (action !== "all" && row.action !== action) return false;
    if (incident !== "all" && row.incident !== incident) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${row.title} ${row.detail} ${row.source} ${row.flight}`.toLowerCase().includes(needle);
  });
  const selected = visible.find((row) => row.id === selectedId) ?? null;

  function toggleMetric(next: Metric) {
    setMetric((current) => (current === next ? "all" : next));
  }

  function openInspect() {
    scrollRef.current = document.querySelector(".app-main")?.scrollTop ?? 0;
    setView("inspect");
  }

  function back() {
    setView("operations");
    window.setTimeout(() => document.querySelector(".app-main")?.scrollTo(0, scrollRef.current), 0);
  }

  function exportLog() {
    const header = ["Event", "Detail", "Source", "Flight", "Time", "Outcome"];
    const lines = [header.join(","), ...visible.map((row) => [row.title, row.detail, row.source, row.flight, row.time, row.outcome].map((cell) => `"${cell.replaceAll('"', '""')}"`).join(","))];
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "operations-activity.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  if (view === "inspect") {
    return <InspectAgents snapshot={snapshot} onBack={back} onOpenAlerts={onOpenAlerts} onRetry={onRetry} />;
  }

  return (
    <section className="page-screen oa-screen" aria-labelledby="operations-activity-heading" data-testid="operations-activity">
      <header className="fw-head">
        <div>
          <h2 id="operations-activity-heading">Operations Activity</h2>
          <p>Monitor decisions and operational events</p>
        </div>
        <span className="oa-live"><i /> Live</span>
      </header>
      <div className="ac-kpis">
        <button type="button" className={metric === "attention" ? "ac-kpi is-on" : "ac-kpi"} aria-pressed={metric === "attention"} onClick={() => toggleMetric("attention")}>
          <strong data-testid="ops-attention-count">{pad(attentionCount)}</strong><span>Requires attention</span>
        </button>
        <button type="button" className={metric === "progress" ? "ac-kpi is-on" : "ac-kpi"} aria-pressed={metric === "progress"} onClick={() => toggleMetric("progress")}>
          <strong data-testid="ops-progress-count">{pad(inProgress)}</strong><span>In progress</span>
        </button>
        <button type="button" className={metric === "resolved" ? "ac-kpi is-resolved is-on" : "ac-kpi is-resolved"} aria-pressed={metric === "resolved"} onClick={() => toggleMetric("resolved")}>
          <strong data-testid="ops-resolved-count">{pad(resolved)}</strong><span>Resolved today</span>
        </button>
      </div>
      <article className="oa-card">
        <h3>Requires your attention</h3>
        {attentionCount === 0 ? (
          <div data-testid="attention-clear">
            <strong>You're all caught up</strong>
            <p>No decisions currently require your attention.</p>
          </div>
        ) : (
          <div className="oa-attention" data-testid="incident-activity">
            {awaitingGate ? (
              <div data-testid="attention-gate">
                <strong>Gate conflict · C14</strong>
                <p>{inbound?.flight ?? "SW 2847"} overlaps {departure?.flight ?? "SW 412"} at C14. Station Ops still has to approve or reject C19.</p>
                <button type="button" data-testid="review-recommendation" onClick={onReviewRecommendation}>Review recommendation</button>
                <button type="button" data-testid="view-incident" onClick={() => setOpen(open === "gate-c14" ? null : "gate-c14")}>{open === "gate-c14" ? "Hide" : "View incident"}</button>
                {open === "gate-c14" ? <p>{conflict.reason}</p> : null}
              </div>
            ) : null}
            {missed.map((passenger) => (
              <div key={passenger.id} data-testid="attention-message">
                <strong>Missed connection · {passenger.name}</strong>
                <p>{passenger.connection?.flight} is missed. Customer Service can send the loaded offer.</p>
                <button type="button" onClick={onOpenAlerts}>Open in Alerts</button>
              </div>
            ))}
          </div>
        )}
      </article>
      <article className="oa-card">
        <header className="oa-log-head">
          <h3>Activity log</h3>
          <button type="button" onClick={exportLog}>Export</button>
        </header>
        <div className="oa-filters">
          <input value={query} aria-label="Search activity" placeholder="Search events" onChange={(event) => setQuery(event.target.value)} />
          <label>Source<select value={source} onChange={(event) => setSource(event.target.value)}><option value="all">All</option>{sources.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label>Flight<select value={flight} onChange={(event) => setFlight(event.target.value)}><option value="all">All</option><option>SW 412</option><option>SW 2847</option></select></label>
          <label>Action<select value={action} onChange={(event) => setAction(event.target.value)}><option value="all">All</option><option value="decision">Decision</option><option value="passenger">Passenger</option><option value="weather">Weather</option><option value="alert">Alert</option><option value="session">Session</option></select></label>
          <label>Incident<select value={incident} onChange={(event) => setIncident(event.target.value)}><option value="all">All</option><option value="gate-c14">Gate</option><option value="passenger">Passenger</option><option value="weather">Weather</option><option value="desk">Desk</option></select></label>
        </div>
        <table className="oa-table" data-testid="automated-activity">
          <thead>
            <tr><th>Event</th><th>Source</th><th>Flight</th><th>Time</th></tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={4}>No events in this session match the filter.</td></tr>
            ) : visible.map((row) => (
              <tr key={row.id} className={row.id === selectedId ? "is-on" : ""} onClick={() => setSelectedId(row.id === selectedId ? null : row.id)}>
                <td>{row.title}</td>
                <td>{row.source}</td>
                <td>{row.flight || "—"}</td>
                <td>{row.time || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {selected ? <p className="oa-detail">{selected.detail || "No further detail was recorded."} · {selected.outcome}</p> : null}
      </article>
      <footer className="oa-workforce">
        <div>
          <strong>Agent workforce</strong>
          <span>{AGENT_ROSTER.length} agents · Monitor execution and coordination</span>
        </div>
        <button type="button" data-testid="inspect-agents" onClick={openInspect}>Inspect agents</button>
      </footer>
    </section>
  );
}
