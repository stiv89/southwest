import { useEffect, useMemo, useRef, useState } from "react";
import { EXTENDED_AGENT_KEYS, EXTENDED_AGENT_LABELS } from "../lib/agent-slots";
import {
  DEFAULT_DESK_PREFERENCES,
  PUTER_MODEL_OPTIONS,
  type DeskAppearance,
  clearSimulationSessionStorage,
  isDeskAdmin,
  lockDeskAdmin,
  type DeskPreferences,
  unlockDeskAdmin,
} from "../lib/desk-preferences";
import { OUTAGE_TOOL_NAME } from "../lib/constants";
import type { DepartmentScreenId } from "../lib/department-nav";
import { setOutageEnabled } from "../orchestration/orchestrator";
import type { DemoSnapshot } from "../types/contracts";
import { IconClose } from "./sidebar-icons";

type Draft = {
  approver: string;
  stepDelayMs: number;
  puterModel: string;
  appearance: DeskAppearance;
  extendedAgents: DeskPreferences["extendedAgents"];
  outageEnabled: boolean;
};

function draftFrom(preferences: DeskPreferences, approver: string, outageEnabled: boolean): Draft {
  return {
    approver,
    stepDelayMs: preferences.stepDelayMs,
    puterModel: preferences.puterModel,
    appearance: preferences.appearance,
    extendedAgents: { ...preferences.extendedAgents },
    outageEnabled,
  };
}

function sameDraft(a: Draft, b: Draft) {
  return JSON.stringify(a) === JSON.stringify(b);
}

type SectionId =
  | "general"
  | "agents"
  | "ground-stop"
  | "records"
  | "admin-access"
  | "admin-orchestrator"
  | "admin-session"
  | "admin-ai";

const SECTION_META: {
  id: SectionId;
  label: string;
  blurb: string;
  keywords: string;
  admin?: boolean;
}[] = [
  {
    id: "general",
    label: "General",
    blurb: "Appearance, the name on approvals, and agent playback speed.",
    keywords: "approver playback speed delay appearance theme light dark system",
  },
  {
    id: "agents",
    label: "Extended agents",
    blurb: "Choose which support agents run after customer service.",
    keywords: "scheduling communications compliance safety maintenance orchestrator",
  },
  {
    id: "ground-stop",
    label: "Ground stop lab",
    blurb: "Arm a simulated tool outage for the next agent run.",
    keywords: "outage diversion options ground stop demo",
  },
  {
    id: "records",
    label: "Records",
    blurb: "Open decision and audit views from the desk.",
    keywords: "activity decision audit history approval",
  },
  {
    id: "admin-access",
    label: "Admin access",
    blurb: "Unlock sensitive classroom controls for this browser tab.",
    keywords: "admin pin password instructor",
    admin: true,
  },
  {
    id: "admin-orchestrator",
    label: "Agent demo",
    blurb: "Reset the ground-stop agent sequence.",
    keywords: "reset orchestrator demo",
    admin: true,
  },
  {
    id: "admin-session",
    label: "Incident session",
    blurb: "Clear the shared gate-incident session on this machine.",
    keywords: "simulation session reload classroom",
    admin: true,
  },
  {
    id: "admin-ai",
    label: "Ops Intelligence model",
    blurb: "Puter model used for intake and agent narration.",
    keywords: "puter ai model gpt claude",
    admin: true,
  },
];

export function DeskSettingsModal({
  open,
  onClose,
  preferences,
  onPreferences,
  approver,
  onApprover,
  snapshot,
  onSnapshot,
  agentsRunning,
  onNavigate,
  onResetDemo,
}: {
  open: boolean;
  onClose: () => void;
  preferences: DeskPreferences;
  onPreferences: (next: DeskPreferences) => void;
  approver: string;
  onApprover: (name: string) => void;
  snapshot: DemoSnapshot;
  onSnapshot: (next: DemoSnapshot) => void;
  agentsRunning: boolean;
  onNavigate: (id: DepartmentScreenId) => void;
  onResetDemo: () => void;
}) {
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<SectionId>("general");
  const [admin, setAdmin] = useState(isDeskAdmin);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [draft, setDraft] = useState(() => draftFrom(preferences, approver, snapshot.outageEnabled));
  const [saved, setSaved] = useState(() => draftFrom(preferences, approver, snapshot.outageEnabled));

  const wasOpen = useRef(false);
  useEffect(() => {
    if (!open) {
      wasOpen.current = false;
      return;
    }
    if (wasOpen.current) return;
    wasOpen.current = true;
    const next = draftFrom(preferences, approver, snapshot.outageEnabled);
    setDraft(next);
    setSaved(next);
    setAdmin(isDeskAdmin());
    setQuery("");
    setSection("general");
    setPin("");
    setPinError(null);
    setToast("");
  }, [open, preferences, approver, snapshot.outageEnabled]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const nav = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SECTION_META.filter((item) => {
      if (item.admin && !admin) return item.id === "admin-access";
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.blurb.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
      );
    });
  }, [query, admin]);

  useEffect(() => {
    if (nav.length > 0 && !nav.some((item) => item.id === section)) {
      setSection(nav[0].id);
    }
  }, [nav, section]);

  if (!open) return null;

  const canEditAgents = snapshot.phase === "idle" || snapshot.phase === "incomplete";
  const canEditOutage = canEditAgents && !agentsRunning;
  const active = SECTION_META.find((item) => item.id === section) ?? SECTION_META[0];

  const dirty = !sameDraft(draft, saved);

  function patchDraft(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function save() {
    onApprover(draft.approver);
    onPreferences({
      stepDelayMs: draft.stepDelayMs,
      puterModel: draft.puterModel,
      appearance: draft.appearance,
      extendedAgents: { ...draft.extendedAgents },
    });
    if (draft.outageEnabled !== snapshot.outageEnabled) {
      onSnapshot(setOutageEnabled(snapshot, draft.outageEnabled));
    }
    setSaved(draft);
    setToast("Settings saved");
    window.setTimeout(() => setToast(""), 2200);
  }

  function unlock() {
    if (unlockDeskAdmin(pin)) {
      setAdmin(true);
      setPinError(null);
      setPin("");
      setSection("admin-orchestrator");
      return;
    }
    setPinError("Incorrect admin code.");
  }

  return (
    <div className="desk-modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="desk-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="desk-modal-title"
        onClick={(event) => event.stopPropagation()}
        data-testid="desk-settings-modal"
      >
        <aside className="desk-modal-nav" aria-label="Settings sections">
          <div className="desk-modal-nav-head">
            <h2 id="desk-modal-title">Desk settings</h2>
          </div>
          <label className="desk-modal-search">
            <span className="visually-hidden">Search settings</span>
            <input
              type="search"
              placeholder="Search settings"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              data-testid="settings-search"
            />
          </label>
          <nav className="desk-modal-nav-list">
            {nav.length === 0 ? <p className="desk-modal-nav-note">No matching settings.</p> : null}
            {nav.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === section ? "is-active" : undefined}
                aria-current={item.id === section ? "page" : undefined}
                onClick={() => setSection(item.id)}
              >
                {item.label}
                {item.admin ? <em>Admin</em> : null}
              </button>
            ))}
          </nav>
          <p className="desk-modal-nav-note">{admin ? "Admin unlocked for this tab." : "Sensitive changes need admin."}</p>
        </aside>

        <div className="desk-modal-main">
          <header className="desk-modal-main-head">
            <div>
              <h3>{active.label}</h3>
              <p>{active.blurb}</p>
            </div>
            <button type="button" className="desk-modal-close" onClick={onClose} aria-label="Close settings">
              <IconClose className="desk-modal-close-icon" />
            </button>
          </header>
          <div className="desk-modal-body">

          {section === "general" ? (
            <div className="desk-modal-section">
              <div className="desk-group">
                <div className="desk-setting">
                  <div>
                    <strong>Appearance</strong>
                    <small>Light, dark, or match this computer.</small>
                  </div>
                  <select
                    aria-label="Appearance"
                    value={draft.appearance}
                    data-testid="settings-appearance"
                    onChange={(event) => patchDraft({ appearance: event.target.value as DeskAppearance })}
                  >
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                    <option value="system">System</option>
                  </select>
                </div>
                <div className="desk-setting">
                  <div>
                    <strong>Approver name</strong>
                    <small>Shown on simulated approvals.</small>
                  </div>
                  <input
                    type="text"
                    aria-label="Approver name"
                    value={draft.approver}
                    onChange={(event) => patchDraft({ approver: event.target.value })}
                    maxLength={48}
                    data-testid="settings-approver"
                  />
                </div>
                <div className="desk-setting desk-setting-range">
                  <div>
                    <strong>Agent step delay <em>{draft.stepDelayMs} ms</em></strong>
                    <small>Time between simulated agent steps.</small>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2000}
                    step={50}
                    aria-label="Agent step delay"
                    value={draft.stepDelayMs}
                    onChange={(event) => patchDraft({ stepDelayMs: Number(event.target.value) })}
                    data-testid="settings-step-delay"
                  />
                  <div className="desk-ticks"><span>Instant</span><span>1 s</span><span>2 s</span></div>
                </div>
              </div>
            </div>
          ) : null}

          {section === "agents" ? (
            <div className="desk-modal-section">
              {canEditAgents ? null : (
                <p className="desk-modal-warn">Wait until agents finish before changing who runs on the next sequence.</p>
              )}
              <ul className="desk-toggle-list">
                {EXTENDED_AGENT_KEYS.map((key) => (
                  <li key={key}>
                    <label className="desk-setting">
                      <span>
                        <strong>{EXTENDED_AGENT_LABELS[key]}</strong>
                        <small>Runs after customer service on the ground-stop demo.</small>
                      </span>
                      <input
                        className="desk-switch"
                        type="checkbox"
                        aria-label={EXTENDED_AGENT_LABELS[key]}
                        checked={draft.extendedAgents[key] !== false}
                        disabled={!canEditAgents}
                        onChange={(event) =>
                          patchDraft({
                            extendedAgents: { ...draft.extendedAgents, [key]: event.target.checked },
                          })
                        }
                      />
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {section === "ground-stop" ? (
            <div className="desk-modal-section">
              {canEditOutage ? null : (
                <p className="desk-modal-warn">Outage arms only apply before the next agent run starts.</p>
              )}
              <label className="desk-setting">
                <span>
                  <strong>Simulate tool outage</strong>
                  <small>
                    Next run fails when Flight Operations calls <code>{OUTAGE_TOOL_NAME}</code>.
                  </small>
                </span>
                <input
                  className="desk-switch"
                  type="checkbox"
                  aria-label="Simulate tool outage"
                  checked={draft.outageEnabled}
                  disabled={!canEditOutage}
                  onChange={(event) => patchDraft({ outageEnabled: event.target.checked })}
                  data-testid="settings-outage"
                />
              </label>
              <p className="desk-notice">These controls never affect live airline operations.</p>
            </div>
          ) : null}

          {section === "records" ? (
            <div className="desk-modal-section desk-modal-links">
              <button
                type="button"
                onClick={() => {
                  onNavigate("activity");
                  onClose();
                }}
              >
                Activity
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigate("decision");
                  onClose();
                }}
              >
                Decision
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigate("audit");
                  onClose();
                }}
              >
                Audit
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    approver: "Demo Dispatcher",
                    stepDelayMs: DEFAULT_DESK_PREFERENCES.stepDelayMs,
                    puterModel: DEFAULT_DESK_PREFERENCES.puterModel,
                    appearance: "light",
                    extendedAgents: { ...DEFAULT_DESK_PREFERENCES.extendedAgents },
                    outageEnabled: false,
                  })
                }
              >
                Restore defaults
              </button>
            </div>
          ) : null}

          {section === "admin-access" ? (
            <div className="desk-modal-section">
              {admin ? (
                <>
                  <p className="desk-modal-ok">Admin is active in this browser tab.</p>
                  <button
                    type="button"
                    className="desk-modal-danger"
                    onClick={() => {
                      lockDeskAdmin();
                      setAdmin(false);
                      setSection("admin-access");
                    }}
                  >
                    Lock admin
                  </button>
                </>
              ) : (
                <>
                  <p>Instructors use admin to reset the agent demo or clear the shared incident session.</p>
                  <label className="desk-field">
                    <span>Admin code</span>
                    <input
                      type="password"
                      value={pin}
                      onChange={(event) => {
                        setPin(event.target.value);
                        setPinError(null);
                      }}
                      autoComplete="off"
                      data-testid="settings-admin-pin"
                    />
                  </label>
                  {pinError ? <p className="desk-modal-error">{pinError}</p> : null}
                  <button type="button" className="desk-modal-primary" onClick={unlock} data-testid="settings-admin-unlock">
                    Unlock admin
                  </button>
                </>
              )}
            </div>
          ) : null}

          {section === "admin-orchestrator" && admin ? (
            <div className="desk-modal-section">
              <p>Clears the ground-stop agent sequence, audit trail, and recommendation for a fresh class run.</p>
              <button
                type="button"
                className="desk-modal-danger"
                disabled={agentsRunning}
                onClick={() => {
                  onResetDemo();
                  onClose();
                }}
                data-testid="settings-reset-demo"
              >
                Reset agent demo
              </button>
            </div>
          ) : null}

          {section === "admin-session" && admin ? (
            <div className="desk-modal-section">
              <p>
                Starts a new gate-incident session. Simulate Delay is available again, and phones need to scan the new QR.
              </p>
              <button
                type="button"
                className="desk-modal-danger"
                onClick={() => {
                  void fetch("/api/simulation/reset", { method: "POST" }).finally(() => {
                    clearSimulationSessionStorage();
                    window.location.reload();
                  });
                }}
                data-testid="settings-clear-session"
              >
                Clear incident session &amp; reload
              </button>
            </div>
          ) : null}

          {section === "admin-ai" && admin ? (
            <div className="desk-modal-section">
              <label className="desk-field">
                <span>Puter model</span>
                <select
                  value={draft.puterModel}
                  onChange={(event) => patchDraft({ puterModel: event.target.value })}
                  data-testid="settings-puter-model"
                >
                  {PUTER_MODEL_OPTIONS.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="desk-modal-secondary"
                onClick={() => patchDraft({ puterModel: DEFAULT_DESK_PREFERENCES.puterModel })}
              >
                Restore default model
              </button>
            </div>
          ) : null}
          </div>
          <footer className="desk-modal-footer">
            <span>{dirty ? "Unsaved changes" : "All changes saved"}</span>
            <button type="button" className="desk-modal-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="desk-modal-primary" disabled={!dirty} onClick={save}>Save changes</button>
          </footer>
        </div>
      </div>
      {toast ? <p className="desk-toast" role="status">{toast}</p> : null}
    </div>
  );
}