import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { SimulateDelayButton } from "./SimulateDelayButton";

const EXIT_MS = 380;

export function PassengerDemoModal({
  open,
  onClose,
  url,
  delayApplied,
  delayBusy,
  onSimulateDelay,
}: {
  open: boolean;
  onClose: () => void;
  url: string | null;
  delayApplied?: boolean;
  delayBusy?: boolean;
  onSimulateDelay: () => void;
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
        <div className="passenger-demo-delay">
          <SimulateDelayButton
            applied={delayApplied}
            busy={delayBusy}
            onClick={onSimulateDelay}
            testId="simulate-delay-demo"
          />
          <p>Publishes the inbound delay so Station Ops and the phones see the gate conflict.</p>
        </div>
      </div>
    </div>
  );
}
