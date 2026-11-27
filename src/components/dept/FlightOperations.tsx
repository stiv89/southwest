import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { SimulationState, WatchFlight } from "../../lib/simulation/types";

type FlightId = "sw412" | "sw2847";
type FlightFilter = "all" | "arrivals" | "departures" | "disrupted";
type SortKey = "flight" | "gate" | "scheduled" | "estimated" | "status";
type DeskTab = "overview" | "passengers" | "ai" | "history";
type ReviewArea = "gates" | "passengers" | "staff" | "equipment" | "compliance";

const FILTERS: { id: FlightFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "arrivals", label: "Arrivals" },
  { id: "departures", label: "Departures" },
  { id: "disrupted", label: "Disrupted" },
];

const TABS: { id: DeskTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "passengers", label: "Passengers" },
  { id: "ai", label: "AI analysis" },
  { id: "history", label: "History" },
];

const AREAS: { id: ReviewArea; label: string; agent: string }[] = [
  { id: "gates", label: "Gate availability", agent: "Aircraft & Route Planning" },
  { id: "passengers", label: "Passenger impact", agent: "Customer Service" },
  { id: "staff", label: "Ground staff availability", agent: "Scheduling" },
  { id: "equipment", label: "Equipment readiness", agent: "Maintenance" },
  { id: "compliance", label: "Compliance assessment", agent: "Compliance / Safety" },
];

const CITIES: Record<string, string> = { MCI: "Kansas City", DEN: "Denver" };

function isDisrupted(flight: WatchFlight) {
  return flight.delayApplied || flight.status.toLowerCase().includes("delay");
}

function city(code: string) {
  return CITIES[code] ?? code;
}

function ends(route: string) {
  const [from, to] = route.split("→").map((part) => part.trim());
  return { from: from || route, to: to || "" };
}

function shortStatus(flight: WatchFlight) {
  if (flight.delayApplied || flight.status.toLowerCase().includes("delay")) return "Delayed";
  if (flight.status.toLowerCase().includes("board")) return "Boarding";
  return flight.status;
}

function statusTone(flight: WatchFlight) {
  if (flight.delayApplied || flight.status.toLowerCase().includes("delay")) return "late";
  if (flight.status.toLowerCase().includes("board")) return "ok";
  return "idle";
}

function standCopy(flight: WatchFlight, state: SimulationState) {
  if (flight.id === "sw412") {
    if (state.gateConflict.approved) return "Aircraft still on stand C14";
    return "On stand C14";
  }
  return "Inbound to stand C14";
}

function taskLabel(id: string) {
  if (id === "signage") return "Gate signage";
  if (id === "ramp") return "Ramp crew";
  return id;
}

type Finding = { id: ReviewArea; title: string; agent: string; body: string };

function findingsFor(flight: WatchFlight, state: SimulationState, areas: ReviewArea[]): Finding[] {
  const conflict = state.gateConflict;
  return AREAS.filter((area) => areas.includes(area.id)).map((area) => {
    if (area.id === "gates") {
      const c15 = state.gates.find((gate) => gate.label === "C15");
      const lines = [
        "C14 is occupied. The departure aircraft is physically on this stand.",
        c15?.status === "occupied" ? `C15 is assigned to ${c15.flight}.` : "C15 is available.",
        conflict.approved
          ? "C19 is reserved for SW 412. The aircraft has not moved."
          : conflict.detected
            ? "C19 is open for the proposed move of SW 412."
            : "C19 is available.",
      ];
      if (conflict.reason) lines.push(conflict.reason);
      return { id: area.id, title: area.label, agent: area.agent, body: lines.join(" ") };
    }
    if (area.id === "passengers") {
      const people = state.passengers.filter((passenger) => passenger.flight === flight.flight);
      const body = people.length
        ? people
            .map((passenger) => {
              const connection = passenger.connection
                ? passenger.connection.missed
                  ? `misses ${passenger.connection.flight}`
                  : `connects to ${passenger.connection.flight} at ${passenger.connection.departs}`
                : "no onward connection";
              return `${passenger.name}, seat ${passenger.seat}, ${connection}`;
            })
            .join(". ")
        : "No passengers are loaded for this flight.";
      return { id: area.id, title: area.label, agent: area.agent, body };
    }
    if (area.id === "staff") {
      const body = state.stationTasks.length
        ? state.stationTasks.map((task) => `${taskLabel(task.id)} is ${task.status}.`).join(" ")
        : "No station tasks are open for this session.";
      return { id: area.id, title: area.label, agent: area.agent, body };
    }
    if (area.id === "equipment") {
      return {
        id: area.id,
        title: area.label,
        agent: area.agent,
        body: "No equipment finding is recorded for this aircraft in the session.",
      };
    }
    const body =
      conflict.detected && !conflict.approved
        ? "The gate change is waiting for a human approval. It is not a clearance to move the aircraft."
        : conflict.approved
          ? "The reassignment was approved. Relocation of the aircraft is still pending."
          : "No compliance hold is recorded for this flight.";
    return { id: area.id, title: area.label, agent: area.agent, body };
  });
}

function summaryFor(flight: WatchFlight, state: SimulationState) {
  const conflict = state.gateConflict;
  if (conflict.detected && !conflict.approved) {
    return conflict.reason || `Move ${flight.id === "sw412" ? flight.flight : "SW 412"} from C14 to C19, then keep the aircraft on stand until relocation.`;
  }
  if (conflict.approved) return "The C19 assignment is approved. Passengers are instructed to C19. The aircraft is still on stand C14.";
  return `No gate change is recommended for ${flight.flight}.`;
}

function historyFor(flight: WatchFlight, state: SimulationState) {
  const token = flight.flight.replace(/\s/g, "");
  return state.activity.filter((event) => `${event.message} ${event.detail}`.replace(/\s/g, "").includes(token));
}

export function FlightOperations({
  state,
  selectedId,
  busy,
  onSelect,
  onOpen,
  onViewAircraft,
  onPublishDelay,
  onApproveGate,
}: {
  state: SimulationState;
  selectedId: FlightId | null;
  busy: boolean;
  onSelect: (id: FlightId) => void;
  onOpen: (id: FlightId) => void;
  onViewAircraft: (id: FlightId) => void;
  onPublishDelay: () => void;
  onApproveGate: () => void;
}) {
  const [filter, setFilter] = useState<FlightFilter>("all");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("scheduled");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [localId, setLocalId] = useState<FlightId>(selectedId ?? "sw412");
  const [tab, setTab] = useState<DeskTab>("overview");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [gatesOpen, setGatesOpen] = useState(false);
  const [pickedGate, setPickedGate] = useState<string | null>(null);
  const [areas, setAreas] = useState<ReviewArea[]>(["gates", "passengers", "staff"]);
  const [review, setReview] = useState<{
    flightId: FlightId;
    findings: Finding[];
    summary: string;
    status: "running" | "ready";
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (selectedId) setLocalId(selectedId);
  }, [selectedId]);

  useEffect(() => {
    if (!reviewOpen && !gatesOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setReviewOpen(false);
        setGatesOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reviewOpen, gatesOpen]);

  useEffect(() => {
    if (review?.status !== "running") return;
    const timer = window.setTimeout(() => {
      setReview((current) => (current?.status === "running" ? { ...current, status: "ready" } : current));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [review?.status, review?.flightId]);

  const conflict = state.gateConflict;
  const selected = state.flights.find((flight) => flight.id === localId) ?? state.flights[0];
  const noticesSent = state.passengers.some((passenger) => passenger.alerts.some((alert) => alert.startsWith("Gate changed")));

  const counts = useMemo(() => {
    return {
      all: state.flights.length,
      arrivals: state.flights.filter((flight) => flight.type === "arrival").length,
      departures: state.flights.filter((flight) => flight.type === "departure").length,
      disrupted: state.flights.filter((flight) => isDisrupted(flight)).length,
    };
  }, [state.flights]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = state.flights.filter((flight) => {
      if (filter === "arrivals" && flight.type !== "arrival") return false;
      if (filter === "departures" && flight.type !== "departure") return false;
      if (filter === "disrupted" && !isDisrupted(flight)) return false;
      if (!needle) return true;
      return `${flight.flight} ${flight.route} ${flight.gate}`.toLowerCase().includes(needle);
    });
    const sorted = [...filtered].sort((a, b) => {
      const value = (flight: WatchFlight) => {
        if (sortKey === "flight") return flight.flight;
        if (sortKey === "gate") return flight.gate;
        if (sortKey === "scheduled") return flight.originalEta;
        if (sortKey === "estimated") return flight.currentEta;
        return shortStatus(flight);
      };
      const compared = value(a).localeCompare(value(b));
      return sortDir === "asc" ? compared : -compared;
    });
    return sorted;
  }, [state.flights, filter, query, sortKey, sortDir]);

  function choose(id: FlightId) {
    setLocalId(id);
    onSelect(id);
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  if (!selected) {
    return (
      <article className="fw-card fm-desk" data-testid="flight-operations">
        <header className="fw-card-head">
          <div>
            <h2>Flight operations</h2>
            <p>Manage scheduled and active flights</p>
          </div>
        </header>
        <p className="fm-empty">No flights are loaded in this session.</p>
      </article>
    );
  }

  const id = selected.id as FlightId;
  const late = selected.originalEta !== selected.currentEta;
  const route = ends(selected.route);
  const delayReason = busy
    ? "A change is already publishing."
    : id !== "sw2847"
      ? "Only the inbound SW 2847 delay is in this simulation."
      : selected.delayApplied
        ? "The 25-minute delay is already published."
        : null;
  const moveReason = busy
    ? "A change is already publishing."
    : id !== "sw412"
      ? "The arrival stays at C14. Only SW 412 can change gates."
      : !conflict.detected
        ? "Publish the inbound delay before a gate change is available."
        : conflict.approved
          ? "SW 412 is already assigned to C19."
          : conflict.rejected
            ? "The C19 proposal was declined."
            : null;
  const notifyReason = !conflict.approved
    ? "Passenger notices publish when the gate change is approved."
    : noticesSent
      ? "Notices are already on the passenger phones."
      : "Notices publish together with the gate approval.";
  const canDelay = delayReason === null;
  const canMove = moveReason === null;
  const people = state.passengers.filter((passenger) => passenger.flight === selected.flight);
  const history = historyFor(selected, state);
  const activeReview = review?.flightId === id ? review : null;
  const gateChoices = ["C14", "C15", "C19"].map((gateId) => {
    const slot = state.gates.find((gate) => gate.label === gateId);
    const offered = gateId === "C19" && canMove;
    const detail =
      gateId === "C14"
        ? "Occupied · aircraft on stand"
        : gateId === "C19" && conflict.approved
          ? "Reserved · SW 412"
          : gateId === "C19" && conflict.detected
            ? "Open for SW 412"
            : slot?.status === "occupied"
              ? `Assigned · ${slot.flight}`
              : "Available";
    const why = offered ? null : gateId === "C19" ? moveReason : "This simulation can move SW 412 only to C19.";
    return { gateId, detail, offered, why };
  });

  return (
    <article className="fw-card fm-desk" data-testid="flight-operations">
      <header className="fw-card-head">
        <div>
          <h2>Flight operations</h2>
          <p>Manage scheduled and active flights</p>
        </div>
        <span className="fw-live is-ok">Simulation live</span>
      </header>

      <div className="fm-toolbar">
        <label className="fm-search">
          <span className="sr-only">Search flights</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search flights" />
        </label>
        <div className="ops-filters" role="tablist" aria-label="Flight filter">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              className={filter === item.id ? "is-selected" : ""}
              onClick={() => setFilter(item.id)}
            >
              {item.label} ({counts[item.id]})
            </button>
          ))}
        </div>
      </div>

      {notice ? <p className="fm-notice">{notice}</p> : null}

      <div className="table-wrap">
        <table className="data-table fm-table" data-testid="flight-watch-table">
          <thead>
            <tr>
              {(
                [
                  ["flight", "Flight"],
                  ["gate", "Gate"],
                  ["scheduled", "Scheduled"],
                  ["estimated", "Estimated"],
                  ["status", "Status"],
                ] as const
              ).map(([key, label]) => (
                <th key={key} aria-sort={sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
                  <button type="button" onClick={() => toggleSort(key)}>
                    {label}
                    {sortKey === key ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((flight) => {
              const flightId = flight.id as FlightId;
              const shifted = flight.originalEta !== flight.currentEta;
              return (
                <tr
                  key={flight.id}
                  className={flightId === id ? "is-selected" : undefined}
                  onClick={() => choose(flightId)}
                >
                  <td>
                    <strong>{flight.flight}</strong>
                    <span className="ops-route">{flight.route}</span>
                  </td>
                  <td>
                    <b>{flight.gate}</b>
                  </td>
                  <td>{flight.originalEta}</td>
                  <td className={shifted ? "is-late" : undefined}>{flight.currentEta}</td>
                  <td>
                    <span className={`fm-status is-${statusTone(flight)}`} title={flight.status}>
                      {shortStatus(flight)}
                    </span>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5}>No flights match this search.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="fm-detail" data-testid="selected-flight">
        <div className="fm-identity">
          <p className="fm-flight-no">{selected.flight}</p>
          <p className="fm-kind">{selected.type === "departure" ? "Outbound flight" : "Inbound flight"} · Southwest</p>
          <span className={`fm-status is-${statusTone(selected)}`}>{shortStatus(selected)}</span>
          <div className="fm-route" aria-label={selected.route}>
            <div>
              <strong>{route.from}</strong>
              <span>{city(route.from)}</span>
            </div>
            <i aria-hidden="true">→</i>
            <div>
              <strong>{route.to}</strong>
              <span>{city(route.to)}</span>
            </div>
          </div>
          <button type="button" className="fm-text" onClick={() => onOpen(id)}>
            Open flight record
          </button>
        </div>

        <div className="fm-panel">
          <div className="fm-tabs" role="tablist" aria-label="Selected flight">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={tab === item.id ? "is-selected" : ""}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === "overview" ? (
            <div className="fm-overview" role="tabpanel">
              <dl>
                <div>
                  <dt>Assigned gate</dt>
                  <dd>{selected.gate}</dd>
                </div>
                <div>
                  <dt>Scheduled</dt>
                  <dd>{selected.originalEta}</dd>
                </div>
                <div>
                  <dt>Estimated</dt>
                  <dd className={late ? "is-late" : undefined}>{selected.currentEta}</dd>
                </div>
              </dl>
              <p className="fm-stand">
                <strong>{standCopy(selected, state)}</strong>
                {id === "sw412" && conflict.approved ? <span>Relocation pending</span> : null}
              </p>
            </div>
          ) : null}

          {tab === "passengers" ? (
            <div className="fm-list" role="tabpanel">
              {people.length === 0 ? <p className="fm-empty">No passengers are loaded for this flight.</p> : null}
              {people.map((passenger) => (
                <article key={passenger.id}>
                  <strong>{passenger.name}</strong>
                  <span>
                    Seat {passenger.seat} · group {passenger.boardingGroup} · gate {passenger.gate}
                  </span>
                  {passenger.connection ? (
                    <span>
                      {passenger.connection.flight} {passenger.connection.route} · {passenger.connection.departs}
                      {passenger.connection.missed ? " · missed" : ""}
                    </span>
                  ) : (
                    <span>No onward connection</span>
                  )}
                  {passenger.alerts[0] ? <span>{passenger.alerts[0]}</span> : null}
                </article>
              ))}
            </div>
          ) : null}

          {tab === "ai" ? (
            <div className="fm-list" role="tabpanel" data-testid="ai-review">
              {activeReview?.status === "running" ? <p className="fm-empty">Reviewing the selected areas…</p> : null}
              {activeReview?.status === "ready" ? (
                <>
                  <p className="fm-summary">{activeReview.summary}</p>
                  {activeReview.findings.map((finding) => (
                    <article key={finding.id}>
                      <strong>{finding.title}</strong>
                      <span>{finding.agent}</span>
                      <span>{finding.body}</span>
                    </article>
                  ))}
                  {canMove ? (
                    <button
                      type="button"
                      className="fm-primary"
                      disabled={busy}
                      onClick={() => {
                        onApproveGate();
                        setNotice("Gate change submitted for SW 412 → C19.");
                      }}
                    >
                      Approve reassignment
                    </button>
                  ) : null}
                </>
              ) : null}
              {!activeReview ? (
                <p className="fm-empty">Request an operational review to compare gate, passenger, and station findings for this flight.</p>
              ) : null}
            </div>
          ) : null}

          {tab === "history" ? (
            <div className="fm-list" role="tabpanel">
              {history.length === 0 ? <p className="fm-empty">No actions have been recorded for this flight.</p> : null}
              {history.map((event) => (
                <article key={event.id}>
                  <strong>{event.message}</strong>
                  <span>{[event.actor, event.clock].filter(Boolean).join(" · ")}</span>
                  {event.detail ? <span>{event.detail}</span> : null}
                </article>
              ))}
            </div>
          ) : null}

          <div className="fm-actions">
            <Tip text={moveReason}>
              <button type="button" className={canMove ? "fm-primary" : undefined} disabled={!canMove} onClick={() => { setPickedGate("C19"); setGatesOpen(true); }}>
                Change gate
              </button>
            </Tip>
            <Tip text={delayReason}>
              <button
                type="button"
                className={canDelay ? "fm-primary" : undefined}
                data-testid="ops-update-delay"
                disabled={!canDelay}
                onClick={() => {
                  onPublishDelay();
                  setNotice("Publishing the 25-minute delay on SW 2847.");
                }}
              >
                {busy && canDelay ? "Publishing…" : "Update delay"}
              </button>
            </Tip>
            <button type="button" onClick={() => onViewAircraft(id)}>
              View aircraft
            </button>
            <Tip text={noticesSent ? null : notifyReason}>
              <button type="button" disabled={!noticesSent} onClick={() => setTab("passengers")}>
                {noticesSent ? "Review notices" : "Notify passengers"}
              </button>
            </Tip>
            <button
              type="button"
              className={!canDelay && !canMove ? "fm-primary" : undefined}
              onClick={() => setReviewOpen(true)}
            >
              Request AI review
            </button>
          </div>
        </div>
      </div>

      {gatesOpen ? (
        <div className="fm-modal-back" onClick={() => setGatesOpen(false)}>
          <div className="fm-modal" role="dialog" aria-labelledby="gate-picker-title" onClick={(event) => event.stopPropagation()}>
            <h3 id="gate-picker-title">Change gate · {selected.flight}</h3>
            <ul className="fm-choices">
              {gateChoices.map((choice) => (
                <li key={choice.gateId}>
                  <button
                    type="button"
                    aria-pressed={pickedGate === choice.gateId}
                    disabled={!choice.offered}
                    title={choice.why ?? undefined}
                    onClick={() => setPickedGate(choice.gateId)}
                  >
                    <strong>{choice.gateId}</strong>
                    <span>{choice.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="fm-modal-actions">
              <button type="button" onClick={() => setGatesOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="fm-primary"
                disabled={pickedGate !== "C19" || !canMove}
                onClick={() => {
                  onApproveGate();
                  setGatesOpen(false);
                  setNotice("Gate change submitted for SW 412 → C19.");
                }}
              >
                Request C19
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {reviewOpen ? (
        <div className="fm-modal-back" onClick={() => setReviewOpen(false)}>
          <div className="fm-modal" role="dialog" aria-labelledby="review-title" onClick={(event) => event.stopPropagation()}>
            <h3 id="review-title">Request operational review</h3>
            <p>
              {selected.flight} · {selected.route}
            </p>
            <ul className="fm-choices">
              {AREAS.map((area) => {
                const checked = areas.includes(area.id);
                return (
                  <li key={area.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAreas((current) => (checked ? current.filter((item) => item !== area.id) : [...current, area.id]))
                        }
                      />
                      <span>
                        <strong>{area.label}</strong>
                        <em>{area.agent}</em>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="fm-count">{areas.length} analysis area{areas.length === 1 ? "" : "s"} selected</p>
            <div className="fm-modal-actions">
              <button type="button" onClick={() => setReviewOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="fm-primary"
                disabled={areas.length === 0}
                onClick={() => {
                  setReview({
                    flightId: id,
                    findings: findingsFor(selected, state, areas),
                    summary: summaryFor(selected, state),
                    status: "running",
                  });
                  setTab("ai");
                  setReviewOpen(false);
                  setNotice(null);
                }}
              >
                Run analysis
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function Tip({ text, children }: { text: string | null; children: ReactElement }) {
  if (!text) return children;
  return (
    <span className="fm-tip" data-tip={text}>
      {children}
    </span>
  );
}
