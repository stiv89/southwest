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
}: {
  state: SimulationState;
  role: DemoRole;
  onDesk: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const groups = useMemo(() => groupsFrom(state), [state]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openRecipients, setOpenRecipients] = useState(false);
  const [composing, setComposing] = useState(false);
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

  return (
    <section className="page-screen ac-screen" aria-labelledby="messages-heading">
      <header className="fw-head">
        <div>
          <h2 id="messages-heading">Messages</h2>
          <p>Passenger communications</p>
        </div>
        <button type="button" className="ac-primary" onClick={() => { setComposing(true); setNote(""); }}>New message</button>
      </header>
      <div className="ac-split">
        <div className="ac-inbox">
          <input value={query} placeholder="Search" aria-label="Search messages" onChange={(event) => setQuery(event.target.value)} />
          <div className="ac-tabs">
            {(["all", "draft", "sent", "failed"] as const).map((id) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {id === "all" ? "All" : id === "draft" ? "Drafts" : id === "sent" ? "Sent" : "Failed"}
              </button>
            ))}
          </div>
          {visible.length === 0 ? <p className="ac-empty" data-testid="messages-empty">{filter === "failed" ? "No failed delivery is recorded." : "Nothing in this list."}</p> : (
            <ul className="ac-list" data-testid="messages-list">
              {visible.map((group) => (
                <li key={group.id}>
                  <button type="button" className={!composing && group.id === selectedId ? "ac-row is-on" : "ac-row"} onClick={() => { setSelectedId(group.id); setComposing(false); setOpenRecipients(false); }}>
                    <span>
                      <strong>{group.title}</strong>
                      <em>{group.recipients.length} {group.recipients.length === 1 ? "recipient" : "recipients"}{group.clock ? ` · ${group.clock}` : ""}</em>
                    </span>
                    <span className="ac-row-meta"><b>{group.status === "draft" ? "Draft" : group.status === "failed" ? "Failed" : "Sent"}</b></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <article className="ac-detail">
          {composing ? (
            <>
              <h3>New message</h3>
              <label className="ac-reveal">Template
                <select value={template} onChange={(event) => applyTemplate(event.target.value as TemplateId)}>
                  <option value="gate">Gate change</option>
                  <option value="delay">Flight delay</option>
                  <option value="boarding">Boarding reminder</option>
                  <option value="rebooking">Rebooking offer</option>
                  <option value="assistance">Passenger assistance</option>
                </select>
              </label>
              {!activeTemplate.enabled ? <p className="ac-reason">{activeTemplate.reason}</p> : null}
              <div className="msg-people">
                {state.passengers.map((passenger) => (
                  <label key={passenger.id}><input type="checkbox" checked={picked.includes(passenger.id)} onChange={() => toggle(passenger.id)} />{passenger.name}</label>
                ))}
                <button type="button" className="ac-quiet" onClick={() => setPicked(state.passengers.map((passenger) => passenger.id))}>All on SW 412</button>
              </div>
              <input aria-label="Message title" value={title} onChange={(event) => setTitle(event.target.value)} />
              <textarea aria-label="Message" value={body} readOnly={template === "rebooking"} onChange={(event) => setBody(event.target.value)} />
              <PhonePreview title={title || "Message"} body={body || "Write the notice."} caption="Preview. Not sent until you publish." />
              {template === "rebooking" ? <p className="ac-reason">{activeTemplate.reason}</p> : null}
              {blocked ? <p className="ac-reason">{blocked}</p> : null}
              {note ? <p className="ac-reason">{note}</p> : null}
              <button type="button" className="ac-primary" disabled={Boolean(blocked) || !activeTemplate.enabled || !body.trim() || picked.length === 0 || busy} onClick={() => void send("publish")}>Publish</button>
              <div className="ac-secondary">
                <button type="button" disabled={!body.trim() || busy} onClick={draftWithAgent}>Draft with AI</button>
                <button type="button" disabled={Boolean(blocked) || !title.trim() || !body.trim() || busy} onClick={() => void send("draft")}>Save draft</button>
              </div>
            </>
          ) : !selected ? <p className="ac-empty">Select a message.</p> : (
            <>
              <h3>{selected.title}</h3>
              <p className="ac-state">{selected.recipients.length} {selected.recipients.length === 1 ? "recipient" : "recipients"}{selected.clock ? ` · ${selected.clock}` : ""}</p>
              <p className="ac-next">{selected.status === "draft" ? "Draft. Not on a phone." : selected.status === "failed" ? "Delivery failed." : "Sent to the passenger phone."}</p>
              <button type="button" className="ac-quiet" onClick={() => setOpenRecipients((open) => !open)}>{openRecipients ? "Hide recipients" : "View recipients"}</button>
              {openRecipients ? (
                <ul className="ac-history">
                  {selected.recipients.map((recipient) => <li key={recipient.id}>{recipient.name} · {recipient.status}</li>)}
                </ul>
              ) : null}
              <PhonePreview title={selected.title} body={selected.body} caption={selected.status === "draft" ? "Draft. Not on a phone." : "On the passenger phone."} />
              {selected.retryId ? (
                <button type="button" className="ac-primary" disabled={Boolean(blocked) || busy} onClick={() => void onDesk({ action: "retry", actor: ROLE_LABEL[role], messageId: selected.retryId })}>Retry failed</button>
              ) : null}
            </>
          )}
        </article>
      </div>
    </section>
  );
}

function PhonePreview({ title, body, caption }: { title: string; body: string; caption: string }) {
  return (
    <div className="msg-phone" aria-label="Passenger notification preview">
      <span>Passenger Demo</span>
      <strong>{title}</strong>
      <p>{body}</p>
      <em>{caption}</em>
    </div>
  );
}
