import { useEffect, useMemo, useState } from "react";
import type { SimulationState } from "../../lib/simulation/types";
import { ROLE_LABEL, type DemoRole } from "../../lib/shared-case";
import { reviewOperationalAlert } from "../../orchestration/orchestrator";

type Filter = "all" | "draft" | "sent" | "failed";
type TemplateId = "gate" | "delay" | "boarding" | "rebooking" | "assistance";

interface Group {
  id: string;
  title: string;
  body: string;
  flight: string;
  clock: string;
  template: TemplateId | "custom";
  status: "draft" | "sent" | "failed";
  recipients: { id: string; name: string; status: "sent" | "failed" | "draft" }[];
  retryId?: string;
}

function clockOf(state: SimulationState, message: string) {
  return state.activity.find((event) => event.message === message)?.clock || "";
}

function groupsFrom(state: SimulationState): Group[] {
  const stored = state.passengerMessages ?? [];
  const rows: Group[] = stored.map((message) => ({
    id: message.id,
    title: message.title,
    body: message.body,
    flight: message.flight,
    clock: message.clock || "",
    template: message.template === "gate" || message.template === "delay" || message.template === "boarding" || message.template === "rebooking" || message.template === "assistance" ? message.template : "custom",
    status: message.status === "draft" ? "draft" : message.failedIds.length && message.deliveredIds.length === 0 ? "failed" : "sent",
    retryId: message.failedIds.length ? message.id : undefined,
    recipients: message.passengerIds.map((id) => {
      const passenger = state.passengers.find((item) => item.id === id);
      const status = message.status === "draft" ? "draft" : message.failedIds.includes(id) ? "failed" : message.deliveredIds.includes(id) ? "sent" : "draft";
      return { id, name: passenger?.name ?? id, status };
    }),
  }));

  const gate = state.passengers.filter((passenger) => passenger.alerts.some((alert) => alert.startsWith("Gate changed")));
  const gateBody = gate[0]?.alerts.find((alert) => alert.startsWith("Gate changed")) ?? "";
  if (gateBody && !stored.some((message) => message.body === gateBody)) {
    rows.push({
      id: "gate-sw412",
      title: "Gate change · SW 412",
      body: gateBody,
      flight: "SW 412",
      clock: clockOf(state, "Passenger update published"),
      template: "gate",
      status: "sent",
      recipients: gate.map((passenger) => ({ id: passenger.id, name: passenger.name, status: "sent" as const })),
    });
  }

  const offered = state.passengers.filter((passenger) => passenger.offer);
  if (offered.length && !stored.some((message) => message.template === "rebooking" && message.status === "sent")) {
    rows.push({
      id: "offer-sw918",
      title: "Rebooking offer · SW 918",
      body: `Offer ${offered[0].offer?.flight} departing ${offered[0].offer?.departs} from gate ${offered[0].offer?.gate}.`,
      flight: "SW 412",
      clock: clockOf(state, "Customer Service sent rebooking offer"),
      template: "rebooking",
      status: "sent",
      recipients: offered.map((passenger) => ({ id: passenger.id, name: passenger.name, status: "sent" as const })),
    });
  }
  return rows;
}

function templateFor(state: SimulationState, id: TemplateId) {
  const departure = state.flights.find((flight) => flight.id === "sw412");
  const arrival = state.flights.find((flight) => flight.id === "sw2847");
  const ends = state.passengers[0]?.boardingEnds ?? "";
  if (id === "gate") {
    return state.gateConflict.approved
      ? { title: "Gate changed", body: `Gate changed to ${state.gateConflict.toGate}. Boarding ends ${ends}.`, enabled: true, reason: "" }
      : { title: "Gate changed", body: "", enabled: false, reason: "The gate change is not approved." };
  }
  if (id === "delay") {
    return arrival?.delayApplied
      ? { title: "Flight delay", body: `${arrival.flight} is now expected at ${arrival.currentEta}. It was scheduled at ${arrival.originalEta}.`, enabled: true, reason: "" }
      : { title: "Flight delay", body: "", enabled: false, reason: "No delay is recorded." };
  }
  if (id === "boarding") {
    return { title: "Boarding reminder", body: `${departure?.flight ?? "SW 412"} boards at gate ${departure?.gate ?? ""}. Boarding ends ${ends}.`, enabled: true, reason: "" };
  }
  if (id === "rebooking") {
    return { title: "Rebooking offer", body: "New flight option sent to passenger device.", enabled: true, reason: "Only a missed connection can receive this offer. The phone shows the SW 918 card." };
  }
  return { title: "Passenger assistance", body: "", enabled: false, reason: "No assistance request is on the passenger record." };
}

export function Messages({
  state,
  role,
  onDesk,
  focusPassengerId,
  onFocusConsumed,
}: {
  state: SimulationState;
  role: DemoRole;
  onDesk: (body: Record<string, unknown>) => Promise<unknown>;
  focusPassengerId?: string | null;
  onFocusConsumed?: () => void;
}) {
  const groups = useMemo(() => groupsFrom(state), [state]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const initialTemplate: TemplateId = state.gateConflict.approved ? "gate" : "boarding";
  const initialDraft = templateFor(state, initialTemplate);
  const [template, setTemplate] = useState<TemplateId>(initialTemplate);
  const [title, setTitle] = useState(initialDraft.title);
  const [body, setBody] = useState(initialDraft.body);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const blocked = role !== "customer-service" ? "Customer Service publishes passenger messages." : "";
  const visible = groups.filter((group) => {
    if (filter === "draft" && group.status !== "draft") return false;
    if (filter === "sent" && group.status !== "sent") return false;
    if (filter === "failed" && group.status !== "failed" && !group.retryId) return false;
    if (filter === "failed" && !group.retryId) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${group.title} ${group.body} ${group.recipients.map((item) => item.name).join(" ")}`.toLowerCase().includes(needle);
  });
  const selected = groups.find((group) => group.id === selectedId) ?? null;

  useEffect(() => {
    if (composing) return;
    if (!visible.some((group) => group.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
  }, [visible, selectedId, composing]);

  useEffect(() => {
    if (!focusPassengerId) return;
    const passenger = state.passengers.find((item) => item.id === focusPassengerId);
    if (!passenger) return;
    setComposing(true);
    setConfirmSend(false);
    setPicked([passenger.id]);
    setNote("");
    onFocusConsumed?.();
  }, [focusPassengerId, onFocusConsumed, state.passengers]);

  function applyTemplate(next: TemplateId) {
    const draft = templateFor(state, next);
    setTemplate(next);
    setTitle(draft.title);
    setBody(draft.body);
    setNote(draft.reason);
    if (next === "rebooking") setPicked(state.passengers.filter((passenger) => passenger.persona === "misconnect" && !passenger.offerStatus).map((passenger) => passenger.id));
  }

  function toggle(id: string) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function send(action: "draft" | "publish") {
    if (!title.trim() || !body.trim() || picked.length === 0 || blocked) return;
    setBusy(true);
    setNote("");
    const before = (state.passengerMessages ?? []).length;
    try {
      const next = await onDesk({ action, actor: ROLE_LABEL[role], template, title: title.trim(), body: body.trim(), passengerIds: picked });
      const saved = (next as SimulationState | undefined)?.passengerMessages?.length ?? before;
      if (action === "publish" && saved === before) setNote("Already on these phones.");
      else setComposing(false);
    } finally {
      setBusy(false);
    }
  }

  function draftWithAgent() {
    const names = state.passengers.filter((passenger) => picked.includes(passenger.id)).map((passenger) => passenger.name);
    const review = reviewOperationalAlert({
      title: title || "Passenger message",
      specialist: "Customer Service",
      facts: [body, names.join(", "), "SW 412"].filter(Boolean),
      close: "This draft is not on the phone until you publish it.",
    });
    const draft = review.findings.find((finding) => finding.agent === "Customer Service")?.text ?? "";
    if (draft) setBody(draft.slice(0, 240));
    setNote("Draft from the current session. Not sent.");
  }

  const activeTemplate = templateFor(state, template);

  function editDraft(group: Group) {
    setComposing(true);
    setConfirmSend(false);
    setTitle(group.title);
    setBody(group.body);
    setPicked(group.recipients.map((recipient) => recipient.id));
    if (group.template !== "custom") setTemplate(group.template);
    setNote("");
  }

  const statusWord = (status: Group["status"]) => (status === "draft" ? "Draft" : status === "failed" ? "Failed" : "Sent");

  return (
    <section className="page-screen cs-desk" aria-labelledby="messages-heading">
      <header className="cs-heading">
        <div>
          <h2 id="messages-heading">Messages</h2>
          <p>Compose and track passenger communications</p>
        </div>
        <button type="button" className="cs-primary" onClick={() => { setComposing(true); setConfirmSend(false); setNote(""); }}>New message</button>
      </header>
      <div className="cs-workspace">
        <div className="cs-panel">
          <div className="cs-listhead">
            <div className="cs-line">
              <h3>Mailbox</h3>
              <small>{visible.length} {visible.length === 1 ? "item" : "items"}</small>
            </div>
            <input className="cs-search" value={query} placeholder="Search messages…" aria-label="Search messages" onChange={(event) => setQuery(event.target.value)} />
            <div className="cs-tabs">
              {(["all", "draft", "sent", "failed"] as const).map((id) => (
                <button key={id} type="button" className={filter === id ? "is-on" : ""} aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {id === "all" ? "All" : id === "draft" ? "Drafts" : id === "sent" ? "Sent" : "Failed"}
                </button>
              ))}
            </div>
          </div>
          {visible.length === 0 ? <p className="cs-empty" data-testid="messages-empty">{filter === "failed" ? "No failed delivery is recorded." : "No matching records."}</p> : (
            <ul className="cs-entries" data-testid="messages-list">
              {visible.map((group) => (
                <li key={group.id}>
                  <button type="button" className={!composing && group.id === selectedId ? "cs-entry is-on" : "cs-entry"} onClick={() => { setSelectedId(group.id); setComposing(false); setConfirmSend(false); }}>
                    <span className="cs-avatar" aria-hidden="true"><MailMark /></span>
                    <span className="cs-copy">
                      <strong>{group.title}</strong>
                      <small>{group.recipients.length} {group.recipients.length === 1 ? "recipient" : "recipients"}{group.clock ? ` · ${group.clock}` : ""}</small>
                    </span>
                    <span className={group.status === "draft" ? "cs-pill is-neutral" : group.status === "failed" ? "cs-pill" : "cs-pill is-ok"}>{statusWord(group.status)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <article className="cs-panel cs-detail">
          {composing ? (
            <div className="cs-messagegrid">
              <div>
                <h3>New message</h3>
                <label className="cs-field">Template
                  <select value={template} onChange={(event) => applyTemplate(event.target.value as TemplateId)}>
                    <option value="gate">Gate change</option>
                    <option value="delay">Flight delay</option>
                    <option value="boarding">Boarding reminder</option>
                    <option value="rebooking">Rebooking offer</option>
                    <option value="assistance">Passenger assistance</option>
                  </select>
                </label>
                {!activeTemplate.enabled ? <p className="cs-reason">{activeTemplate.reason}</p> : null}
                <fieldset className="cs-people">
                  <legend>Recipients</legend>
                  {state.passengers.map((passenger) => (
                    <label key={passenger.id}><input type="checkbox" checked={picked.includes(passenger.id)} onChange={() => toggle(passenger.id)} />{passenger.name}</label>
                  ))}
                  <button type="button" onClick={() => setPicked(state.passengers.map((passenger) => passenger.id))}>All on SW 412</button>
                </fieldset>
                <label className="cs-field">Subject
                  <input aria-label="Message title" value={title} onChange={(event) => setTitle(event.target.value)} />
                </label>
                <label className="cs-field">Message
                  <textarea aria-label="Message" value={body} readOnly={template === "rebooking"} onChange={(event) => setBody(event.target.value)} />
                </label>
                {template === "rebooking" ? <p className="cs-reason">{activeTemplate.reason}</p> : null}
                {blocked ? <p className="cs-reason">{blocked}</p> : null}
                {note ? <p className="cs-reason">{note}</p> : null}
                <div className="cs-actions">
                  <button type="button" className="cs-primary" disabled={Boolean(blocked) || !activeTemplate.enabled || !body.trim() || picked.length === 0 || busy} onClick={() => void send("publish")}>Send message</button>
                  <button type="button" disabled={!body.trim() || busy} onClick={draftWithAgent}>Draft with AI</button>
                  <button type="button" disabled={Boolean(blocked) || !title.trim() || !body.trim() || busy} onClick={() => void send("draft")}>Save draft</button>
                </div>
              </div>
              <PhonePreview title={title || "Message"} body={body || "Write the notice."} caption="Preview · not sent" />
            </div>
          ) : !selected ? <p className="cs-empty">Select a message.</p> : (
            <>
              <div className="cs-line">
                <div>
                  <h3>{selected.title}</h3>
                  <p>{selected.recipients.length} {selected.recipients.length === 1 ? "recipient" : "recipients"}{selected.clock ? ` · ${selected.clock}` : ""}</p>
                </div>
                <span className={selected.status === "draft" ? "cs-pill is-neutral" : selected.status === "failed" ? "cs-pill" : "cs-pill is-ok"}>{statusWord(selected.status)}</span>
              </div>
              <div className="cs-messagegrid">
                <div>
                  <section className="cs-section">
                    <h3>Recipients</h3>
                    <p>{selected.recipients.map((recipient) => recipient.name).join(", ")}</p>
                    <small>Passenger Demo channel</small>
                    <ul className="cs-recipients">
                      {selected.recipients.map((recipient) => <li key={recipient.id}>{recipient.name} · {recipient.status}</li>)}
                    </ul>
                  </section>
                  <section className="cs-section">
                    <h3>Message content</h3>
                    <p>{selected.body}</p>
                  </section>
                  {blocked ? <p className="cs-reason">{blocked}</p> : null}
                  <div className="cs-actions">
                    {selected.status === "draft" ? (
                      <>
                        <button type="button" className="cs-primary" disabled={Boolean(blocked) || busy || selected.recipients.length === 0} onClick={() => setConfirmSend(true)}>Send message</button>
                        <button type="button" onClick={() => editDraft(selected)}>Edit draft</button>
                      </>
                    ) : null}
                    {selected.retryId ? (
                      <button type="button" className="cs-primary" disabled={Boolean(blocked) || busy} onClick={() => void onDesk({ action: "retry", actor: ROLE_LABEL[role], messageId: selected.retryId })}>Retry failed</button>
                    ) : null}
                  </div>
                  {confirmSend && selected.status === "draft" ? (
                    <div className="cs-notice">
                      <p>This sends the draft to the passenger simulation. It does not remove the draft.</p>
                      <div className="cs-actions">
                        <button type="button" onClick={() => setConfirmSend(false)}>Cancel</button>
                        <button
                          type="button"
                          className="cs-primary"
                          disabled={busy}
                          onClick={() => {
                            setConfirmSend(false);
                            void onDesk({
                              action: "publish",
                              actor: ROLE_LABEL[role],
                              template: selected.template,
                              title: selected.title,
                              body: selected.body,
                              passengerIds: selected.recipients.map((recipient) => recipient.id),
                            });
                          }}
                        >
                          Confirm send
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
                <PhonePreview title={selected.title} body={selected.body} caption={selected.status === "draft" ? "Preview · not sent" : "Simulated notification"} />
              </div>
            </>
          )}
        </article>
      </div>
    </section>
  );
}

function MailMark() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

function PhonePreview({ title, body, caption }: { title: string; body: string; caption: string }) {
  return (
    <div>
      <p className="cs-preview-label">Passenger preview</p>
      <div className="cs-phone" aria-label="Passenger notification preview">
        <small>Southwest · Passenger Demo</small>
        <div className="cs-bubble">
          <small>{caption}</small>
          <strong>{title}</strong>
          <p>{body}</p>
        </div>
      </div>
    </div>
  );
}
