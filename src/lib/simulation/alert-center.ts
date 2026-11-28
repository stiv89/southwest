import type { AlertHistoryItem } from "./alert-incident";
import { buildGateIncident } from "./alert-incident";
import type { AlertDeskRecord, DemoPassenger, SimulationActivityEvent, SimulationState, WeatherNote } from "./types";

export type AlertSeverity = "critical" | "warning" | "info";
export type AlertLifecycle = "detected" | "analyzing" | "awaiting-approval" | "in-progress" | "resolved";
export type AlertCategory = "gate" | "weather" | "passenger" | "coordination";
export type AlertSpecialist = "Aircraft & Route Planning" | "Customer Service" | "Scheduling" | "Communications" | "Compliance / Safety";

export interface OperationalAlert {
  id: string;
  code: string;
  title: string;
  severity: AlertSeverity;
  category: AlertCategory;
  lifecycle: AlertLifecycle;
  flights: string;
  flightIds: ("sw412" | "sw2847")[];
  department: "Dispatch" | "Station Ops" | "Customer Service";
  detectedAt: string;
  summary: string;
  impact: string;
  checklist: { label: string; done: boolean }[];
  facts: string[];
  specialist: AlertSpecialist;
  close: string;
  history: AlertHistoryItem[];
  taskId?: string;
  passengerId?: string;
  fileable: boolean;
  sourceLabel: string;
}

export type { AlertDeskRecord };

const CODES: Record<string, string> = {
  "gate-c14": "ALT-001",
  "relocate-sw412": "ALT-002",
  "task-signage": "ALT-003",
  "task-ramp": "ALT-004",
  "pax-sam": "ALT-005",
  "pax-jordan": "ALT-006",
};

function clockOf(events: SimulationActivityEvent[], message: string, fallback = "") {
  return events.find((event) => event.message === message)?.clock || fallback;
}

function historyFor(events: SimulationActivityEvent[], messages: Set<string>): AlertHistoryItem[] {
  return [...events]
    .reverse()
    .filter((event) => messages.has(event.message))
    .map((event) => ({
      id: event.id,
      clock: event.clock || "",
      actor: event.actor || "",
      title: event.message,
      change: event.detail,
    }));
}

function noticesSent(state: SimulationState) {
  return state.passengers.some((passenger) => passenger.alerts.some((alert) => alert.startsWith("Gate changed")));
}

function passengerAlert(passenger: DemoPassenger, delayApplied: boolean): OperationalAlert | null {
  if (passenger.persona === "misconnect" && passenger.connection?.missed) {
    const accepted = passenger.offerStatus === "accepted";
    const offered = passenger.offerStatus === "offered" || accepted;
    return {
      id: "pax-sam",
      code: CODES["pax-sam"],
      title: `Missed connection · ${passenger.name}`,
      severity: accepted ? "info" : "warning",
      category: "passenger",
      lifecycle: accepted ? "resolved" : offered ? "in-progress" : "detected",
      flights: `${passenger.flight} · ${passenger.connection.flight}`,
      flightIds: ["sw412"],
      department: "Customer Service",
      detectedAt: "12:20",
      summary: `${passenger.name} misses ${passenger.connection.flight} ${passenger.connection.route} at ${passenger.connection.departs}.`,
      impact: accepted
        ? `Accepted ${passenger.offer?.flight ?? "the new flight"} on the passenger device.`
        : offered
          ? `${passenger.offer?.flight ?? "A new flight"} was sent. The passenger still has to accept it.`
          : "No rebooking offer has been sent.",
      checklist: [
        { label: "Connection marked missed", done: true },
        { label: "Rebooking offer sent", done: offered },
        { label: "Passenger accepted on device", done: accepted },
      ],
      facts: [
        `${passenger.name} is on ${passenger.flight} and misses ${passenger.connection.flight}.`,
        offered ? `Offer status: ${passenger.offerStatus}.` : "No offer is on the passenger record.",
      ],
      specialist: "Customer Service",
      close: "The passenger accepts on the device. This desk cannot close the connection before that.",
      history: [],
      passengerId: passenger.id,
      fileable: false,
      sourceLabel: "Classroom scenario",
    };
  }
  if (passenger.persona === "connection" && delayApplied) {
    return {
      id: "pax-jordan",
      code: CODES["pax-jordan"],
      title: `Tight connection · ${passenger.name}`,
      severity: "info",
      category: "passenger",
      lifecycle: "detected",
      flights: `${passenger.flight} · ${passenger.connection?.flight ?? ""}`.trim(),
      flightIds: ["sw412"],
      department: "Customer Service",
      detectedAt: "12:24",
      summary: passenger.connection
        ? `${passenger.connection.flight} ${passenger.connection.route} departs ${passenger.connection.departs}. Walk ${passenger.connection.walkMinutes} min.`
        : "A connection is on the record.",
      impact: "The connection is tight. It is not marked missed, and no rebooking is loaded.",
      checklist: [
        { label: "Delay published", done: true },
        { label: "Connection marked missed", done: false },
      ],
      facts: [`${passenger.name} remains a monitored connection, not a misconnect.`],
      specialist: "Customer Service",
      close: "Nothing on this record can be closed. The connection was not missed.",
      history: [],
      passengerId: passenger.id,
      fileable: false,
      sourceLabel: "Classroom scenario",
    };
  }
  return null;
}

function weatherAlert(note: WeatherNote, index: number): OperationalAlert {
  return {
    id: `weather-${note.id}`,
    code: `ALT-W${index + 1}`,
    title: `${note.station} weather note`,
    severity: "info",
    category: "weather",
    lifecycle: "detected",
    flights: "SW 2847 · SW 412",
    flightIds: ["sw2847", "sw412"],
    department: "Dispatch",
    detectedAt: note.clock || "",
    summary: note.summary,
    impact: note.source === "live"
      ? "Live observation. Classroom flights are not live traffic."
      : "Scenario note. It does not confirm a weather impact.",
    checklist: [
      { label: "Note published", done: true },
      { label: "Weather impact confirmed", done: false },
    ],
    facts: [note.summary, note.source === "live" ? "Source: live observation." : "Source: classroom scenario."],
    specialist: "Aircraft & Route Planning",
    close: "Filing the notice does not clear a flight or confirm a weather impact.",
    history: [],
    fileable: true,
    sourceLabel: note.source === "live" ? "Live observation" : "Classroom scenario",
  };
}

export function buildOperationalAlerts(state: SimulationState): OperationalAlert[] {
  const alerts: OperationalAlert[] = [];
  const inbound = state.flights.find((flight) => flight.id === "sw2847");
  const departure = state.flights.find((flight) => flight.id === "sw412");
  const incident = buildGateIncident(state);
  const conflict = state.gateConflict;

  if (incident) {
    const awaiting = conflict.detected && !conflict.approved && !conflict.rejected;
    alerts.push({
      id: "gate-c14",
      code: CODES["gate-c14"],
      title: incident.title,
      severity: awaiting ? "warning" : "info",
      category: "gate",
      lifecycle: awaiting ? "awaiting-approval" : "resolved",
      flights: incident.flights,
      flightIds: ["sw2847", "sw412"],
      department: "Station Ops",
      detectedAt: clockOf(state.activity, "Gate conflict opened", incident.updated),
      summary: conflict.reason || incident.nextAction,
      impact: conflict.approved
        ? "The C19 assignment is approved. This closes the schedule conflict, not the physical stand."
        : conflict.rejected
          ? "The C19 proposal was rejected. SW 412 stays at C14."
          : "Station Ops still has to approve or reject C19.",
      checklist: [
        { label: "Delay published", done: Boolean(inbound?.delayApplied) },
        { label: "Gate decision recorded", done: conflict.approved || Boolean(conflict.rejected) },
        { label: "Passenger updates published", done: noticesSent(state) },
      ],
      facts: [incident.flightContext, incident.proposalLabel, incident.nextAction],
      specialist: "Aircraft & Route Planning",
      close: conflict.approved
        ? "The schedule decision is already recorded. Reopening it is not available in this session."
        : "Station Ops approves or rejects the proposal. That is the close for this alert.",
      history: incident.history,
      fileable: false,
      sourceLabel: "Classroom scenario",
    });
  }

  if (conflict.approved) {
    alerts.push({
      id: "relocate-sw412",
      code: CODES["relocate-sw412"],
      title: "Aircraft relocation pending",
      severity: "warning",
      category: "gate",
      lifecycle: "in-progress",
      flights: "SW 412 · SW 2847",
      flightIds: ["sw412", "sw2847"],
      department: "Station Ops",
      detectedAt: clockOf(state.activity, "Gate change approved", incident?.updated ?? ""),
      summary: "SW 412 is assigned to C19. The aircraft is still physically on stand C14.",
      impact: "The schedule conflict is resolved. The tow is not recorded, so the stand is not released.",
      checklist: [
        { label: "Gate reassignment approved", done: true },
        { label: "Passenger updates published", done: noticesSent(state) },
        { label: "Aircraft relocation confirmed", done: false },
      ],
      facts: [
        "Assigned gate C19.",
        "Physical stand C14.",
        "This session records the assignment, not the tow.",
      ],
      specialist: "Aircraft & Route Planning",
      close: "This alert stays open. The session cannot confirm that the aircraft left C14.",
      history: historyFor(state.activity, new Set(["Gate change approved", "Passenger update published"])),
      fileable: false,
      sourceLabel: "Classroom scenario",
    });
  }

  for (const task of state.stationTasks) {
    const signage = task.id === "signage";
    const id = signage ? "task-signage" : "task-ramp";
    const ready = signage ? conflict.approved : conflict.detected;
    const done = task.status === "done";
    alerts.push({
      id,
      code: CODES[id],
      title: signage ? "Update gate signage" : "Brief the ramp crew",
      severity: "info",
      category: "coordination",
      lifecycle: done ? "resolved" : ready ? "in-progress" : "detected",
      flights: `${departure?.flight ?? "SW 412"} · ${inbound?.flight ?? "SW 2847"}`,
      flightIds: ["sw412", "sw2847"],
      department: "Station Ops",
      detectedAt: clockOf(state.activity, "Gate conflict opened"),
      summary: signage
        ? "FIDS and gate signs follow the approved gate."
        : "The ramp brief covers the C14 overlap.",
      impact: done
        ? "Station Ops confirmed this task."
        : ready
          ? "Station Ops can confirm it from this alert."
          : signage
            ? "Signage waits until the gate change is approved."
            : "The ramp brief waits until a gate conflict is open.",
      checklist: [
        { label: signage ? "Gate change approved" : "Gate conflict open", done: ready || done },
        { label: "Station Ops confirmed", done },
      ],
      facts: [done ? "Task status: done." : ready ? "Task status: open and ready." : "Task status: open, waiting on the gate decision."],
      specialist: "Scheduling",
      close: done
        ? "The task is already confirmed."
        : ready
          ? "Station Ops confirms the task. That is the only way it closes."
          : "The dependency is still open, so the task cannot be confirmed.",
      history: historyFor(state.activity, new Set(["Station Ops completed task"])).filter((item) =>
        signage ? item.change.toLowerCase().includes("signage") : item.change.toLowerCase().includes("ramp"),
      ),
      taskId: task.id,
      fileable: false,
      sourceLabel: "Classroom scenario",
    });
  }

  const delayApplied = Boolean(inbound?.delayApplied);
  for (const passenger of state.passengers) {
    const alert = passengerAlert(passenger, delayApplied);
    if (!alert) continue;
    alert.history = historyFor(
      state.activity,
      new Set(["Connections marked at risk", "Customer Service sent rebooking offer", "Passenger accepted rebooking"]),
    );
    alerts.push(alert);
  }

  (state.weatherNotes ?? []).forEach((note, index) => alerts.push(weatherAlert(note, index)));
  return alerts;
}

export function attentionCount(state: SimulationState, role: "station-ops" | "dispatch" | "customer-service") {
  return buildOperationalAlerts(state).filter((alert) => {
    if (presentedLifecycle(alert, state.alertDesk?.[alert.id]) === "resolved") return false;
    if (role === "customer-service") return alert.category === "passenger";
    if (role === "station-ops") return alert.category === "gate" || alert.category === "coordination";
    return true;
  }).length;
}

export function presentedLifecycle(alert: OperationalAlert, desk?: AlertDeskRecord): AlertLifecycle {
  if (alert.fileable && desk?.filed) return "resolved";
  return alert.lifecycle;
}
