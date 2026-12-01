import { useEffect, useMemo, useState } from "react";
import {
  acceptPassengerOffer,
  claimPassengerHotel,
  joinPassengerSession,
  passengerStorageKey,
} from "../lib/simulation/client";
import type { DemoPassenger } from "../lib/simulation/types";
import "../passenger.css";

function params() {
  const query = new URLSearchParams(window.location.search);
  return { sessionId: query.get("session") ?? "" };
}

function usePassengerSession(sessionId: string) {
  const [passenger, setPassenger] = useState<DemoPassenger | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setError("Missing session. Scan the QR from the operations dashboard.");
      return;
    }
    const stored = localStorage.getItem(passengerStorageKey(sessionId));
    void joinPassengerSession(sessionId, stored)
      .then((result) => {
        localStorage.setItem(passengerStorageKey(sessionId), result.token);
        setToken(result.token);
        setPassenger(result.passenger);
        setReady(true);
      })
      .catch((joinError) => {
        setError(joinError instanceof Error ? joinError.message : "Could not join session.");
      });
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !ready) return;
    const source = new EventSource(`/api/simulation/events?sessionId=${encodeURIComponent(sessionId)}`);
    source.onmessage = () => {
      try {
        const currentToken = localStorage.getItem(passengerStorageKey(sessionId));
        if (!currentToken) return;
        void fetch(`/api/simulation/passenger?sessionId=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(currentToken)}`)
          .then((res) => res.json())
          .then((body: { passenger: DemoPassenger }) => setPassenger(body.passenger))
          .catch(() => undefined);
      } catch {
        /* ignore */
      }
    };
    return () => source.close();
  }, [sessionId, ready]);

  return { passenger, token, error, setPassenger };
}

const CITIES: Record<string, string> = {
  MCI: "Kansas City",
  DEN: "Denver",
  PHX: "Phoenix",
  DAL: "Dallas",
  LAS: "Las Vegas",
  STL: "St. Louis",
  BNA: "Nashville",
  MDW: "Chicago",
  AUS: "Austin",
  OMA: "Omaha",
};

function splitRoute(route: string) {
  const [from = "", to = ""] = route.split("→").map((part) => part.trim());
  return { from, to };
}

function barcodeWidths(seed: string) {
  let hash = 0;
  for (const char of seed) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return Array.from({ length: 42 }, (_, index) => {
    const bit = (hash >> (index % 24)) & 1;
    const extra = (hash >> ((index * 3) % 16)) & 1;
    return bit + extra + 1;
  });
}

function TerminalDirections({ fromGate, toGate }: { fromGate: string; toGate: string }) {
  return (
    <div className="wallet-directions" aria-label={`Walking route from ${fromGate} to ${toGate}`}>
      <svg viewBox="0 0 320 120" className="wallet-directions-svg">
        <path d="M20 60 H120" stroke="currentColor" strokeWidth="4" />
        <circle cx="20" cy="60" r="8" fill="currentColor" />
        <text x="16" y="90" fontSize="12">
          {fromGate}
        </text>
        <path d="M120 60 Q 200 20 300 60" stroke="var(--sw-blue)" strokeWidth="4" fill="none" />
        <circle cx="300" cy="60" r="8" fill="var(--sw-blue)" />
        <text x="286" y="90" fontSize="12">
          {toGate}
        </text>
      </svg>
    </div>
  );
}

function recoveredPassenger(passenger: DemoPassenger) {
  return passenger.offerStatus === "accepted" || passenger.hotelStatus === "claimed";
}

function walletBanner(passenger: DemoPassenger) {
  if (passenger.offerStatus === "accepted") {
    return passenger.alerts.find((alert) => alert.startsWith("You're confirmed")) ?? `You're confirmed on ${passenger.flight}.`;
  }
  if (passenger.hotelStatus === "claimed") return null;
  if (passenger.offerStatus === "offered" || passenger.hotelStatus === "offered" || passenger.delayTicket) {
    return passenger.alerts.find((alert) => alert.startsWith("Gate changed")) ?? null;
  }
  return passenger.alerts[0] ?? null;
}

export function PassengerApp() {
  const { sessionId } = params();
  const { passenger, token, error, setPassenger } = usePassengerSession(sessionId);
  const [showDirections, setShowDirections] = useState(false);
  const [busy, setBusy] = useState(false);

  const recovered = passenger ? recoveredPassenger(passenger) : false;
  const banner = passenger ? walletBanner(passenger) : null;
  const prevGate = useMemo(() => (passenger?.gate === "C19" ? "C14" : null), [passenger?.gate]);
  const route = passenger ? splitRoute(passenger.route) : { from: "", to: "" };
  const bars = passenger ? barcodeWidths(`${passenger.id}-${passenger.seat}-${passenger.gate}`) : [];
  const showDelayTicket = Boolean(passenger?.delayTicket) && !recovered;
  const showRebooking = passenger?.offer && passenger.offerStatus === "offered" && passenger.hotelStatus !== "claimed";
  const showHotel = Boolean(passenger?.hotel) && passenger?.hotelStatus === "offered" && passenger.offerStatus !== "accepted";

  async function onAcceptOffer() {
    if (!token || !sessionId) return;
    setBusy(true);
    try {
      const result = await acceptPassengerOffer(sessionId, token);
      setPassenger(result.passenger);
    } finally {
      setBusy(false);
    }
  }

  async function onClaimHotel() {
    if (!token || !sessionId) return;
    setBusy(true);
    try {
      const result = await claimPassengerHotel(sessionId, token);
      setPassenger(result.passenger);
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <main className="passenger-shell">
        <p className="alert">{error}</p>
      </main>
    );
  }

  if (!passenger) {
    return (
      <main className="passenger-shell">
        <p className="lede">Loading boarding pass…</p>
      </main>
    );
  }

  return (
    <main className="passenger-shell">
      <header className="passenger-top">
        <span className="passenger-wallet-kicker">Wallet</span>
        <span className="passenger-demo-tag">Classroom demo</span>
      </header>

      {banner ? (
        <div className="wallet-banner" role="status" aria-live="polite">
          {banner}
        </div>
      ) : null}

      <div className="wallet-stage">
        <article className="wallet-pass" data-testid="boarding-pass">
          <header className="wallet-pass-head">
            <img src="/brand/southwest-logo.jpg" alt="Southwest" className="wallet-logo" />
            <div className="wallet-head-flight">
              <span>Flight</span>
              <strong>{passenger.flight}</strong>
            </div>
          </header>
          <div className="wallet-body">
            <div className="wallet-cities">
              <div>
                <strong>{route.from}</strong>
                <span>{CITIES[route.from] ?? "Origin"}</span>
              </div>
              <span className="wallet-route-mark" aria-hidden="true">
                <svg viewBox="0 0 64 24" className="wallet-route-svg">
                  <path d="M2 14h36" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  <path d="M34 8l10 6-10 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                </svg>
              </span>
              <div className="is-end">
                <strong>{route.to}</strong>
                <span>{CITIES[route.to] ?? "Destination"}</span>
              </div>
            </div>
            <div className="wallet-primary">
              <div>
                <span>Gate</span>
                <strong key={passenger.gate} className="wallet-gate" data-testid="wallet-gate">
                  {passenger.gate}
                </strong>
              </div>
              <div className="is-end">
                <span>Seat</span>
                <strong className="wallet-seat">{passenger.seat}</strong>
              </div>
            </div>
            <dl className="wallet-facts">
              <div>
                <dt>Passenger</dt>
                <dd>{passenger.name}</dd>
              </div>
              <div>
                <dt>Group</dt>
                <dd>{passenger.boardingGroup}</dd>
              </div>
              <div>
                <dt>Boarding ends</dt>
                <dd>{passenger.boardingEnds}</dd>
              </div>
            </dl>
            {passenger.connection && !passenger.connection.missed ? (
              <section className="wallet-connection">
                <h2>Connection</h2>
                <p>
                  {passenger.connection.flight} · departs {passenger.connection.departs}
                </p>
                <p>
                  Gate {passenger.connection.gate} · ~{passenger.connection.walkMinutes} min walk
                </p>
              </section>
            ) : null}
          </div>
          <div className="wallet-stub">
            <div className="wallet-barcode" aria-hidden="true">
              {bars.map((width, index) => (
                <span key={index} style={{ width }} />
              ))}
            </div>
            <p>SOUTHWEST · {passenger.flight.replace(" ", "")} · {passenger.seat}</p>
          </div>
        </article>
      </div>

      {passenger.persona === "terminal" && prevGate ? (
        <button type="button" className="btn btn-primary wallet-btn" onClick={() => setShowDirections((v) => !v)}>
          Get Directions
        </button>
      ) : null}
      {showDirections && prevGate ? <TerminalDirections fromGate={prevGate} toGate={passenger.gate} /> : null}

      {showDelayTicket ? (
        <section className="wallet-ticket wallet-ticket--delay" data-testid="delay-ticket" key={`delay-${passenger.walletPulse ?? 0}`}>
          <h2>Delay notice</h2>
          <p>{passenger.delayTicket}</p>
        </section>
      ) : null}

      {showRebooking && passenger.offer ? (
        <section className="wallet-offer" data-testid="rebooking-ticket" key={`rebook-${passenger.walletPulse ?? 0}`}>
          <h2>New flight offer</h2>
          <p>
            {passenger.offer.flight} · {passenger.offer.route}
          </p>
          <p>
            Departs {passenger.offer.departs} · Gate {passenger.offer.gate}
          </p>
          <button type="button" className="btn btn-primary wallet-btn" disabled={busy} onClick={() => void onAcceptOffer()}>
            Accept New Flight
          </button>
        </section>
      ) : null}

      {showHotel && passenger.hotel ? (
        <section className="wallet-ticket wallet-ticket--hotel" data-testid="hotel-ticket" key={`hotel-${passenger.walletPulse ?? 0}`}>
          <h2>Hotel stay</h2>
          <p className="wallet-ticket-title">{passenger.hotel.name}</p>
          <p>
            {passenger.hotel.nights} night · {passenger.hotel.checkIn} · {passenger.hotel.milesFromMci} mi from MCI
          </p>
          <p>Confirmation {passenger.hotel.confirmation}{passenger.hotel.shuttle ? " · shuttle" : ""}</p>
          <button type="button" className="btn btn-primary wallet-btn" disabled={busy} onClick={() => void onClaimHotel()}>
            Claim hotel
          </button>
        </section>
      ) : null}
    </main>
  );
}