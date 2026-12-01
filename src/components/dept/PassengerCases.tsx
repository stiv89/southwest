import { useEffect, useState } from "react";
import type { DemoPassenger, SimulationState } from "../../lib/simulation/types";
import type { DemoRole } from "../../lib/shared-case";

type Bucket = "all" | "action" | "clear" | "rebooked";

const LOADED_OFFER = {
  flight: "SW 918",
  route: "MCI → LAS (via DEN)",
  departs: "17:40",
  gate: "B6",
  seat: "12D",
};

function bucketOf(passenger: DemoPassenger): Exclude<Bucket, "all"> {
  if (passenger.offerStatus === "accepted") return "rebooked";
  if (passenger.persona === "misconnect" && passenger.connection?.missed) return "action";
  return "clear";
}

function chip(passenger: DemoPassenger) {
  if (passenger.offerStatus === "accepted") return "Rebooked";
  if (passenger.hotelStatus === "claimed") return "Hotel claimed";
  if (passenger.offerStatus === "offered") return "Offer sent";
  if (passenger.hotelStatus === "offered") return "Hotel sent";
  if (passenger.connection?.missed) return "Needs rebooking";
  if (passenger.connection) return "Protected";
  return "Notified";
}

function statusLabel(passenger: DemoPassenger) {
  const bucket = bucketOf(passenger);
  if (bucket === "rebooked") return "Rebooked";
  if (bucket === "action") return "Needs action";
  if (passenger.connection) return "Protected";
  return "Notified";
}

function issue(passenger: DemoPassenger) {
  if (passenger.connection?.missed) return "Missed connection";
  if (passenger.connection) return "Connection not missed";
  if (passenger.alerts.some((alert) => alert.startsWith("Gate changed"))) return "Gate change";
  return passenger.flight;
}

function notice(passenger: DemoPassenger) {
  if (passenger.connection?.missed && passenger.offerStatus === "accepted") return "Accepted on the passenger phone.";
  if (passenger.hotelStatus === "claimed") return "Hotel claimed on the passenger phone. Rebooking and delay tickets stay hidden.";
  if (passenger.hotelStatus === "offered") return "A hotel stay is on the passenger phone. Waiting for the passenger to claim it.";
  if (passenger.connection?.missed && passenger.offerStatus === "offered") return "A recovery offer has been sent. Waiting for the passenger to accept.";
  if (passenger.connection?.missed) return "The loaded option has not been sent.";
  if (passenger.connection) return "No action needed. The connection was not missed.";
  if (passenger.alerts.some((alert) => alert.startsWith("Gate changed"))) return "The gate notice is already on the phone.";
  return "No passenger notice is waiting.";
}

function initials(name: string) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function ends(route: string) {
  const parts = route.split("→").map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 ? [parts[0], parts[parts.length - 1]] : null;
}

function pillClass(label: string) {
  if (label === "Protected" || label === "Rebooked" || label === "Notified") return "cs-pill is-ok";
  if (label === "Draft") return "cs-pill is-neutral";
  return "cs-pill";
}

export function PassengerCases({
  state,
  role,
  mode,
  onOfferNewFlight,
  onOpenRebooking,
  onOpenMessages,
  onOpenPassengerDemo,
  initialBucket = "all",
}: {
  state: SimulationState;
  role: DemoRole;
  mode: "affected" | "rebooking";
  onOfferNewFlight: (passengerId: string) => void;
  onOpenRebooking?: () => void;
  onOpenMessages?: (passengerId: string) => void;
  onOpenPassengerDemo?: () => void;
  initialBucket?: Bucket;
}) {
  const people = state.passengers.filter((passenger) => (mode === "rebooking" ? passenger.connection : true));
  const [bucket, setBucket] = useState<Bucket>(initialBucket);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(
    () => people.find((passenger) => bucketOf(passenger) === "action")?.id ?? people[0]?.id ?? null,
  );
  const [altsOpen, setAltsOpen] = useState(false);
  const visible = people.filter((passenger) => {
    if (bucket !== "all" && bucketOf(passenger) !== bucket) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${passenger.name} ${passenger.flight} ${passenger.connection?.flight ?? ""} ${passenger.connection?.route ?? ""}`.toLowerCase().includes(needle);
  });
  const counts = {
    action: people.filter((passenger) => bucketOf(passenger) === "action").length,
    clear: people.filter((passenger) => bucketOf(passenger) === "clear").length,
    rebooked: people.filter((passenger) => bucketOf(passenger) === "rebooked").length,
  };

  useEffect(() => {
    if (!visible.some((passenger) => passenger.id === selectedId)) setSelectedId(visible[0]?.id ?? null);
  }, [visible, selectedId]);

  const selected = people.find((passenger) => passenger.id === selectedId) ?? null;
  const offerBlock =
    role !== "customer-service"
      ? "Customer Service sends the offer."
      : selected?.hotelStatus === "claimed"
        ? "This passenger already claimed a hotel. The rebooking ticket stays off the phone."
        : "";
  const offer = selected?.offer ?? (selected?.connection?.missed ? LOADED_OFFER : null);
  const offerLive = Boolean(selected?.offer);

  return (
    <section className="page-screen cs-desk" aria-labelledby="passenger-cases-heading" data-testid={mode === "rebooking" ? "rebooking-list" : "affected-list"}>
      <header className="cs-heading">
        <div>
          <h2 id="passenger-cases-heading">{mode === "rebooking" ? "Rebooking" : "Affected passengers"}</h2>
          <p>{mode === "rebooking" ? "Manage recovery itineraries and passenger acceptance" : "Monitor passenger impact on SW 412"}</p>
        </div>
        <button type="button" onClick={() => setBucket("all")}>All passengers</button>
      </header>
      <div className="cs-stats">
        {(
          [
            ["action", "Needs action", counts.action, ""],
            ["clear", "Protected", counts.clear, "is-green"],
            ["rebooked", "Rebooked", counts.rebooked, "is-blue"],
          ] as const
        ).map(([id, label, value, dot]) => (
          <button key={id} type="button" className={bucket === id ? "cs-stat is-on" : "cs-stat"} aria-pressed={bucket === id} onClick={() => setBucket(id)}>
            <i className={`cs-dot ${dot}`} />
            <span><strong>{String(value).padStart(2, "0")}</strong><small>{label}</small></span>
          </button>
        ))}
      </div>
      <div className="cs-workspace">
        <div className="cs-panel">
          <div className="cs-listhead">
            <div className="cs-line">
              <h3>{mode === "rebooking" ? "Recovery queue" : "Passenger directory"}</h3>
              <small>{visible.length} {visible.length === 1 ? "item" : "items"}</small>
            </div>
            <input className="cs-search" value={query} placeholder="Search passengers…" aria-label="Search passengers" onChange={(event) => setQuery(event.target.value)} />
          </div>
          {visible.length === 0 ? <p className="cs-empty">No matching records.</p> : (
            <ul className="cs-entries">
              {visible.map((passenger) => {
                const label = chip(passenger);
                return (
                  <li key={passenger.id}>
                    <button type="button" className={passenger.id === selectedId ? "cs-entry is-on" : "cs-entry"} aria-pressed={passenger.id === selectedId} onClick={() => { setSelectedId(passenger.id); setAltsOpen(false); }}>
                      <span className="cs-avatar">{initials(passenger.name)}</span>
                      <span className="cs-copy"><strong>{passenger.name}</strong><small>{issue(passenger)}</small></span>
                      <span className={pillClass(label)}>{label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <article className="cs-panel cs-detail" data-testid="pax-detail">
          {!selected ? <p className="cs-empty">Select a passenger.</p> : mode === "rebooking" && selected.connection?.missed ? (
            <Recovery
              passenger={selected}
              offer={offer}
              offerLive={offerLive}
              offerBlock={offerBlock}
              altsOpen={altsOpen}
              onToggleAlts={() => setAltsOpen((open) => !open)}
              onOffer={() => onOfferNewFlight(selected.id)}
              onOpenPassengerDemo={onOpenPassengerDemo}
            />
          ) : (
            <PassengerCard
              passenger={selected}
              mode={mode}
              onOpenRebooking={onOpenRebooking}
              onOpenMessages={onOpenMessages}
            />
          )}
        </article>
      </div>
    </section>
  );
}

function PassengerCard({
  passenger,
  mode,
  onOpenRebooking,
  onOpenMessages,
}: {
  passenger: DemoPassenger;
  mode: "affected" | "rebooking";
  onOpenRebooking?: () => void;
  onOpenMessages?: (passengerId: string) => void;
}) {
  const label = statusLabel(passenger);
  return (
    <>
      <div className="cs-line">
        <div className="cs-person">
          <span className="cs-avatar">{initials(passenger.name)}</span>
          <div>
            <h3>{passenger.name}</h3>
            <small>Passenger · {passenger.flight}</small>
          </div>
        </div>
        <span className={pillClass(label)}>{label}</span>
      </div>
      <div className="cs-notice">
        <i className={passenger.connection?.missed ? "cs-dot" : "cs-dot is-green"} />
        <div>
          <strong>{issue(passenger)}</strong>
          <p>{notice(passenger)}</p>
        </div>
      </div>
      <Itinerary passenger={passenger} />
      {passenger.connection?.missed && mode === "affected" ? (
        <section className="cs-section">
          <div className="cs-line">
            <div>
              <h3>Recovery status</h3>
              <small>{passenger.offer ? `${chip(passenger)} · ${passenger.offer.flight}` : "No offer is on the record."}</small>
            </div>
            {onOpenRebooking ? <button type="button" className="cs-primary" onClick={onOpenRebooking}>Open rebooking</button> : null}
          </div>
        </section>
      ) : null}
      <div className="cs-actions">
        {onOpenMessages ? <button type="button" onClick={() => onOpenMessages(passenger.id)}>Send message</button> : null}
      </div>
    </>
  );
}

function Recovery({
  passenger,
  offer,
  offerLive,
  offerBlock,
  altsOpen,
  onToggleAlts,
  onOffer,
  onOpenPassengerDemo,
}: {
  passenger: DemoPassenger;
  offer: DemoPassenger["offer"] | typeof LOADED_OFFER | null;
  offerLive: boolean;
  offerBlock: string;
  altsOpen: boolean;
  onToggleAlts: () => void;
  onOffer: () => void;
  onOpenPassengerDemo?: () => void;
}) {
  const sent = passenger.offerStatus === "offered" || passenger.offerStatus === "accepted";
  const accepted = passenger.offerStatus === "accepted";
  const label = chip(passenger);
  return (
    <>
      <div className="cs-line">
        <div>
          <small className="cs-kicker">Recovery workspace</small>
          <h3>{passenger.name}</h3>
          <p>Missed connection · {passenger.flight} / {passenger.connection?.flight}</p>
        </div>
        <span className={pillClass(label)}>{label}</span>
      </div>
      <ol className="cs-steps">
        <li className="is-done">1 · Disruption identified</li>
        <li className={sent ? "is-done" : "is-current"}>2 · {sent ? "Offer sent" : "Send offer"}</li>
        <li className={accepted ? "is-done" : sent ? "is-current" : ""}>3 · {accepted ? "Accepted" : "Awaiting acceptance"}</li>
      </ol>
      <Itinerary passenger={passenger} />
      {offer ? (
        <section className="cs-section">
          <div className="cs-line">
            <h3>{offerLive ? "Recovery itinerary" : "Loaded option"}</h3>
            <span className={pillClass(label)}>{offerLive ? label : "Not sent"}</span>
          </div>
          <div className="cs-route">
            <div><strong>{ends(passenger.route)?.[0] ?? passenger.route}</strong><small>{offer.departs} departure</small></div>
            <i><span>{offer.route.includes("via") ? "via DEN" : offer.route}</span></i>
            <div><strong>{passenger.connection ? ends(passenger.connection.route)?.[1] : ""}</strong><small>{offer.flight}</small></div>
          </div>
          <dl className="cs-meta">
            <div><dt>Flight</dt><dd>{offer.flight}</dd></div>
            <div><dt>Gate</dt><dd>{offer.gate}</dd></div>
            <div><dt>Seat</dt><dd>{offer.seat}</dd></div>
          </dl>
        </section>
      ) : null}
      <div className="cs-notice">
        <i className={accepted ? "cs-dot is-green" : "cs-dot"} />
        <p>{notice(passenger)}</p>
      </div>
      {offerBlock ? <p className="cs-reason">{offerBlock}</p> : null}
      <div className="cs-actions">
        {passenger.offerStatus !== "accepted" && passenger.hotelStatus !== "claimed" ? (
          <button type="button" className="cs-primary" data-testid="offer-new-flight" disabled={Boolean(offerBlock) || passenger.offerStatus === "offered"} onClick={onOffer}>
            {passenger.offerStatus === "offered" ? "Offer sent" : "Offer flight"}
          </button>
        ) : null}
        <button type="button" onClick={onToggleAlts} disabled={accepted || passenger.hotelStatus === "claimed"}>View alternatives</button>
        {onOpenPassengerDemo ? <button type="button" onClick={onOpenPassengerDemo}>Open passenger demo</button> : null}
      </div>
      {altsOpen ? <p className="cs-reason">No other flight is loaded. SW 918 is the only option this desk can send.</p> : null}
    </>
  );
}

function Itinerary({ passenger }: { passenger: DemoPassenger }) {
  const origin = ends(passenger.route);
  const onward = passenger.connection ? ends(passenger.connection.route) : null;
  return (
    <section className="cs-section">
      <h3>Original itinerary</h3>
      <div className="cs-route">
        <div><strong>{origin?.[0] ?? passenger.route}</strong><small>{passenger.flight}</small></div>
        <i><span>→</span></i>
        <div><strong>{origin?.[1] ?? ""}</strong><small>{passenger.connection ? "Connection" : "Arrival"}</small></div>
        {onward ? (
          <>
            <i><span>→</span></i>
            <div><strong>{onward[1]}</strong><small>{passenger.connection?.flight}</small></div>
          </>
        ) : null}
      </div>
      <dl className="cs-meta">
        <div><dt>Seat</dt><dd>{passenger.seat}</dd></div>
        <div><dt>Gate</dt><dd>{passenger.gate}</dd></div>
        {passenger.connection ? (
          <div><dt>Connection</dt><dd className={passenger.connection.missed ? "is-warn" : ""}>{passenger.connection.missed ? "Missed" : `Departs ${passenger.connection.departs}`}</dd></div>
        ) : null}
      </dl>
    </section>
  );
}
