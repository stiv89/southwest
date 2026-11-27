import { IconSimulateDelay } from "./sidebar-icons";

export function SimulateDelayButton({
  applied,
  busy,
  onClick,
  testId = "simulate-delay",
}: {
  applied?: boolean;
  busy?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className="desk-action desk-action--dispatch"
      disabled={applied || busy}
      onClick={onClick}
      data-testid={testId}
    >
      <IconSimulateDelay className="desk-action-icon" />
      <span>{busy ? "Publishing…" : applied ? "Delay published" : "Simulate Delay"}</span>
      <span className="desk-action-meta">+25 min</span>
    </button>
  );
}
