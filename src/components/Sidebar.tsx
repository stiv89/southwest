import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  DEFAULT_SCREEN,
  linksForRole,
  type DepartmentScreenId,
} from "../lib/department-nav";
import { ROLES, type DemoRole } from "../lib/shared-case";
import { ROLE_ICONS } from "./RoleSwitchOverlay";
import {
  IconActivity,
  IconAffectedPassengers,
  IconAlerts,
  IconAudit,
  IconDecision,
  IconFlightWatch,
  IconGateMap,
  IconMessages,
  IconOverview,
  IconRebooking,
  IconCheck,
  IconChevronRight,
  IconChevronsUpDown,
  IconSettings,
  IconSidebarToggle,
  IconTasks,
  IconWeather,
} from "./sidebar-icons";

const ICON_BY_SCREEN: Record<DepartmentScreenId, typeof IconGateMap> = {
  overview: IconOverview,
  "gate-map": IconGateMap,
  tasks: IconTasks,
  "flight-watch": IconFlightWatch,
  weather: IconWeather,
  alerts: IconAlerts,
  "affected-passengers": IconAffectedPassengers,
  rebooking: IconRebooking,
  messages: IconMessages,
  activity: IconActivity,
  decision: IconDecision,
  audit: IconAudit,
};

function RolePicker({
  role,
  collapsed,
  onRole,
  onNavigate,
  onOpenSettings,
}: {
  role: DemoRole;
  collapsed: boolean;
  onRole: (role: DemoRole) => void;
  onNavigate: (id: DepartmentScreenId) => void;
  onOpenSettings: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = ROLES.find((item) => item.id === role) ?? ROLES[0];
  const CurrentIcon = ROLE_ICONS[current.id];

  function closeMenu(focusTrigger = false) {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  }

  function choose(next: DemoRole) {
    closeMenu(true);
    if (next !== role) {
      onRole(next);
      onNavigate(DEFAULT_SCREEN[next]);
    }
  }

  useEffect(() => {
    if (!open) return;
    const currentItem = menuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    currentItem?.focus();
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  function onTriggerKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
      items[next]?.focus();
    }
    if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    }
    if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  const menu = open ? (
    <div
      id="dept-switch-menu"
      className="dept-menu"
      role="menu"
      aria-label="Department"
      ref={menuRef}
      onKeyDown={onMenuKey}
    >
      {ROLES.map((item) => {
        const Icon = ROLE_ICONS[item.id];
        const selected = item.id === role;
        return (
          <button
            key={item.id}
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            className={selected ? "is-current" : undefined}
            onClick={() => choose(item.id)}
          >
            <span className="dept-switch-icon" aria-hidden="true">
              <Icon className="sidebar-svg" />
            </span>
            <span>{item.label}</span>
            {selected ? <IconCheck className="dept-check" /> : null}
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <div className={`dept-switch${collapsed ? " is-collapsed" : ""}`} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="dept-switch-role"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="dept-switch-menu"
        aria-label={`${current.label}. Switch department.`}
        title={collapsed ? current.label : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKey}
      >
        <span className="dept-switch-icon" aria-hidden="true">
          <CurrentIcon className="sidebar-svg" />
        </span>
        {collapsed ? null : (
          <span className="dept-switch-copy">
            <strong>{current.label}</strong>
            <small>Switch department</small>
          </span>
        )}
        {collapsed ? null : <IconChevronsUpDown className="dept-chevrons" />}
      </button>
      {menu}
      {collapsed ? null : <div className="dept-switch-rule" />}
      <button
        type="button"
        className="dept-switch-settings"
        aria-label="Desk settings"
        title="Desk settings"
        data-testid={collapsed ? "open-desk-settings-collapsed" : "open-desk-settings"}
        onClick={onOpenSettings}
      >
        <IconSettings className="sidebar-svg" />
        {collapsed ? null : <span>Desk settings</span>}
        {collapsed ? null : <IconChevronRight className="dept-chevron" />}
      </button>
    </div>
  );
}

export function Sidebar({
  status,
  collapsed,
  onToggleCollapsed,
  role,
  onRole,
  activeId,
  pulseId,
  onPulse,
  onNavigate,
  onOpenSettings,
  alertAttention = 0,
}: {
  status: "Normal" | "Grounded";
  collapsed: boolean;
  onToggleCollapsed: () => void;
  role: DemoRole;
  onRole: (role: DemoRole) => void;
  activeId: DepartmentScreenId;
  pulseId: string | null;
  onPulse: (id: string) => void;
  onNavigate: (id: DepartmentScreenId) => void;
  onOpenSettings: () => void;
  alertAttention?: number;
}) {
  const panelClass = collapsed ? "sidebar-panel glass-rail" : "sidebar-panel";
  const links = linksForRole(role);

  const statusReadout = (
    <div className="sidebar-status-readout" role="status" aria-label={`Network status ${status}`}>
      <span className={`sidebar-rail-dot status-${status.toLowerCase()}`} aria-hidden="true" />
      <span className="sidebar-status-text">{status}</span>
    </div>
  );

  const footerExtras = (
    <RolePicker
      role={role}
      collapsed={collapsed}
      onRole={onRole}
      onNavigate={onNavigate}
      onOpenSettings={onOpenSettings}
    />
  );

  return (
    <aside className={collapsed ? "sidebar is-collapsed" : "sidebar"} aria-label="Icon navigation">
      <div className={panelClass}>
        <div className={`sidebar-header${collapsed ? " is-collapsed" : ""}`}>
          {!collapsed ? (
            <div className="sidebar-logo-wrap">
              <img
                src="/brand/southwest-logo.jpg"
                alt="Southwest Airlines"
                className="sidebar-logo"
                width={160}
                height={32}
              />
            </div>
          ) : null}
          <button
            type="button"
            className="sidebar-collapse-btn"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-pressed={collapsed}
            onClick={onToggleCollapsed}
          >
            <IconSidebarToggle className="sidebar-svg" />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Department">
          {collapsed ? null : <p className="sidebar-kicker">Workspace</p>}
          {links.map((link) => {
            const active = activeId === link.id;
            const pulse = pulseId === link.id;
            const Icon = ICON_BY_SCREEN[link.id];
            const disabled = !link.ready;
            return (
              <button
                key={link.id}
                type="button"
                title={disabled ? `${link.label} (coming soon)` : link.label}
                className={["sidebar-link", active ? "is-active" : "", pulse ? "is-pulse" : "", disabled ? "is-disabled" : ""]
                  .filter(Boolean)
                  .join(" ")}
                aria-current={active ? "true" : undefined}
                aria-label={link.id === "alerts" && alertAttention > 0 ? `${link.label}, ${alertAttention} open` : link.label}
                disabled={disabled}
                onClick={() => {
                  if (disabled) return;
                  onPulse(link.id);
                  onNavigate(link.id);
                }}
              >
                <span className="sidebar-link-icon" aria-hidden="true">
                  <Icon className="sidebar-svg" />
                </span>
                <span className="sidebar-link-label">{link.label}</span>
                {link.id === "alerts" && alertAttention > 0 ? <span className="sidebar-count">{alertAttention}</span> : null}
              </button>
            );
          })}
        </nav>

        {collapsed ? (
          <div className="sidebar-rail-logo-slot">
            <div className="sidebar-rail-logo" aria-hidden="true">
              <img
                src="/brand/southwest-logo.jpg"
                alt=""
                className="sidebar-rail-logo-img"
                width={160}
                height={32}
              />
            </div>
          </div>
        ) : null}

        {collapsed ? (
          <div className="sidebar-rail-footer">
            {statusReadout}
            {footerExtras}
          </div>
        ) : (
          <div className="sidebar-footer">
            {statusReadout}
            {footerExtras}
          </div>
        )}
      </div>
    </aside>
  );
}