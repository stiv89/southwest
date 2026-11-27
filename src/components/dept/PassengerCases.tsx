import { useEffect, useState } from "react";
import type { DemoPassenger, SimulationState } from "../../lib/simulation/types";
import { ROLE_LABEL, type DemoRole } from "../../lib/shared-case";

type Bucket = "action" | "clear" | "rebooked";

const LOADED_OFFER = {
  flight: "SW 918",
  route: "MCI → LAS (via DEN)",
  departs: "17:40",
  gate: "B6",
  seat: "12D",
};

function bucketOf(passenger: DemoPassenger): Bucket {
  if (passenger.offerStatus === "accepted") return "rebooked";
  if (passenger.persona === "misconnect" && passenger.connection?.missed) return "action";
  return "clear";
}

function chip(bucket: Bucket, passenger: DemoPassenger) {
  if (bucket === "rebooked") return "Rebooked";
  if (passenger.offerStatus === "offered") return "Offer sent";
  if (bucket === "action") return "Needs rebooking";
  if (passenger.connection) return "Protected";
  return "Notified";
}

function subtitle(passenger: DemoPassenger) {
  if (passenger.connection?.missed) return `Missed connection · ${passenger.connection.route}`;
  if (passenger.connection) return `${passenger.connection.flight} still protected`;
  return `${passenger.flight} · seat ${passenger.seat}`;
}

export function PassengerCases({
  state,
  role,
  mode,
  onOfferNewFlight,
}: {
  state: SimulationState;
  role: DemoRole;
  mode: "affected" | "rebooking";
  onOfferNewFlight: (passengerId: string) => void;
}) {
  const people = state.passengers.filter((passenger) => (mode === "rebooking" ? passenger.connection : true));
  const [bucket, setBucket] = useState<Bucket>("action");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [altsOpen, setAltsOpen] = useState(false);
  const visible = people.filter((passenger) => {
    if (bucketOf(passenger) !== bucket) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${passenger.name} ${passenger.flight} ${passenger.connection?.flight ?? ""}`.toLowerCase().includes(needle);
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
  const offerBlock = role === "customer-service" ? "" : "Customer Service sends the offer.";
  const offer = selected?.offer;

  return (
    <section className="page-screen ac-screen" aria-labelledby="passenger-cases-heading" data-testid={mode === "rebooking" ? "rebooking-list" : "affected-list"}>
      <header className="fw-head">
        <div>
          <h2 id="passenger-cases-heading">{mode === "rebooking" ? "Rebooking" : "Affected passengers"}</h2>
          <p>{mode === "rebooking" ? "Manage disrupted passenger itineraries" : "Passengers on SW 412 in this incident"}</p>
        </div>
        <span className="wx-source">{ROLE_LABEL[role]}</span>
      </header>
      <div className="ac-kpis ac-kpis-3">
        {(
          [
            ["action", "Needs action", counts.action],
            ["clear", "Protected", counts.clear],
            ["rebooked", "Rebooked", counts.rebooked],
          ] as const
        ).map(([id, label, value]) => (
          <button key={id} type="button" className={bucket === id ? "ac-kpi is-on" : "ac-kpi"} aria-pressed={bucket === id} onClick={() => setBucket(id)}>
            <strong>{String(value).padStart(2, "0")}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="ac-split">
        <div className="ac-inbox">
          <input value={query} placeholder="Search" aria-label="Search passengers" onChange={(event) => setQuery(event.target.value)} />
          <div className="ac-tabs">
            {(["action", "clear", "rebooked"] as const).map((id) => (
              <button key={id} type="button" aria-pressed={bucket === id} onClick={() => setBucket(id)}>
                {id === "action" ? "Needs action" : id === "clear" ? "Protected" : "Rebooked"}
              </button>
            ))}
          </div>
          {visible.length === 0 ? <p className="ac-empty">No passengers in this list.</p> : (
            <ul className="ac-list">
              {visible.map((passenger) => (
                <li key={passenger.id}>
                  <button type="button" className={passenger.id === selectedId ? "ac-row is-on" : "ac-row"} aria-pressed={passenger.id === selectedId} onClick={() => { setSelectedId(passenger.id); setAltsOpen(false); }}>
                    <span>
                      <strong>{passenger.name}</strong>
                      <em>{subtitle(passenger)}</em>
                    </span>
                    <span className="ac-row-meta"><b>{chip(bucketOf(passenger), passenger)}</b></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <article className="ac-detail" data-testid="pax-detail">
          {!selected ? <p className="ac-empty">Select a passenger.</p> : (
            <>
              <h3>{selected.name}</h3>
              <p className="ac-hero">{selected.connection?.missed ? "Missed connection" : selected.connection ? "Protected" : "Gate change"}</p>
              <p className="ac-kicker">Original itinerary</p>
              <p className="ac-state">{selected.connection ? `${selected.flight} → ${selected.connection.flight}` : selected.flight}</p>
              <p className="ac-state">{selected.connection ? `${selected.route} · ${selected.connection.route}` : selected.route}</p>
              <p className="ac-state">Seat {selected.seat} · Gate {selected.gate}</p>
              {selected.connection?.missed ? (
                <>
                  <p className="ac-kicker">Loaded option</p>
                  <p className="ac-hero ac-hero-sm">{offer?.flight ?? LOADED_OFFER.flight}</p>
                  <p className="ac-state">{offer?.route ?? LOADED_OFFER.route}</p>
                  <p className="ac-state">Departs {offer?.departs ?? LOADED_OFFER.departs} · Gate {offer?.gate ?? LOADED_OFFER.gate} · Seat {offer?.seat ?? LOADED_OFFER.seat}</p>
                  <p className="ac-next">{selected.offerStatus === "accepted" ? "Accepted on the passenger phone." : selected.offerStatus === "offered" ? "Waiting for the passenger to accept." : "Next: send this option"}</p>
                  {selected.offerStatus !== "accepted" ? (
                    <button
                      type="button"
                      className="ac-primary"
                      data-testid="offer-new-flight"
                      disabled={Boolean(offerBlock) || selected.offerStatus === "offered"}
                      onClick={() => onOfferNewFlight(selected.id)}
                    >
                      {selected.offerStatus === "offered" ? "Offer sent" : "Offer flight"}
                    </button>
                  ) : null}
                  {offerBlock ? <p className="ac-reason">{offerBlock}</p> : null}
                  <div className="ac-secondary">
                    <button type="button" onClick={() => setAltsOpen((open) => !open)}>View alternatives</button>
                  </div>
                  {altsOpen ? <p className="ac-reason">No other flight is loaded. SW 918 is the only option this desk can send.</p> : null}
                </>
              ) : (
                <p className="ac-next">{selected.connection ? "No action needed. The connection was not missed." : selected.alerts.some((alert) => alert.startsWith("Gate changed")) ? "The gate notice is already on the phone." : "No passenger notice is waiting."}</p>
              )}
            </>
          )}
        </article>
      </div>
    </section>
  );
}
