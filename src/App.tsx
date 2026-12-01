import { useCallback, useEffect, useRef, useState } from "react";
import { AuditLog } from "./components/AuditLog";
import { DecisionPanel } from "./components/DecisionPanel";
import { AffectedPassengers } from "./components/dept/AffectedPassengers";
import { Overview } from "./components/dept/Overview";
import { Alerts } from "./components/dept/Alerts";
import { FlightWatch } from "./components/dept/FlightWatch";
import { FlightRecordModal, type FlightPanelId } from "./components/dept/FlightRecordModal";
import { Weather } from "./components/dept/Weather";
import { GateMap } from "./components/dept/GateMap";
import { StationTasks } from "./components/dept/StationTasks";
import { Header } from "./components/Header";
import { Messages } from "./components/dept/Messages";
import { Rebooking } from "./components/dept/Rebooking";
import { PassengerDemoModal, type PassengerDemoAction, type TicketPushStatus } from "./components/PassengerDemoModal";
import { RoleSwitchOverlay } from "./components/RoleSwitchOverlay";
import { Sidebar } from "./components/Sidebar";
import { SimulationActivity } from "./components/SimulationActivity";
import { DeskSettingsModal } from "./components/DeskSettingsModal";
import { FloatingScenarioDock, type IntakeMessage } from "./components/FloatingScenarioDock";
import {
  enabledExtendedAgentKeys,
  loadDeskPreferences,
  saveDeskPreferences,
  watchDeskAppearance,
  type DeskPreferences,
} from "./lib/desk-preferences";
import { DEFAULT_SCREEN, type DepartmentScreenId } from "./lib/department-nav";
import { deskPath, parseDeskPath } from "./lib/desk-url";
import { emptySharedCase, type DemoRole } from "./lib/shared-case";
import type { DeskMode, GateRevision } from "./lib/flight-board";
import { useLiveDesk } from "./lib/useLiveDesk";
import { attentionCount } from "./lib/simulation/alert-center";
import { useSimulationSession } from "./lib/simulation/client";
import type { DemoPassenger, SimulationState } from "./lib/simulation/types";
import type { RampSelection } from "./components/dept/RampScene";
import { ensurePuterSession, intakeProblemWithPuter, narrateWithPuter } from "./lib/puter";
import { getDashboardModel } from "./orchestration/dashboard";
import {
  approvePlan,
  canRun,
  createInitialSnapshot,
  rejectPlan,
  recordIntakeMessage,
  resetDemo,
  runAgents,
  selectScenario,
} from "./orchestration/orchestrator";
import type { DemoSnapshot } from "./types/contracts";
import { scenario } from "./scenarios/mci-ground-stop";

function recoveredPassenger(passenger: DemoPassenger) {
  return passenger.offerStatus === "accepted" || passenger.hotelStatus === "claimed";
}

function passengerDemoStatus(state: SimulationState | null): {
  delayApplied: boolean;
  delayTargets: number;
  rebooking: TicketPushStatus;
  hotel: TicketPushStatus;
} {
  if (!state) return { delayApplied: false, delayTargets: 0, rebooking: "ready", hotel: "ready" };
  const delayApplied = state.flights.some((flight) => flight.id === "sw2847" && flight.delayApplied);
  const delayTargets = state.passengers.filter((passenger) => !recoveredPassenger(passenger)).length;
  const misconnect = state.passengers.filter((passenger) => passenger.persona === "misconnect");
  const rebooking: TicketPushStatus =
    misconnect.length === 0
      ? "blocked"
      : misconnect.every((passenger) => passenger.offerStatus === "accepted")
        ? "accepted"
        : misconnect.every((passenger) => passenger.hotelStatus === "claimed")
          ? "blocked"
          : misconnect.some((passenger) => passenger.offerStatus === "offered")
            ? "offered"
            : "ready";
  const hotel: TicketPushStatus =
    misconnect.length === 0
      ? "blocked"
      : misconnect.every((passenger) => passenger.hotelStatus === "claimed")
        ? "claimed"
        : misconnect.every((passenger) => passenger.offerStatus === "accepted")
          ? "blocked"
          : misconnect.some((passenger) => passenger.hotelStatus === "offered")
            ? "offered"
            : "ready";
  return { delayApplied, delayTargets, rebooking, hotel };
}

function matchesDemoScenario(text: string): boolean {
  const paxPattern = `${scenario.passengers}\\s+passengers`;
  return new RegExp(
    `ground\\s*stop|mci|a31|kansas\\s*city|airport\\s+closed|diversion|den\\s*→?\\s*mci|${paxPattern}`,
    "i",
  ).test(text);
}

export function App() {
  const located = parseDeskPath(window.location.pathname);
  const [snapshot, setSnapshot] = useState(createInitialSnapshot);
  const [deskMode, setDeskMode] = useState<DeskMode>("normal");
  const [, setGate] = useState<GateRevision | null>(null);
  const [approver, setApprover] = useState("Demo Dispatcher");
  const runId = useRef(0);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [isMobileLayout, setIsMobileLayout] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 900px)").matches : false,
  );
  const [activeScreen, setActiveScreen] = useState<DepartmentScreenId>(
    located?.screen ?? DEFAULT_SCREEN.dispatch,
  );
  const [role, setRole] = useState<DemoRole>(located?.role ?? "dispatch");
  const [, setSharedCase] = useState(emptySharedCase);
  const [navPulseId, setNavPulseId] = useState<string | null>(null);
  const [scenarioDockOpen, setScenarioDockOpen] = useState(false);
  const [intakeMessages, setIntakeMessages] = useState<IntakeMessage[]>([]);
  const [intakeBusy, setIntakeBusy] = useState(false);
  const [passengerDemoOpen, setPassengerDemoOpen] = useState(false);
  const [messageFor, setMessageFor] = useState<string | null>(null);
  const [paxBucket, setPaxBucket] = useState<"all" | "action" | "clear" | "rebooked">("all");
  const clearMessageFor = useCallback(() => setMessageFor(null), []);
  const [simBusy, setSimBusy] = useState(false);
  const intakeId = useRef(0);
  const prevPhaseRef = useRef(snapshot.phase);
  const sim = useSimulationSession();
  const [watchFocus, setWatchFocus] = useState<RampSelection | null>(null);
  const [taskFocus, setTaskFocus] = useState<string | null>(null);
  const [panelFlight, setPanelFlight] = useState<FlightPanelId | null>(null);
  const [locateRequest, setLocateRequest] = useState<{ id: FlightPanelId; token: number } | null>(null);

  function openFlightPanel(id: FlightPanelId) {
    setPanelFlight(id);
    setWatchFocus({ kind: "flight", id });
  }

  function locateFlight(id: FlightPanelId) {
    setWatchFocus({ kind: "flight", id });
    setLocateRequest({ id, token: Date.now() });
    navigate("flight-watch");
  }
  const [deskPrefs, setDeskPrefs] = useState<DeskPreferences>(() => loadDeskPreferences());
  useEffect(() => watchDeskAppearance(deskPrefs.appearance), [deskPrefs.appearance]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 900px)");
    const sync = () => setIsMobileLayout(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const pulseNav = useCallback((id: string) => {
    setNavPulseId(id);
    window.setTimeout(() => setNavPulseId((current) => (current === id ? null : current)), 420);
  }, []);
  const model = getDashboardModel(snapshot);
  const live = useLiveDesk();

  const navigate = useCallback((id: DepartmentScreenId) => {
    setActiveScreen(id);
    mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const historyReady = useRef(false);
  useEffect(() => {
    const path = deskPath(role, activeScreen);
    if (window.location.pathname !== path) {
      const update = historyReady.current ? "pushState" : "replaceState";
      window.history[update](null, "", path);
    }
    historyReady.current = true;
  }, [role, activeScreen]);

  useEffect(() => {
    function onPop() {
      const next = parseDeskPath(window.location.pathname);
      if (!next) return;
      setRole(next.role);
      setActiveScreen(next.screen);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const prev = prevPhaseRef.current;
    const next = snapshot.phase;
    prevPhaseRef.current = next;
    if (prev === next) return;
    if (next === "awaiting_decision") navigate("decision");
    else if (next === "running") navigate("activity");
    else if (next === "decided") navigate(DEFAULT_SCREEN[role]);
  }, [snapshot.phase, navigate, role]);

  function publishDelay() {
    setSimBusy(true);
    void sim.simulateDelay().finally(() => setSimBusy(false));
  }

  function publishPassengerDemo(action: PassengerDemoAction) {
    setSimBusy(true);
    void sim.publishPassengerDemo(action).finally(() => setSimBusy(false));
  }

  function renderScreen() {
    if (!sim.state) {
      return (
        <section className="card card--panel">
          <p className="lede">{sim.loading ? "Connecting incident session…" : sim.error ?? "Simulation unavailable."}</p>
        </section>
      );
    }

    switch (activeScreen) {
      case "gate-map":
        return (
          <GateMap
            state={sim.state}
            onOpenFlight={openFlightPanel}
            onOpenTask={(taskId) => {
              setTaskFocus(taskId);
              navigate("tasks");
            }}
          />
        );
      case "tasks":
        return (
          <StationTasks
            state={sim.state}
            role={role}
            onCompleteTask={(taskId) => void sim.completeStationTask(taskId)}
            onApproveGate={() => void sim.approveGateChange()}
            onRejectGate={() => void sim.rejectGateChange()}
            onOpenFlight={openFlightPanel}
            onDesk={(body) => sim.updateTaskDesk(body)}
            focusTaskId={taskFocus}
          />
        );
      case "flight-watch":
        return (
          <FlightWatch
            state={sim.state}
            role={role}
            initialSelection={watchFocus}
            actionBusy={simBusy}
            onPublishDelay={publishDelay}
            onApproveGate={() => void sim.approveGateChange()}
            onRejectGate={() => void sim.rejectGateChange()}
            onCompleteTask={(taskId) => void sim.completeStationTask(taskId)}
            onOfferFlight={(id) => void sim.offerNewFlight(id)}
            onOpenFlight={openFlightPanel}
            locateRequest={locateRequest}
          />
        );
      case "weather":
        return (
          <Weather
            state={sim.state}
            role={role}
            onOpenFlight={openFlightPanel}
            onRecordWeatherNote={(note) => sim.recordWeatherNote(note)}
          />
        );
      case "alerts":
        return (
          <Alerts
            state={sim.state}
            role={role}
            onOpenFlight={openFlightPanel}
            onApproveGate={() => sim.approveGateChange()}
            onRejectGate={() => sim.rejectGateChange()}
            onCompleteTask={(taskId) => sim.completeStationTask(taskId)}
            onOfferFlight={(passengerId) => sim.offerNewFlight(passengerId)}
            onDesk={(body) => sim.updateAlertDesk(body)}
            onOpenTask={role === "station-ops" ? (taskId) => { setTaskFocus(taskId); navigate("tasks"); } : undefined}
            onOpenMap={role === "station-ops" ? () => navigate("gate-map") : undefined}
            onOpenPassengers={role === "customer-service" ? () => navigate("affected-passengers") : undefined}
          />
        );
      case "overview":
        return (
          <Overview
            state={sim.state}
            role={role}
            onOpen={(screen, bucket) => {
              if (bucket) setPaxBucket(bucket);
              navigate(screen);
            }}
            onOpenFlight={openFlightPanel}
            onOpenTask={(taskId) => {
              setTaskFocus(taskId);
              navigate("tasks");
            }}
          />
        );
      case "affected-passengers":
        return (
          <AffectedPassengers
            state={sim.state}
            role={role}
            onOfferNewFlight={(id) => void sim.offerNewFlight(id)}
            onOpenRebooking={() => navigate("rebooking")}
            onOpenMessages={(id) => { setMessageFor(id); navigate("messages"); }}
            initialBucket={paxBucket}
          />
        );
      case "rebooking":
        return (
          <Rebooking
            state={sim.state}
            role={role}
            onOfferNewFlight={(id) => void sim.offerNewFlight(id)}
            onOpenPassengerDemo={() => setPassengerDemoOpen(true)}
            initialBucket={paxBucket}
          />
        );
      case "messages":
        return <Messages state={sim.state} role={role} onDesk={(body) => sim.updatePassengerMessages(body)} focusPassengerId={messageFor} onFocusConsumed={clearMessageFor} />;
      case "activity":
        return (
          <SimulationActivity
            events={sim.state.activity}
            state={sim.state}
            snapshot={snapshot}
            onReviewRecommendation={() => {
              if (role === "station-ops") navigate("gate-map");
              else if (role === "customer-service") navigate("affected-passengers");
              else {
                openFlightPanel("sw412");
                navigate("flight-watch");
              }
            }}
            onOpenAlerts={() => navigate("alerts")}
            onRetry={() => void runAgentsFrom(snapshot)}
          />
        );
      case "decision":
        return (
          <DecisionPanel
            snapshot={snapshot}
            approver={approver}
            onApprover={setApprover}
            onApprove={() => setSnapshot(approvePlan(snapshot, approver))}
            onReject={() => setSnapshot(rejectPlan(snapshot, approver))}
          />
        );
      case "audit":
        return <AuditLog events={snapshot.audit} />;
      default:
        return null;
    }
  }

  async function runAgentsFrom(start: DemoSnapshot) {
    if (!canRun(start)) return;
    const id = runId.current + 1;
    runId.current = id;
    let sessionError = "";
    try {
      await ensurePuterSession();
    } catch (error) {
      sessionError = error instanceof Error ? error.message : "Puter sign-in was not completed.";
    }
    if (runId.current !== id) return;
    const finalSnapshot = await runAgents(start, {
      stepDelayMs: deskPrefs.stepDelayMs,
      enabledExtendedAgents: enabledExtendedAgentKeys(deskPrefs),
      narrate: sessionError ? async () => Promise.reject(new Error(sessionError)) : narrateWithPuter,
      onUpdate: (next) => {
        if (runId.current === id) setSnapshot(next);
      },
    });
    if (runId.current === id) setSnapshot(finalSnapshot);
  }

  function onDeskModeChange(mode: DeskMode) {
    setDeskMode(mode);
    if (mode === "late") setGate({ from: "B12", to: "B18", status: "proposed" });
    else setGate(null);

    if (mode !== "ground-stop") return;

    setSnapshot((current) => {
      const next = selectScenario(current, scenario.id);
      if (canRun(next)) void runAgentsFrom(next);
      return next;
    });
  }

  async function onSendIntake(text: string) {
    const userId = `intake-${(intakeId.current += 1)}`;
    const autoLoadDemo = matchesDemoScenario(text) && currentCanSelectScenario(snapshot);
    setIntakeMessages((messages) => [...messages, { id: userId, role: "user", text }]);
    setIntakeBusy(true);
    try {
      await ensurePuterSession();
      const reply = await intakeProblemWithPuter(text, {
        phase: snapshot.phase,
        scenarioSelected: snapshot.scenarioId === scenario.id,
      });
      setIntakeMessages((messages) => [
        ...messages,
        { id: `intake-${(intakeId.current += 1)}`, role: "assistant", text: reply },
      ]);
      let runAfter: DemoSnapshot | null = null;
      setSnapshot((current) => {
        let next = recordIntakeMessage(current, text, reply);
        if (autoLoadDemo && currentCanSelectScenario(next)) {
          next = selectScenario(next, scenario.id);
          if (canRun(next)) runAfter = next;
        }
        return next;
      });
      if (autoLoadDemo) {
        setDeskMode("ground-stop");
        setScenarioDockOpen(true);
        if (runAfter) void runAgentsFrom(runAfter);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Puter intake failed.";
      setIntakeMessages((messages) => [
        ...messages,
        { id: `intake-${(intakeId.current += 1)}`, role: "assistant", text: message },
      ]);
    } finally {
      setIntakeBusy(false);
    }
  }

  function currentCanSelectScenario(current: ReturnType<typeof createInitialSnapshot>) {
    return current.phase !== "running" && current.scenarioId === null;
  }

  function onResetDemo() {
    runId.current += 1;
    setSnapshot(resetDemo());
    setDeskMode("normal");
    setGate(null);
    setIntakeMessages([]);
    setRole("dispatch");
    setSharedCase(emptySharedCase());
    navigate(DEFAULT_SCREEN.dispatch);
  }

  const incidentActive = sim.state?.incidentActive ?? true;
  const demoStatus = passengerDemoStatus(sim.state);

  return (
    <div
      className={
        [
          "app-shell",
          model.status === "Grounded" ? "is-grounded" : "",
          !isMobileLayout && sidebarCollapsed ? "sidebar-collapsed" : "",
          incidentActive ? "is-incident-active" : "",
        ]
          .filter(Boolean)
          .join(" ")
      }
    >
      <RoleSwitchOverlay role={role} />
      <Sidebar
        status={deskMode === "ground-stop" ? "Grounded" : incidentActive ? "Grounded" : "Normal"}
        collapsed={isMobileLayout ? false : sidebarCollapsed}
        onToggleCollapsed={() => {
          if (isMobileLayout) return;
          setSidebarCollapsed((value) => !value);
        }}
        role={role}
        onRole={setRole}
        activeId={activeScreen}
        pulseId={navPulseId}
        onPulse={pulseNav}
        onNavigate={(id) => {
          setPaxBucket("all");
          navigate(id);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        alertAttention={sim.state ? attentionCount(sim.state, role) : 0}
      />
      <div className="app-main" ref={mainScrollRef}>
        <div className="dashboard-chrome">
          <Header
            role={role}
            clock={live.timeLabel}
            deskMode={deskMode}
            simulation={sim.state}
            onOpenPassengerDemo={() => setPassengerDemoOpen(true)}
          />
        </div>
        <div className="dashboard-frame">
          <main className="screen-stage" aria-live="polite">
            {renderScreen()}
          </main>
        </div>
        <p className="desk-footnote">
          Classroom simulation. Not a dispatch or safety system. Live weather is observational. No live airline or passenger operations.
        </p>
      </div>
      <FloatingScenarioDock
        open={scenarioDockOpen}
        onOpenChange={setScenarioDockOpen}
        model={model}
        running={snapshot.phase === "running"}
        deskMode={deskMode}
        delayApplied={sim.state?.flights.some((flight) => flight.id === "sw2847" && flight.delayApplied) ?? false}
        delayBusy={simBusy}
        onSimulateDelay={publishDelay}
        onDeskMode={onDeskModeChange}
        onReset={onResetDemo}
        intakeMessages={intakeMessages}
        intakeBusy={intakeBusy}
        onSendIntake={(text) => void onSendIntake(text)}
      />
      {sim.state && panelFlight ? (
        <FlightRecordModal
          flightId={panelFlight}
          state={sim.state}
          role={role}
          busy={simBusy}
          onClose={() => setPanelFlight(null)}
          onChangeFlight={openFlightPanel}
          onLocate={locateFlight}
          onPublishDelay={publishDelay}
          onApproveGate={() => void sim.approveGateChange()}
          onRejectGate={() => void sim.rejectGateChange()}
          onCompleteTask={(taskId) => void sim.completeStationTask(taskId)}
          onOfferFlight={(id) => void sim.offerNewFlight(id)}
        />
      ) : null}
      <PassengerDemoModal
        open={passengerDemoOpen}
        onClose={() => setPassengerDemoOpen(false)}
        url={sim.passengerUrl}
        delayApplied={demoStatus.delayApplied}
        delayTargets={demoStatus.delayTargets}
        rebooking={demoStatus.rebooking}
        hotel={demoStatus.hotel}
        busy={simBusy}
        onDemoAction={publishPassengerDemo}
      />
      <DeskSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        preferences={deskPrefs}
        onPreferences={(next) => setDeskPrefs(saveDeskPreferences(next))}
        approver={approver}
        onApprover={setApprover}
        snapshot={snapshot}
        onSnapshot={setSnapshot}
        agentsRunning={snapshot.phase === "running"}
        onNavigate={navigate}
        onResetDemo={onResetDemo}
      />
    </div>
  );
}