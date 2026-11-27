import { useEffect, useMemo, useState } from "react";
import { buildOperationalAlerts, presentedLifecycle, type AlertLifecycle, type OperationalAlert } from "../../lib/simulation/alert-center";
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

function chip(bucket: Bucket) {
  if (bucket === "progress") return "In progress";
  if (bucket === "resolved") return "Resolved";
  return "Needs review";
}

function roleBlock(role: DemoRole, action: "gate" | "station" | "offer") {
  if (action === "gate" && role !== "station-ops") return "Station Ops confirms the gate.";
  if (action === "station" && role !== "station-ops") return "Station Ops confirms this.";
  if (action === "offer" && role !== "customer-service") return "Customer Service sends the offer.";
  return null;
}

function subtitle(alert: OperationalAlert) {
  if (alert.id === "relocate-sw412") return "SW 412 · C14 → C19";
  if (alert.id === "task-signage") return "SW 412 · C19";
  if (alert.id === "task-ramp") return "SW 412 · C14 / C19";
  if (alert.id === "pax-sam" || alert.id === "pax-jordan") return alert.flights;
  return alert.flights;
}

export function Alerts({
  state,
  role,
  onOpenFlight,
  onApproveGate,
  onRejectGate,
  onCompleteTask,
  onOfferFlight,
  onDesk,
}: {
  state: SimulationState;
  role: DemoRole;
  onOpenFlight: (flightId: FlightId) => void;
  onApproveGate: () => Promise<unknown>;
  onRejectGate: () => Promise<unknown>;
  onCompleteTask: (taskId: string) => Promise<unknown>;
  onOfferFlight: (passengerId: string) => Promise<unknown>;
  onDesk: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const alerts = useMemo(() => buildOperationalAlerts(state), [state]);
  const desk = state.alertDesk ?? {};
  const [bucket, setBucket] = useState<Bucket>("open");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const counts = {
    open: alerts.filter((alert) => bucketOf(presentedLifecycle(alert, desk[alert.id])) === "open").length,
    progress: alerts.filter((alert) => bucketOf(presentedLifecycle(alert, desk[alert.id])) === "progress").length,
    resolved: alerts.filter((alert) => bucketOf(presentedLifecycle(alert, desk[alert.id])) === "resolved").length,
  };

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return alerts.filter((alert) => {
      if (bucketOf(presentedLifecycle(alert, desk[alert.id])) !== bucket) return false;
      if (!needle) return true;
      return `${alert.title} ${alert.flights} ${subtitle(alert)}`.toLowerCase().includes(needle);
    });
  }, [alerts, desk, bucket, query]);

  useEffect(() => {
    if (!visible.some((alert) => alert.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
  }, [visible, selectedId]);

  const selected = alerts.find((alert) => alert.id === selectedId) ?? null;
  const selectedDesk: AlertDeskRecord | undefined = selected ? desk[selected.id] : undefined;
  const lifecycle = selected ? presentedLifecycle(selected, selectedDesk) : null;
  const selectedBucket = lifecycle ? bucketOf(lifecycle) : null;

  async function run(key: string, work: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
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

  const gateBlock = roleBlock(role, "gate");
  const stationBlock = roleBlock(role, "station");
  const offerBlock = roleBlock(role, "offer");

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
  const face = selected ? brief(selected, lifecycle) : null;

  return (
    <section className="page-screen ac-screen" aria-labelledby="alerts-heading">
      <header className="fw-head">
        <div>
          <h2 id="alerts-heading">Alerts</h2>
          <p>Monitor disruptions and next actions</p>
        </div>
      </header>
      <div className="ac-kpis ac-kpis-3">
        {(
          [
            ["open", "Needs attention", counts.open],
            ["progress", "In progress", counts.progress],
            ["resolved", "Resolved", counts.resolved],
          ] as const
        ).map(([id, label, value]) => (
          <button key={id} type="button" className={bucket === id ? "ac-kpi is-on" : "ac-kpi"} aria-pressed={bucket === id} onClick={() => setBucket(id)}>
            <strong>{pad(value)}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="ac-split">
        <div className="ac-inbox">
          <input value={query} placeholder="Search" onChange={(event) => setQuery(event.target.value)} aria-label="Search alerts" />
          <div className="ac-tabs" role="group" aria-label="Alert inbox">
            {(["open", "progress", "resolved"] as const).map((id) => (
              <button key={id} type="button" aria-pressed={bucket === id} onClick={() => setBucket(id)}>
                {id === "open" ? "Open" : id === "progress" ? "In progress" : "Resolved"}
              </button>
            ))}
          </div>
          {visible.length === 0 ? (
            <p className="ac-empty">Nothing in this list.</p>
          ) : (
            <ul className="ac-list">
              {visible.map((alert) => {
                const life = presentedLifecycle(alert, desk[alert.id]);
                return (
                  <li key={alert.id}>
                    <button type="button" className={alert.id === selectedId ? "ac-row is-on" : "ac-row"} aria-pressed={alert.id === selectedId} onClick={() => { setSelectedId(alert.id); setHistoryOpen(false); setNoteOpen(false); setReassignOpen(false); }}>
                      <span>
                        <strong>{alert.title}</strong>
                        <em>{subtitle(alert)}</em>
                      </span>
                      <span className="ac-row-meta">
                        <time>{alert.detectedAt || "—"}</time>
                        <b>{chip(bucketOf(life))}</b>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <article className="ac-detail" aria-live="polite">
          {!selected || !face || !selectedBucket ? (
            <p className="ac-empty">Select an alert.</p>
          ) : (
            <>
              <h3>{selected.title}</h3>
              <p className="ac-hero">{face.headline}</p>
              <p className="ac-state">{face.now[0]}</p>
              <p className="ac-state">{face.now[1]}</p>
              <p className="ac-next">{face.next}</p>
              {action ? (
                <button type="button" className="ac-primary" disabled={action.disabled} onClick={() => void run("primary", action.run)}>
                  {busy === "primary" ? "Saving" : action.label}
                </button>
              ) : null}
              {action?.reason ? <p className="ac-reason">{action.reason}</p> : null}
              {selected.id === "gate-c14" && lifecycle === "awaiting-approval" ? (
                <button type="button" className="ac-quiet" disabled={Boolean(gateBlock) || busy !== null} onClick={() => void run("reject", onRejectGate)}>Reject</button>
              ) : null}
              <div className="ac-secondary">
                <button type="button" onClick={() => setReassignOpen((open) => !open)}>Reassign</button>
                <button type="button" onClick={() => setNoteOpen((open) => !open)}>Add note</button>
                <button type="button" onClick={() => setHistoryOpen((open) => !open)}>{historyOpen ? "Hide history" : "View history"}</button>
              </div>
              {reassignOpen ? (
                <label className="ac-reveal">
                  Team
                  <select value={selectedDesk?.assignee ?? selected.department} onChange={(event) => void run("assign", () => deskBody("assign", { assignee: event.target.value }))}>
                    {DEPARTMENTS.map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
              ) : null}
              {noteOpen ? (
                <form className="ac-reveal" onSubmit={(event) => { event.preventDefault(); if (!note.trim()) return; void run("note", async () => { await deskBody("note", { text: note.trim() }); setNote(""); }); }}>
                  <input value={note} placeholder="Note" aria-label="Alert note" onChange={(event) => setNote(event.target.value)} />
                  <button type="submit" disabled={!note.trim() || busy !== null}>Save</button>
                </form>
              ) : null}
              {error ? <p className="ac-reason">{error}</p> : null}
              <details className="ac-fold">
                <summary>Agent recommendation</summary>
                {selectedDesk?.analysis ? selectedDesk.analysis.findings.map((finding) => <p key={finding.agent}><b>{finding.agent}.</b> {finding.text}</p>) : <p>No reading yet.</p>}
                <button type="button" className="ac-quiet" disabled={busy !== null} onClick={() => void run("analyze", async () => {
                  const review = reviewOperationalAlert({ title: selected.title, specialist: selected.specialist, facts: selected.facts, close: selected.close });
                  await deskBody("analyze", { findings: review.findings });
                })}>Read session</button>
              </details>
              {historyOpen ? (
                selected.history.length === 0 ? <p className="ac-reason">No history yet.</p> : (
                  <ol className="ac-history">
                    {selected.history.map((item) => <li key={item.id}><time>{item.clock}</time> {item.title}</li>)}
                  </ol>
                )
              ) : null}
            </>
          )}
        </article>
      </div>
    </section>
  );
}

function brief(alert: OperationalAlert, life: AlertLifecycle | null) {
  const done = life === "resolved";
  if (alert.id === "relocate-sw412") {
    return { headline: "C14 → C19", now: ["Assigned gate changed", "Aircraft still on C14"], next: "Next: confirm the tow with Station Ops" };
  }
  if (alert.id === "gate-c14") {
    return done
      ? { headline: "C14 → C19", now: ["Gate decision recorded", "Schedule conflict closed"], next: "Nothing to do on this alert." }
      : { headline: "C14 → C19", now: ["Overlap at C14", "C19 is proposed"], next: "Next: Station Ops confirms the gate" };
  }
  if (alert.id === "task-signage") {
    return done
      ? { headline: "C19", now: ["Display updated", "Gate signs follow C19"], next: "Nothing to do on this alert." }
      : { headline: "C19", now: ["Assignment approved", "Displays not updated"], next: "Next: publish the gate on the displays" };
  }
  if (alert.id === "task-ramp") {
    return done
      ? { headline: "C14 / C19", now: ["Briefing recorded", "Ramp crew confirmed"], next: "Nothing to do on this alert." }
      : { headline: "C14 / C19", now: ["Overlap is open", "Briefing not recorded"], next: "Next: confirm the ramp briefing" };
  }
  if (alert.id === "pax-sam") {
    return done
      ? { headline: "Missed connection", now: ["Offer accepted", "Passenger device updated"], next: "Nothing to do on this alert." }
      : life === "in-progress"
        ? { headline: "Missed connection", now: ["Offer sent", "Waiting on the passenger"], next: "Next: the passenger accepts on the device" }
        : { headline: "Missed connection", now: ["Sam Rivera · SW 412", "No offer sent"], next: "Next: Customer Service sends the offer" };
  }
  if (alert.id === "pax-jordan") {
    return { headline: "Tight connection", now: ["Jordan Lee · SW 412", "Not a missed connection"], next: "No offer is loaded." };
  }
  if (alert.fileable) {
    return done
      ? { headline: alert.title, now: ["Notice filed", "No flight was changed"], next: "Nothing to do on this alert." }
      : { headline: alert.title, now: ["Note is on the desk", "No flight impact confirmed"], next: "Next: file the notice" };
  }
  return { headline: alert.title, now: [alert.flights || "No flight", alert.department], next: done ? "Nothing to do on this alert." : "Next: review this alert." };
}
