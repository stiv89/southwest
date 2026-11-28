import { useEffect, useMemo, useState } from "react";
import { buildOperationalAlerts, presentedLifecycle, type AlertCategory, type AlertLifecycle, type OperationalAlert } from "../../lib/simulation/alert-center";
import type { AlertDeskRecord, SimulationState } from "../../lib/simulation/types";
import { ROLE_LABEL, type DemoRole } from "../../lib/shared-case";
import { reviewOperationalAlert } from "../../orchestration/orchestrator";

type FlightId = "sw412" | "sw2847";
type Bucket = "open" | "progress" | "resolved";

const DEPARTMENTS = ["Dispatch", "Station Ops", "Customer Service"] as const;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function bucketOf(life: AlertLifecycle): Bucket {
  if (life === "resolved") return "resolved";
  if (life === "in-progress") return "progress";
  return "open";
}

function sees(alert: OperationalAlert, role: DemoRole) {
  if (role === "customer-service") return alert.category === "passenger";
  if (role === "station-ops") return alert.category === "gate" || alert.category === "coordination";
  return true;
}

function roleBlock(role: DemoRole, action: "gate" | "station" | "offer") {
  if (action === "gate" && role !== "station-ops") return "Station Ops confirms the gate.";
  if (action === "station" && role !== "station-ops") return "Station Ops confirms this.";
  if (action === "offer" && role !== "customer-service") return "Customer Service sends the offer.";
  return null;
}

function bucketLabel(bucket: Bucket) {
  if (bucket === "progress") return "In progress";
  if (bucket === "resolved") return "Resolved";
  return "Needs attention";
}

function rowTitle(alert: OperationalAlert) {
  if (alert.id === "pax-jordan") return "Tight connection";
  if (alert.id === "pax-sam") return "Missed connection";
  if (alert.id === "relocate-sw412") return "Gate reassignment";
  if (alert.id === "gate-c14") return "Gate conflict";
  return alert.title;
}

function rowSubject(alert: OperationalAlert, state: SimulationState) {
  const passenger = alert.passengerId ? state.passengers.find((item) => item.id === alert.passengerId) : undefined;
  if (passenger?.connection) return `${passenger.name} · ${passenger.flight} → ${passenger.connection.flight}`;
  if (alert.id === "relocate-sw412" || alert.id === "task-signage" || alert.id === "task-ramp") return "SW 412 · C14 → C19";
  if (alert.id === "gate-c14") return "SW 412 · SW 2847 · C14";
  return alert.flights || alert.department;
}

function taskFor(alert: OperationalAlert) {
  if (alert.id === "relocate-sw412") return "relocate-sw412";
  if (alert.id === "gate-c14") return "approve-c19";
  return alert.taskId ?? null;
}

function initials(name: string) {
  return name.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

function Icon({ name }: { name: "bell" | "clock" | "check" | "plane" | "user" | "spark" | "more" }) {
  const paths: Record<typeof name, string> = {
    bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
    clock: "M12 8v4l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
    check: "M8 12.5 10.5 15 16 9M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
    plane: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z",
    user: "M20 21a8 8 0 0 0-16 0M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    spark: "m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z",
    more: "M5 12h.01M12 12h.01M19 12h.01",
  };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function iconFor(alert: OperationalAlert): "plane" | "user" | "clock" {
  if (alert.category === "passenger") return "user";
  if (alert.category === "weather") return "clock";
  return "plane";
}

export function AlertCenter({
  state,
  role,
  onOpenFlight,
  onApproveGate,
  onRejectGate,
  onCompleteTask,
  onOfferFlight,
  onDesk,
  onOpenTask,
  onOpenMap,
  onOpenPassengers,
}: {
  state: SimulationState;
  role: DemoRole;
  onOpenFlight: (flightId: FlightId) => void;
  onApproveGate: () => Promise<unknown>;
  onRejectGate: () => Promise<unknown>;
  onCompleteTask: (taskId: string) => Promise<unknown>;
  onOfferFlight: (passengerId: string) => Promise<unknown>;
  onDesk: (body: Record<string, unknown>) => Promise<unknown>;
  onOpenTask?: (taskId: string) => void;
  onOpenMap?: () => void;
  onOpenPassengers?: () => void;
}) {
  const alerts = useMemo(() => buildOperationalAlerts(state).filter((alert) => sees(alert, role)), [state, role]);
  const desk = state.alertDesk ?? {};
  const [bucket, setBucket] = useState<Bucket>("open");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<AlertCategory | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const counts = {
    open: alerts.filter((alert) => bucketOf(presentedLifecycle(alert, desk[alert.id])) === "open").length,
    progress: alerts.filter((alert) => bucketOf(presentedLifecycle(alert, desk[alert.id])) === "progress").length,
    resolved: alerts.filter((alert) => bucketOf(presentedLifecycle(alert, desk[alert.id])) === "resolved").length,
  };
  const preferred = (["open", "progress", "resolved"] as const).find((item) => counts[item] > 0) ?? "open";
  const [bucketRole, setBucketRole] = useState<DemoRole | null>(null);
  if (bucketRole !== role) {
    setBucketRole(role);
    setBucket(preferred);
  }

  const categories = [...new Set(alerts.map((alert) => alert.category))];
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rank = { critical: 0, warning: 1, info: 2 };
    return alerts
      .filter((alert) => {
        if (bucketOf(presentedLifecycle(alert, desk[alert.id])) !== bucket) return false;
        if (category !== "all" && alert.category !== category) return false;
        if (!needle) return true;
        return `${rowTitle(alert)} ${rowSubject(alert, state)} ${alert.summary}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => rank[a.severity] - rank[b.severity]);
  }, [alerts, desk, bucket, query, category, state]);

  useEffect(() => {
    if (!visible.some((alert) => alert.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
  }, [visible, selectedId]);

  const selected = alerts.find((alert) => alert.id === selectedId) ?? null;
  const selectedDesk: AlertDeskRecord | undefined = selected ? desk[selected.id] : undefined;
  const lifecycle = selected ? presentedLifecycle(selected, selectedDesk) : null;
  const gateBlock = roleBlock(role, "gate");
  const stationBlock = roleBlock(role, "station");
  const offerBlock = roleBlock(role, "offer");

  async function run(key: string, work: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    setMenuOpen(false);
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The desk did not save that action.");
    } finally {
      setBusy(null);
    }
  }

  function deskBody(action: string, extra: Record<string, unknown> = {}) {
    return onDesk({ alertId: selected?.id, action, actor: ROLE_LABEL[role], ...extra });
  }

  function primary(alert: OperationalAlert, life: AlertLifecycle) {
    if (life === "resolved") return null;
    if (alert.id === "relocate-sw412") {
      return { label: "Confirm relocation", disabled: true, reason: "The session cannot confirm the tow. The aircraft is still on C14.", run: async () => undefined };
    }
    if (alert.id === "gate-c14") {
      return { label: "Confirm gate move", disabled: Boolean(gateBlock) || busy !== null, reason: gateBlock ?? "", run: onApproveGate };
    }
    if (alert.id === "pax-sam") {
      return {
        label: "Review passenger options",
        disabled: Boolean(offerBlock) || busy !== null || !alert.passengerId,
        reason: offerBlock ?? "",
        run: () => (alert.passengerId ? onOfferFlight(alert.passengerId) : Promise.resolve()),
      };
    }
    if (alert.id === "pax-jordan") {
      return { label: "Review passenger", disabled: false, reason: "", run: async () => onOpenFlight("sw412") };
    }
    if (alert.id === "task-signage") {
      const waiting = alert.lifecycle !== "in-progress";
      return {
        label: "Publish signage update",
        disabled: Boolean(stationBlock) || waiting || busy !== null,
        reason: stationBlock ?? (waiting ? "The gate decision is still open." : ""),
        run: () => onCompleteTask("signage"),
      };
    }
    if (alert.id === "task-ramp") {
      const waiting = alert.lifecycle !== "in-progress";
      return {
        label: "Confirm briefing",
        disabled: Boolean(stationBlock) || waiting || busy !== null,
        reason: stationBlock ?? (waiting ? "The overlap is not open yet." : ""),
        run: () => onCompleteTask("ramp"),
      };
    }
    if (alert.fileable) {
      return { label: "File notice", disabled: busy !== null, reason: "Filing does not change a flight.", run: () => deskBody("file") };
    }
    return null;
  }

  const action = selected && lifecycle ? primary(selected, lifecycle) : null;
  const reading = selectedDesk?.analysis?.findings[0]?.text ?? "";
  const stale = Boolean(selectedDesk?.analysis && selectedDesk.analysis.revision !== state.revision);
  const taskId = selected ? taskFor(selected) : null;
  const lead = role === "customer-service" ? "Monitor passenger disruptions" : "Monitor and resolve operational disruptions";

  return (
    <section className="page-screen ai-screen" aria-labelledby="alerts-heading" data-testid="alert-center">
      <header className="ai-head">
        <h2 id="alerts-heading">Alerts</h2>
        <p>{lead}</p>
      </header>
      <div className="ai-metrics">
        {(
          [
            ["open", "Needs attention", counts.open, "bell", "is-amber"],
            ["progress", "In progress", counts.progress, "clock", ""],
            ["resolved", "Resolved", counts.resolved, "check", "is-green"],
          ] as const
        ).map(([id, label, value, icon, tone]) => (
          <button key={id} type="button" className={bucket === id ? "ai-metric is-on" : "ai-metric"} aria-pressed={bucket === id} onClick={() => setBucket(id)}>
            <span className={`ai-ico ${tone}`}><Icon name={icon} /></span>
            <span><strong>{pad(value)}</strong><span>{label}</span></span>
          </button>
        ))}
      </div>
      <div className="ai-workspace">
        <div className="ai-inbox">
          <div className="ai-inbox-head">
            <h3>Inbox</h3>
            <span>{visible.length}</span>
          </div>
          <input className="ai-search" value={query} placeholder="Search alerts" aria-label="Search alerts" onChange={(event) => setQuery(event.target.value)} />
          {categories.length > 1 ? (
            <label className="ai-filter">
              Category
              <select value={category} aria-label="Alert category" onChange={(event) => setCategory(event.target.value as AlertCategory | "all")}>
                <option value="all">All</option>
                {categories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          ) : null}
          <p className="ai-group">{bucketLabel(bucket)} · {visible.length}</p>
          {visible.length === 0 ? <p className="ai-empty">No alerts in this view.</p> : (
            <ul className="ai-list">
              {visible.map((alert) => (
                <li key={alert.id}>
                  <button type="button" className={alert.id === selectedId ? "ai-item is-on" : "ai-item"} aria-pressed={alert.id === selectedId} onClick={() => { setSelectedId(alert.id); setMenuOpen(false); }}>
                    <span className={`ai-ico ${alert.severity === "warning" ? "is-amber" : alert.severity === "critical" ? "is-red" : ""}`}><Icon name={iconFor(alert)} /></span>
                    <span>
                      <b>{rowTitle(alert)}</b>
                      <small>{rowSubject(alert, state)}</small>
                    </span>
                    <time>{alert.detectedAt || "—"}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <article className="ai-detail" aria-live="polite">
          {!selected || !lifecycle ? <p className="ai-empty">Select an alert.</p> : (
            <>
              <div className="ai-top">
                <span className={`ai-pill is-${bucketOf(lifecycle)}`}>{bucketOf(lifecycle) === "open" ? "Needs review" : bucketLabel(bucketOf(lifecycle))}</span>
                <time>{selected.detectedAt || "—"}</time>
              </div>
              <h3>{rowTitle(selected)}</h3>
              <p className="ai-lead">{selected.summary}</p>
              <Overview alert={selected} state={state} />
              <div className="ai-links">
                {selected.flightIds[0] ? <button type="button" onClick={() => onOpenFlight(selected.flightIds[0])}>Open flight</button> : null}
                {taskId && onOpenTask ? <button type="button" onClick={() => onOpenTask(taskId)}>Open task</button> : null}
                {selected.category === "gate" && onOpenMap ? <button type="button" onClick={onOpenMap}>Open gate map</button> : null}
                {selected.passengerId && onOpenPassengers ? <button type="button" onClick={onOpenPassengers}>Open passengers</button> : null}
              </div>
              <section className="ai-agent">
                <h4><Icon name="spark" /> Agent recommendation</h4>
                <p>{reading || "No reading yet. A reading restates this session and does not close the alert."}</p>
                {reading ? <p className="ai-quiet">Suggested guidance. Requires operator review.</p> : null}
                {stale ? <p className="ai-quiet">This reading is older than the current session.</p> : null}
                {selectedDesk?.analysis && selectedDesk.analysis.findings.length > 1 ? (
                  <details>
                    <summary>Recommendation detail</summary>
                    <ul>
                      {selectedDesk.analysis.findings.slice(1).map((finding) => <li key={finding.agent}><b>{finding.agent}.</b> {finding.text}</li>)}
                    </ul>
                  </details>
                ) : null}
                <button type="button" disabled={busy !== null} onClick={() => void run("analyze", async () => {
                  const review = reviewOperationalAlert({ title: selected.title, specialist: selected.specialist, facts: selected.facts, close: selected.close });
                  await deskBody("analyze", { findings: review.findings });
                })}>{stale ? "Refresh reading" : "Read session"}</button>
              </section>
              <div className="ai-actions">
                {action ? (
                  <button type="button" className="ai-primary" disabled={action.disabled} onClick={() => void run("primary", action.run)}>
                    {busy === "primary" ? "Saving" : action.label}
                  </button>
                ) : null}
                <div className="ai-menu-wrap">
                  <button type="button" className="ai-more" aria-label="More actions" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><Icon name="more" /></button>
                  {menuOpen ? (
                    <div className="ai-menu" role="menu">
                      <label>
                        Reassign
                        <select value={selectedDesk?.assignee ?? selected.department} onChange={(event) => void run("assign", () => deskBody("assign", { assignee: event.target.value }))}>
                          {DEPARTMENTS.map((item) => <option key={item}>{item}</option>)}
                        </select>
                      </label>
                      <form onSubmit={(event) => { event.preventDefault(); if (!note.trim()) return; void run("note", async () => { await deskBody("note", { text: note.trim() }); setNote(""); }); }}>
                        <input value={note} placeholder="Add note" aria-label="Alert note" onChange={(event) => setNote(event.target.value)} />
                        <button type="submit" disabled={!note.trim() || busy !== null}>Save note</button>
                      </form>
                      {selected.id === "gate-c14" && lifecycle === "awaiting-approval" ? (
                        <button type="button" disabled={Boolean(gateBlock) || busy !== null} onClick={() => void run("reject", onRejectGate)}>Reject proposal</button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
              {action?.reason ? <p className="ai-quiet">{action.reason}</p> : null}
              {error ? <p className="ai-quiet">{error}</p> : null}
              <details className="ai-fold">
                <summary>Activity and notes</summary>
                <ol>
                  {(selectedDesk?.notes ?? []).map((item) => <li key={item.id}><b>{item.clock || "Note"} · {item.actor}</b><p>{item.text}</p></li>)}
                  {selected.history.length === 0 && (selectedDesk?.notes.length ?? 0) === 0 ? <li>No activity is recorded for this alert.</li> : selected.history.map((item) => (
                    <li key={item.id}><b>{item.clock} · {item.actor || "Desk"}</b><p>{item.title}. {item.change}</p></li>
                  ))}
                </ol>
              </details>
            </>
          )}
        </article>
      </div>
      <p className="ai-note">Classroom simulation. Not for live airline operations.</p>
    </section>
  );
}

export const Alerts = AlertCenter;

function Overview({ alert, state }: { alert: OperationalAlert; state: SimulationState }) {
  const passenger = alert.passengerId ? state.passengers.find((item) => item.id === alert.passengerId) : undefined;
  const conflict = state.gateConflict;
  if (passenger?.connection) {
    const missed = Boolean(passenger.connection.missed);
    return (
      <div className="ai-card">
        <div className="ai-person">
          <span className="ai-avatar">{initials(passenger.name)}</span>
          <span><b>{passenger.name}</b><small>{missed ? "Missed connection" : "Connecting passenger"}</small></span>
        </div>
        <p className="ai-kicker">Connection overview</p>
        <div className="ai-route">
          <div><span>Inbound flight</span><strong>{passenger.flight}</strong><em>{passenger.route}</em></div>
          <i />
          <div><span>Outbound flight</span><strong>{passenger.connection.flight}</strong><em>{passenger.connection.route}</em></div>
        </div>
        <p>{missed ? "Connection missed." : "Connection not yet missed."} Departs {passenger.connection.departs}. Walk {passenger.connection.walkMinutes} min.</p>
        {passenger.offer ? <p>Loaded offer {passenger.offer.flight} · {passenger.offer.route} · {passenger.offer.departs} · {passenger.offer.gate} · {passenger.offer.seat}.</p> : missed ? <p>No rebooking offer is on the record.</p> : null}
      </div>
    );
  }
  if (alert.id === "relocate-sw412" || alert.id === "task-signage" || (alert.id === "gate-c14" && conflict.approved)) {
    return (
      <div className="ai-card">
        <p className="ai-kicker">Gate overview</p>
        <div className="ai-route">
          <div><span>Previous</span><strong>{conflict.fromGate}</strong></div>
          <i />
          <div><span>Assigned</span><strong>{conflict.toGate}</strong></div>
        </div>
        <p>Aircraft relocation pending. The aircraft remains physically at {conflict.fromGate}.</p>
      </div>
    );
  }
  if (alert.id === "gate-c14") {
    return (
      <div className="ai-card">
        <p className="ai-kicker">Gate conflict</p>
        <div className="ai-route">
          <div><span>Departure</span><strong>SW 412</strong><em>{conflict.fromGate}</em></div>
          <i />
          <div><span>Arrival</span><strong>SW 2847</strong><em>{conflict.fromGate}</em></div>
        </div>
        <p>{conflict.rejected ? "The C19 proposal was rejected. SW 412 stays at C14." : "Both flights are assigned to the same gate."}</p>
      </div>
    );
  }
  if (alert.category === "weather") {
    return (
      <div className="ai-card">
        <p className="ai-kicker">Weather note</p>
        <p>{alert.summary}</p>
        <p>{alert.impact}</p>
      </div>
    );
  }
  return (
    <div className="ai-card">
      <p className="ai-kicker">Operational status</p>
      <p>{alert.impact}</p>
    </div>
  );
}
