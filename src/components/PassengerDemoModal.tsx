import { useEffect, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { IconHotel, IconRebooking, IconSimulateDelay } from "./sidebar-icons";

const EXIT_MS = 380;

export type PassengerDemoAction = "delay" | "rebooking" | "hotel";
export type TicketPushStatus = "ready" | "offered" | "accepted" | "claimed" | "blocked";

export function PassengerDemoModal({
  open,
  onClose,
  url,
  delayApplied,
  delayTargets,
  rebooking,
  hotel,
  busy,
  onDemoAction,
}: {
  open: boolean;
  onClose: () => void;
  url: string | null;
  delayApplied?: boolean;
  delayTargets: number;
  rebooking: TicketPushStatus;
  hotel: TicketPushStatus;
  busy?: boolean;
  onDemoAction: (action: PassengerDemoAction) => void;
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!open || !url) {
      setQr(null);
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(url, { margin: 1, width: 220, color: { dark: "#111b40", light: "#ffffff" } }).then((dataUrl) => {
      if (!cancelled) setQr(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [open, url]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = window.setTimeout(() => setVisible(true), 20);
      return () => window.clearTimeout(frame);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  const delayBlocked = delayTargets === 0;
  const rebookingBlocked = rebooking === "accepted" || rebooking === "blocked";
  const hotelBlocked = hotel === "claimed" || hotel === "blocked";

  return (
    <div
      className={`modal-backdrop passenger-demo-backdrop${visible ? " is-open" : ""}`}
      role="presentation"
      onClick={onClose}
    >
      <div
        className={`modal-card passenger-demo-modal${visible ? " is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="passenger-demo-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <h2 id="passenger-demo-title">Passenger Demo</h2>
          <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close">
            Close
          </button>
        </header>
        <p>Scan on each phone. Participants receive a unique boarding pass. Reload keeps the same pass.</p>
        {qr ? (
          <img src={qr} alt="QR code to join passenger demo" className="passenger-demo-qr" />
        ) : (
          <p className="empty">Preparing QR…</p>
        )}
        {url ? (
          <p className="passenger-demo-url">
            <a href={url} target="_blank" rel="noreferrer">
              {url}
            </a>
          </p>
        ) : null}
        <div className="passenger-demo-actions">
          <p>Push a wallet ticket. You can send delay again. Rebooking and hotel stay off a phone once that passenger accepts.</p>
          <DemoPushButton
            testId="simulate-delay-demo"
            icon={<IconSimulateDelay className="desk-action-icon" />}
            label={busy ? "Publishing…" : delayBlocked ? "Delay published" : delayApplied ? "Send delay notice" : "Simulate delay"}
            meta={delayApplied ? "Again" : "+25 min"}
            variant="dispatch"
            disabled={busy || delayBlocked}
            onClick={() => onDemoAction("delay")}
          />
          <DemoPushButton
            testId="send-rebooking-demo"
            icon={<IconRebooking className="desk-action-icon" />}
            label={rebooking === "accepted" ? "Rebooked" : rebooking === "blocked" ? "Hotel already claimed" : rebooking === "offered" ? "Send rebooking again" : "Send rebooking"}
            meta="SW 918"
            variant="passenger"
            disabled={busy || rebookingBlocked}
            onClick={() => onDemoAction("rebooking")}
          />
          <DemoPushButton
            testId="send-hotel-demo"
            icon={<IconHotel className="desk-action-icon" />}
            label={hotel === "claimed" ? "Hotel claimed" : hotel === "blocked" ? "Already rebooked" : hotel === "offered" ? "Send hotel again" : "Send hotel"}
            meta="1 night"
            variant="hotel"
            disabled={busy || hotelBlocked}
            onClick={() => onDemoAction("hotel")}
          />
        </div>
      </div>
    </div>
  );
}

function DemoPushButton({
  icon,
  label,
  meta,
  variant,
  disabled,
  onClick,
  testId,
}: {
  icon: ReactNode;
  label: string;
  meta: string;
  variant: "dispatch" | "passenger" | "hotel";
  disabled?: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      className={`desk-action desk-action--${variant}`}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      {icon}
      <span>{label}</span>
      <span className="desk-action-meta">{meta}</span>
    </button>
  );
}
