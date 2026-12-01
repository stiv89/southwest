import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * In-memory simulation session for classroom demo (single-node).
 * Shared across dashboard tabs and passenger phones via Vite middleware.
 * The active session is also written to disk so a browser reload keeps it.
 */

const sessions = new Map();
const subscribers = new Map();
const persistEnabled = !process.env.VITEST;
const serverDir = dirname(fileURLToPath(import.meta.url));
const sessionFile = process.env.VERCEL
  ? join("/tmp", "incident-session.json")
  : join(serverDir, "../data/runtime/incident-session.json");
const bundledSessionFile = join(serverDir, "demo-session.json");

function nowIso() {
  return new Date().toISOString();
}

function scenarioClock(session) {
  const total = 12 * 60 + 20 + (session.scenarioMinute ?? 0);
  const hours = Math.floor(total / 60) % 24;
  const mins = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function addActivity(session, message, detail = "", actor = "System", advance = true) {
  session.activity.unshift({
    id: `act-${session.revision}-${session.activity.length}`,
    at: nowIso(),
    clock: scenarioClock(session),
    actor,
    message,
    detail,
  });
  if (advance) session.scenarioMinute = (session.scenarioMinute ?? 0) + 1;
  session.revision += 1;
  persistSession(session);
}

function persistSession(session) {
  if (!persistEnabled) return;
  const payload = {
    ...session,
    tokens: Object.fromEntries(session.tokens),
  };
  try {
    mkdirSync(dirname(sessionFile), { recursive: true });
    writeFileSync(sessionFile, JSON.stringify(payload), "utf8");
  } catch {
    /* Vercel can serve the bundled classroom session without a writable disk. */
  }
}

function hydrateSession(file) {
  const raw = JSON.parse(readFileSync(file, "utf8"));
  if (!raw?.sessionId || !Array.isArray(raw.passengers) || !Array.isArray(raw.flights)) return false;
  raw.tokens = new Map(Object.entries(raw.tokens ?? {}));
  raw.gateConflict = {
    detected: false,
    fromGate: "C14",
    toGate: "C19",
    reason: "",
    approved: false,
    ...raw.gateConflict,
    rejected: Boolean(raw.gateConflict?.rejected),
  };
  if (raw.scenarioMinute == null) raw.scenarioMinute = Array.isArray(raw.activity) ? raw.activity.length : 0;
  if (!Array.isArray(raw.weatherNotes)) raw.weatherNotes = [];
  if (!raw.alertDesk || typeof raw.alertDesk !== "object") raw.alertDesk = {};
  if (!Array.isArray(raw.manualTasks)) raw.manualTasks = [];
  if (!raw.taskDesk || typeof raw.taskDesk !== "object") raw.taskDesk = {};
  if (!Array.isArray(raw.passengerMessages)) raw.passengerMessages = [];
  raw.passengers = raw.passengers.map(normalizePassenger);
  sessions.set(raw.sessionId, raw);
  return true;
}

const CLASSROOM_HOTEL = {
  name: "Airport Hotel B",
  confirmation: "SW-HTL-B19",
  nights: 1,
  checkIn: "Tonight",
  shuttle: true,
  milesFromMci: 3.1,
};

const CLASSROOM_OFFER = {
  flight: "SW 918",
  route: "MCI → LAS (via DEN)",
  departs: "17:40",
  gate: "B6",
  seat: "12D",
};

function normalizePassenger(passenger) {
  return {
    ...passenger,
    hotel: passenger.hotel ?? null,
    hotelStatus: passenger.hotelStatus ?? null,
    delayTicket: passenger.delayTicket ?? null,
    walletPulse: passenger.walletPulse ?? 0,
    alerts: Array.isArray(passenger.alerts) ? passenger.alerts : [],
  };
}

function recoveredPassenger(passenger) {
  return passenger.offerStatus === "accepted" || passenger.hotelStatus === "claimed";
}

function delayNoticeFor(passenger) {
  if (passenger.persona === "misconnect") {
    return "Connection missed. Customer Service is loading options.";
  }
  if (passenger.persona === "connection" && passenger.connection) {
    return `Tight connection: ${passenger.connection.flight} departs ${passenger.connection.departs} from ${passenger.connection.gate}. Monitor gate change.`;
  }
  return "SW 2847 is delayed +25 min. Watch this pass for a gate update.";
}

function pushNotice(passenger, text) {
  passenger.alerts = passenger.alerts.filter((alert) => alert !== text);
  passenger.alerts.unshift(text);
  passenger.walletPulse = Date.now();
}

function restorePersistedSession() {
  if (!persistEnabled) return;
  const files = process.env.VERCEL ? [sessionFile, bundledSessionFile] : [sessionFile, bundledSessionFile];
  for (const file of files) {
    try {
      if (hydrateSession(file)) return;
    } catch {
      /* try the next snapshot */
    }
  }
}

function buildInitialPassengers() {
  return [
    {
      id: "pax-alex",
      assignable: true,
      name: "Alex Chen",
      persona: "terminal",
      flight: "SW 412",
      route: "MCI → DEN",
      seat: "14A",
      gate: "C14",
      boardingGroup: 2,
      boardingEnds: "14:15",
      connection: null,
      offer: null,
      offerStatus: null,
      hotel: null,
      hotelStatus: null,
      delayTicket: null,
      walletPulse: 0,
      alerts: [],
    },
    {
      id: "pax-jordan",
      assignable: true,
      name: "Jordan Lee",
      persona: "connection",
      flight: "SW 412",
      route: "MCI → DEN",
      seat: "22C",
      gate: "C14",
      boardingGroup: 3,
      boardingEnds: "14:15",
      connection: {
        flight: "SW 890",
        route: "DEN → PHX",
        gate: "C22",
        departs: "15:10",
        walkMinutes: 12,
      },
      offer: null,
      offerStatus: null,
      hotel: null,
      hotelStatus: null,
      delayTicket: null,
      walletPulse: 0,
      alerts: [],
    },
    {
      id: "pax-sam",
      assignable: true,
      name: "Sam Rivera",
      persona: "misconnect",
      flight: "SW 412",
      route: "MCI → DEN",
      seat: "08B",
      gate: "C14",
      boardingGroup: 1,
      boardingEnds: "14:15",
      connection: {
        flight: "SW 671",
        route: "DEN → LAS",
        gate: "B18",
        departs: "14:35",
        walkMinutes: 18,
        missed: true,
      },
      offer: null,
      offerStatus: null,
      hotel: null,
      hotelStatus: null,
      delayTicket: null,
      walletPulse: 0,
      alerts: ["Connection at risk — awaiting rebooking options."],
    },
  ];
}

function createSessionState() {
  const sessionId = `sim-${Math.random().toString(36).slice(2, 10)}`;
  const state = {
    sessionId,
    revision: 1,
    incidentActive: true,
    flights: [
      {
        id: "sw412",
        flight: "SW 412",
        type: "departure",
        route: "MCI → DEN",
        gate: "C14",
        proposedGate: null,
        originalEta: "14:30",
        currentEta: "14:30",
        status: "Boarding",
        delayApplied: false,
      },
      {
        id: "sw2847",
        flight: "SW 2847",
        type: "arrival",
        route: "DEN → MCI",
        gate: "C14",
        proposedGate: null,
        originalEta: "14:05",
        currentEta: "14:05",
        status: "On time",
        delayApplied: false,
      },
    ],
    gates: [
      { id: "c10", label: "C10", status: "occupied", flight: "SW 718" },
      { id: "c11", label: "C11", status: "occupied", flight: "SW 902" },
      { id: "c12", label: "C12", status: "available", flight: null },
      { id: "c13", label: "C13", status: "occupied", flight: "SW 155" },
      { id: "c14", label: "C14", status: "occupied", flight: "SW 412", conflict: false },
      { id: "c15", label: "C15", status: "available", flight: null },
      { id: "c16", label: "C16", status: "occupied", flight: "SW 441" },
      { id: "c17", label: "C17", status: "available", flight: null },
      { id: "c18", label: "C18", status: "occupied", flight: "SW 288" },
      { id: "c19", label: "C19", status: "available", flight: null },
    ],
    gateConflict: {
      detected: false,
      fromGate: "C14",
      toGate: "C19",
      reason: "",
      approved: false,
      rejected: false,
    },
    passengers: buildInitialPassengers(),
    stationTasks: [
      { id: "signage", status: "open" },
      { id: "ramp", status: "open" },
    ],
    weatherNotes: [],
    alertDesk: {},
    manualTasks: [],
    taskDesk: {},
    passengerMessages: [],
    tokens: new Map(),
    activity: [],
  };
  addActivity(
    state,
    "Incident session started",
    "Gate overlap scenario armed. Dispatch can simulate inbound delay on SW 2847.",
  );
  sessions.set(sessionId, state);
  return publicState(state);
}

function publicState(session) {
  return {
    sessionId: session.sessionId,
    revision: session.revision,
    incidentActive: session.incidentActive,
    flights: session.flights,
    gates: session.gates,
    gateConflict: session.gateConflict,
    passengers: session.passengers.map((p) => ({
      ...p,
      hasToken: session.tokens.has(p.id),
    })),
    stationTasks: session.stationTasks,
    weatherNotes: session.weatherNotes ?? [],
    alertDesk: session.alertDesk ?? {},
    manualTasks: session.manualTasks ?? [],
    taskDesk: session.taskDesk ?? {},
    passengerMessages: session.passengerMessages ?? [],
    activity: session.activity,
  };
}

export function resetAllSessionsForTests() {
  sessions.clear();
  subscribers.clear();
}

export function createFreshSession() {
  return createSessionState();
}

export function resetClassroomSession() {
  sessions.clear();
  return createSessionState();
}

export function completeStationTask(sessionId, taskId) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  const task = session.stationTasks.find((item) => item.id === taskId);
  if (!task || task.status === "done") return publicState(session);

  if (taskId === "signage" && !session.gateConflict.approved) {
    return publicState(session);
  }
  if (taskId === "ramp" && !session.gateConflict.detected) {
    return publicState(session);
  }

  task.status = "done";
  const label =
    taskId === "signage"
      ? "FIDS and gate signage updated"
      : taskId === "ramp"
        ? "Ramp crew briefed"
        : taskId;
  addActivity(session, "Station Ops completed task", label, "Station Ops");
  broadcast(session);
  return publicState(session);
}

export function recordWeatherNote(sessionId, note) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (!Array.isArray(session.weatherNotes)) session.weatherNotes = [];
  const summary = String(note?.summary ?? "").trim().slice(0, 240);
  const station = String(note?.station ?? "").trim().slice(0, 8);
  const source = note?.source === "live" ? "live" : "scenario";
  if (!summary || !station) return publicState(session);
  const existing = session.weatherNotes.find(
    (item) => item.summary === summary && item.station === station && item.source === source,
  );
  if (existing) return publicState(session);
  session.weatherNotes.unshift({
    id: `wx-${session.revision}`,
    at: nowIso(),
    clock: scenarioClock(session),
    source,
    station,
    summary,
  });
  addActivity(session, "Weather note published", `${station} · ${summary}`, "Dispatch", false);
  broadcast(session);
  return publicState(session);
}

const ALERT_DEPARTMENTS = ["Dispatch", "Station Ops", "Customer Service"];

function deskRecord(session, alertId) {
  if (!session.alertDesk || typeof session.alertDesk !== "object") session.alertDesk = {};
  if (!session.alertDesk[alertId]) {
    session.alertDesk[alertId] = { notes: [], notified: [] };
  }
  const record = session.alertDesk[alertId];
  if (!Array.isArray(record.notes)) record.notes = [];
  if (!Array.isArray(record.notified)) record.notified = [];
  return record;
}

export function updateAlertDesk(sessionId, body) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  const alertId = String(body?.alertId ?? "").trim();
  const action = String(body?.action ?? "");
  if (!/^[a-z0-9-]{1,48}$/.test(alertId)) return publicState(session);
  const actor = ALERT_DEPARTMENTS.includes(body?.actor) ? body.actor : "Dispatch";
  const record = deskRecord(session, alertId);
  const clock = scenarioClock(session);

  if (action === "acknowledge") {
    if (!record.acknowledged) {
      record.acknowledged = { at: nowIso(), clock, actor };
      addActivity(session, "Alert acknowledged", `${alertId} · ${actor}`, actor, false);
    }
  } else if (action === "assign") {
    const assignee = String(body?.assignee ?? "");
    if (!ALERT_DEPARTMENTS.includes(assignee)) return publicState(session);
    record.assignee = assignee;
    addActivity(session, "Alert assigned", `${alertId} · ${assignee}`, actor, false);
  } else if (action === "escalate") {
    if (!record.escalated) {
      record.escalated = { at: nowIso(), clock, actor };
      addActivity(session, "Alert escalated", `${alertId} · supervisor requested, no response is loaded`, actor, false);
    }
  } else if (action === "note") {
    const text = String(body?.text ?? "").trim().slice(0, 240);
    if (!text) return publicState(session);
    record.notes.unshift({ id: `note-${session.revision}`, at: nowIso(), clock, actor, text });
    addActivity(session, "Alert note added", `${alertId} · ${text}`, actor, false);
  } else if (action === "notify") {
    const department = String(body?.department ?? "");
    if (!ALERT_DEPARTMENTS.includes(department)) return publicState(session);
    record.notified.unshift({ department, at: nowIso(), clock });
    addActivity(session, "Department notified", `${alertId} · ${department}`, actor, false);
  } else if (action === "analyze") {
    const findings = Array.isArray(body?.findings) ? body.findings.slice(0, 4) : [];
    const clean = findings
      .map((item) => ({
        agent: String(item?.agent ?? "").slice(0, 48),
        text: String(item?.text ?? "").slice(0, 400),
      }))
      .filter((item) => item.agent && item.text);
    if (clean.length === 0) return publicState(session);
    addActivity(session, "Alert analyzed", `${alertId} · reading from the live session`, actor, false);
    record.analysis = { at: nowIso(), revision: session.revision, findings: clean };
    persistSession(session);
  } else if (action === "file") {
    if (!alertId.startsWith("weather-") || record.filed) return publicState(session);
    record.filed = { at: nowIso(), clock, actor };
    addActivity(session, "Weather notice filed", `${alertId} · does not change a flight`, actor, false);
  } else if (action === "reopen") {
    if (!record.filed) return publicState(session);
    delete record.filed;
    addActivity(session, "Weather notice reopened", alertId, actor, false);
  } else {
    return publicState(session);
  }

  broadcast(session);
  return publicState(session);
}

function taskRecord(session, taskId) {
  if (!session.taskDesk || typeof session.taskDesk !== "object") session.taskDesk = {};
  if (!session.taskDesk[taskId]) session.taskDesk[taskId] = { notes: [], checks: [] };
  const record = session.taskDesk[taskId];
  if (!Array.isArray(record.notes)) record.notes = [];
  if (!Array.isArray(record.checks)) record.checks = [];
  return record;
}

const TASK_IDS = new Set(["monitor-c14", "approve-c19", "signage", "ramp", "relocate-sw412"]);
const PRIORITIES = new Set(["high", "normal", "low"]);
const RAMP_CHECKS = new Set(["destination", "crew", "equipment-reminder"]);

export function updateTaskDesk(sessionId, body) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (!Array.isArray(session.manualTasks)) session.manualTasks = [];
  const action = String(body?.action ?? "");
  const actor = ALERT_DEPARTMENTS.includes(body?.actor) ? body.actor : "Station Ops";
  const clock = scenarioClock(session);
  const taskId = String(body?.taskId ?? "").trim();

  if (action === "create") {
    const title = String(body?.title ?? "").trim().slice(0, 80);
    const flight = body?.flight === "SW 412" || body?.flight === "SW 2847" ? body.flight : "";
    const department = ALERT_DEPARTMENTS.includes(body?.department) ? body.department : "Station Ops";
    if (!title) return publicState(session);
    const duplicate = session.manualTasks.some((item) => item.status === "open" && item.title === title && item.flight === flight);
    if (duplicate) return publicState(session);
    const id = `manual-${session.revision}`;
    session.manualTasks.unshift({
      id,
      title,
      flight,
      gate: String(body?.gate ?? "").trim().slice(0, 8),
      department,
      status: "open",
    });
    addActivity(session, "Desk task created", `${id} · ${title}`, actor, false);
    broadcast(session);
    return publicState(session);
  }

  const manual = session.manualTasks.find((item) => item.id === taskId);
  if (!TASK_IDS.has(taskId) && !manual) return publicState(session);
  if (!/^[a-z0-9-]{1,48}$/.test(taskId)) return publicState(session);
  const record = taskRecord(session, taskId);

  if (action === "start") {
    if (taskId === "relocate-sw412" || record.blocker || record.started) return publicState(session);
    record.started = { at: nowIso(), clock, actor };
    addActivity(session, "Task started", `${taskId} · ${actor}`, actor, false);
  } else if (action === "assign") {
    const assignee = String(body?.assignee ?? "");
    if (!ALERT_DEPARTMENTS.includes(assignee)) return publicState(session);
    record.assignee = assignee;
    addActivity(session, "Task assigned", `${taskId} · ${assignee}`, actor, false);
  } else if (action === "priority") {
    const priority = String(body?.priority ?? "");
    if (!PRIORITIES.has(priority)) return publicState(session);
    record.priority = priority;
    addActivity(session, "Task priority set", `${taskId} · ${priority}`, actor, false);
  } else if (action === "deadline") {
    const deadline = String(body?.deadline ?? "").trim().slice(0, 16);
    if (!deadline) return publicState(session);
    record.deadline = deadline;
    addActivity(session, "Task deadline set", `${taskId} · ${deadline}`, actor, false);
  } else if (action === "note" || action === "evidence") {
    const text = String(body?.text ?? "").trim().slice(0, 240);
    if (!text) return publicState(session);
    record.notes.unshift({ id: `task-note-${session.revision}`, at: nowIso(), clock, actor, text, kind: action === "evidence" ? "evidence" : "note" });
    addActivity(session, action === "evidence" ? "Task evidence recorded" : "Task note added", `${taskId} · ${text}`, actor, false);
  } else if (action === "block") {
    const text = String(body?.text ?? "").trim().slice(0, 240);
    if (!text || record.blocker) return publicState(session);
    record.blocker = { at: nowIso(), clock, actor, text };
    addActivity(session, "Task blocker reported", `${taskId} · ${text}`, actor, false);
  } else if (action === "unblock") {
    if (!record.blocker) return publicState(session);
    delete record.blocker;
    addActivity(session, "Task blocker cleared", taskId, actor, false);
  } else if (action === "check") {
    const check = String(body?.check ?? "");
    if (taskId !== "ramp" || !RAMP_CHECKS.has(check) || record.checks.includes(check)) return publicState(session);
    record.checks.push(check);
    addActivity(session, "Briefing check recorded", `${check} · does not verify equipment`, actor, false);
  } else if (action === "analyze") {
    const findings = Array.isArray(body?.findings) ? body.findings.slice(0, 4) : [];
    const clean = findings
      .map((item) => ({ agent: String(item?.agent ?? "").slice(0, 48), text: String(item?.text ?? "").slice(0, 400) }))
      .filter((item) => item.agent && item.text);
    if (clean.length === 0) return publicState(session);
    addActivity(session, "Task assistance requested", `${taskId} · reading from the live session`, actor, false);
    record.analysis = { at: nowIso(), revision: session.revision, findings: clean };
    persistSession(session);
  } else if (action === "close") {
    if (!manual || manual.status === "done" || record.blocker) return publicState(session);
    manual.status = "done";
    addActivity(session, "Desk task closed", `${taskId} · does not move an aircraft or change a gate`, actor, false);
  } else if (action === "edit") {
    const title = String(body?.title ?? "").trim().slice(0, 80);
    if (!manual || !title || manual.status === "done") return publicState(session);
    manual.title = title;
    addActivity(session, "Desk task edited", `${taskId} · ${title}`, actor, false);
  } else {
    return publicState(session);
  }

  broadcast(session);
  return publicState(session);
}

const MESSAGE_TEMPLATES = new Set(["gate", "delay", "boarding", "rebooking", "assistance", "custom"]);

export function updatePassengerMessages(sessionId, body) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (!Array.isArray(session.passengerMessages)) session.passengerMessages = [];
  if (body?.actor !== "Customer Service") return publicState(session);
  const action = String(body?.action ?? "");
  const clock = scenarioClock(session);
  const title = String(body?.title ?? "").trim().slice(0, 48);
  const text = String(body?.body ?? "").trim().slice(0, 240);
  const template = MESSAGE_TEMPLATES.has(body?.template) ? body.template : "custom";
  const requested = Array.isArray(body?.passengerIds) ? body.passengerIds.map((id) => String(id)).slice(0, 12) : [];

  if (action === "draft") {
    if (!title || !text) return publicState(session);
    session.passengerMessages.unshift({
      id: `msg-${session.revision}`,
      status: "draft",
      template,
      title,
      body: text,
      passengerIds: requested,
      flight: "SW 412",
      clock,
      actor: "Customer Service",
      deliveredIds: [],
      failedIds: [],
    });
    addActivity(session, "Message draft saved", `${title} · not sent`, "Customer Service", false);
    broadcast(session);
    return publicState(session);
  }

  const deliver = (ids) => {
    const deliveredIds = [];
    const failedIds = [];
    for (const id of ids) {
      const passenger = session.passengers.find((item) => item.id === id);
      if (!passenger) {
        failedIds.push(id);
        continue;
      }
      if (template === "rebooking") {
        if (passenger.persona !== "misconnect" || recoveredPassenger(passenger) || passenger.offerStatus) continue;
        passenger.offer = { flight: "SW 918", route: "MCI → LAS (via DEN)", departs: "17:40", gate: "B6", seat: "12D" };
        passenger.offerStatus = "offered";
        const notice = "New flight option sent to passenger device.";
        if (!passenger.alerts.includes(notice)) passenger.alerts.unshift(notice);
        deliveredIds.push(id);
        continue;
      }
      if (passenger.alerts.includes(text)) continue;
      passenger.alerts.unshift(text);
      deliveredIds.push(id);
    }
    return { deliveredIds, failedIds };
  };

  if (action === "retry") {
    const existing = session.passengerMessages.find((item) => item.id === body?.messageId && item.status === "sent");
    if (!existing || existing.failedIds.length === 0) return publicState(session);
    const result = deliver(existing.failedIds);
    existing.deliveredIds = [...new Set([...existing.deliveredIds, ...result.deliveredIds])];
    existing.failedIds = result.failedIds;
    if (result.deliveredIds.length === 0) return publicState(session);
    addActivity(session, "Passenger message retried", `${existing.title} · ${result.deliveredIds.length} delivered`, "Customer Service", false);
    broadcast(session);
    return publicState(session);
  }

  if (action !== "publish" || !title || !text || requested.length === 0) return publicState(session);
  const result = deliver(requested);
  if (result.deliveredIds.length === 0 && result.failedIds.length === 0) return publicState(session);
  session.passengerMessages.unshift({
    id: `msg-${session.revision}`,
    status: "sent",
    template,
    title,
    body: text,
    passengerIds: requested,
    flight: "SW 412",
    clock,
    actor: "Customer Service",
    deliveredIds: result.deliveredIds,
    failedIds: result.failedIds,
  });
  addActivity(session, "Passenger message published", `${title} · ${result.deliveredIds.length} delivered`, "Customer Service", false);
  broadcast(session);
  return publicState(session);
}

export function getOrCreateSession(sessionId) {
  if (sessionId && sessions.has(sessionId)) {
    return sessions.get(sessionId);
  }
  const created = createSessionState();
  return sessions.get(created.sessionId);
}

export function readSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  return publicState(session);
}

function etaPlus25(eta) {
  const [h, m] = eta.split(":").map(Number);
  let total = h * 60 + m + 25;
  const nh = Math.floor(total / 60) % 24;
  const nm = total % 60;
  return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}

export function simulateInboundDelay(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  const inbound = session.flights.find((f) => f.id === "sw2847");
  if (!inbound || inbound.delayApplied) return publicState(session);
  inbound.delayApplied = true;
  inbound.currentEta = etaPlus25(inbound.originalEta);
  inbound.status = "Delayed +25 min";
  session.gateConflict.detected = true;
  session.gateConflict.reason =
    `Inbound ${inbound.flight} now ETA ${inbound.currentEta} overlaps ${session.flights[0].flight} boarding at C14. Propose moving departure to C19.`;
  const c14 = session.gates.find((g) => g.label === "C14");
  if (c14) c14.conflict = true;
  for (const p of session.passengers) {
    if (recoveredPassenger(p)) continue;
    p.delayTicket = delayNoticeFor(p);
    pushNotice(p, p.delayTicket);
  }
  addActivity(
    session,
    "Schedule change",
    `SW 2847 arrival ${inbound.originalEta} → ${inbound.currentEta}.`,
    "Dispatch",
    false,
  );
  addActivity(
    session,
    "Gate conflict opened",
    `SW 2847 overlaps SW 412 at C14. C19 proposed for SW 412.`,
    "Dispatch",
  );
  addActivity(
    session,
    "Connections marked at risk",
    "Jordan Lee and Sam Rivera flagged in Customer Service.",
    "Customer Service",
    false,
  );
  broadcast(session);
  return publicState(session);
}

export function approveGateChange(sessionId) {
  const session = sessions.get(sessionId);
  if (!session || !session.gateConflict.detected || session.gateConflict.approved) {
    return session ? publicState(session) : null;
  }
  const dep = session.flights.find((f) => f.id === "sw412");
  const from = session.gateConflict.fromGate;
  const to = session.gateConflict.toGate;
  if (dep) {
    dep.gate = to;
    dep.proposedGate = to;
    dep.status = "Boarding · gate changed";
  }
  const c14 = session.gates.find((g) => g.label === from);
  const c19 = session.gates.find((g) => g.label === to);
  if (c14) {
    c14.status = "available";
    c14.flight = null;
    c14.conflict = false;
  }
  if (c19) {
    c19.status = "occupied";
    c19.flight = dep?.flight ?? "SW 412";
  }
  session.gateConflict.approved = true;
  for (const p of session.passengers) {
    p.gate = to;
    if (p.persona !== "misconnect" || p.offerStatus !== "accepted") {
      p.alerts.unshift(`Gate changed to ${to}. Boarding ends ${p.boardingEnds}.`);
    }
  }
  addActivity(session, "Gate change approved", `${from} → ${to} for SW 412. C14 released.`, "Station Ops", false);
  addActivity(session, "Passenger update published", "SW 412 boarding passes now show C19.", "Dispatch");
  broadcast(session);
  return publicState(session);
}

export function rejectGateChange(sessionId) {
  const session = sessions.get(sessionId);
  if (!session || !session.gateConflict.detected || session.gateConflict.approved) {
    return session ? publicState(session) : null;
  }
  if (session.gateConflict.rejected) return publicState(session);
  session.gateConflict.rejected = true;
  addActivity(session, "Proposal rejected", "C19 was declined. SW 412 remains at C14.", "Station Ops");
  broadcast(session);
  return publicState(session);
}

export function offerNewFlight(sessionId, passengerId) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  const pax = session.passengers.find((p) => p.id === passengerId);
  if (!pax || pax.persona !== "misconnect" || recoveredPassenger(pax)) return publicState(session);
  pax.offer = { ...CLASSROOM_OFFER };
  pax.offerStatus = "offered";
  pax.hotel = null;
  pax.hotelStatus = null;
  pushNotice(pax, "New flight option sent to passenger device.");
  addActivity(
    session,
    "Customer Service sent rebooking offer",
    `${pax.name} · ${pax.offer.flight} at ${pax.offer.departs}.`,
    "Customer Service",
  );
  broadcast(session);
  return publicState(session);
}

export function acceptOffer(sessionId, token) {
  const session = sessions.get(sessionId);
  if (!session) return { error: "session_missing" };
  let passengerId = null;
  for (const [id, tok] of session.tokens.entries()) {
    if (tok === token) {
      passengerId = id;
      break;
    }
  }
  if (!passengerId) return { error: "invalid_token" };
  const pax = session.passengers.find((p) => p.id === passengerId);
  if (!pax || !pax.offer) return { error: "no_offer", state: publicState(session) };
  if (pax.hotelStatus === "claimed") {
    return { error: "hotel_claimed", state: publicState(session), passenger: sanitizePassenger(pax) };
  }
  pax.offerStatus = "accepted";
  pax.flight = pax.offer.flight;
  pax.route = pax.offer.route;
  pax.gate = pax.offer.gate;
  pax.seat = pax.offer.seat;
  pax.boardingEnds = "17:20";
  pax.hotel = null;
  pax.hotelStatus = null;
  pax.delayTicket = null;
  pushNotice(pax, `You're confirmed on ${pax.offer.flight}. New boarding pass ready.`);
  addActivity(session, "Passenger accepted rebooking", `${pax.name} confirmed ${pax.offer.flight}.`, "Passenger Demo");
  broadcast(session);
  return { state: publicState(session), passenger: sanitizePassenger(pax) };
}

function sanitizePassenger(pax) {
  const { assignable: _a, ...rest } = pax;
  return rest;
}

function sendDelayTickets(session) {
  let sent = 0;
  for (const passenger of session.passengers) {
    if (recoveredPassenger(passenger)) continue;
    passenger.delayTicket = delayNoticeFor(passenger);
    pushNotice(passenger, passenger.delayTicket);
    sent += 1;
  }
  return sent;
}

function sendRebookingTickets(session) {
  const targets = session.passengers.filter(
    (passenger) => passenger.persona === "misconnect" && !recoveredPassenger(passenger),
  );
  for (const passenger of targets) {
    passenger.offer = { ...CLASSROOM_OFFER };
    passenger.offerStatus = "offered";
    passenger.hotel = null;
    passenger.hotelStatus = null;
    pushNotice(passenger, "New flight option sent to passenger device.");
  }
  return targets;
}

function sendHotelTickets(session) {
  const targets = session.passengers.filter(
    (passenger) => passenger.persona === "misconnect" && !recoveredPassenger(passenger),
  );
  for (const passenger of targets) {
    passenger.hotel = { ...CLASSROOM_HOTEL };
    passenger.hotelStatus = "offered";
    passenger.offer = null;
    passenger.offerStatus = null;
    pushNotice(passenger, "Hotel reserved near MCI. Open the pass to claim.");
  }
  return targets;
}

export function publishPassengerDemo(sessionId, action) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  const kind = String(action ?? "");

  if (kind === "delay") {
    const inbound = session.flights.find((flight) => flight.id === "sw2847");
    if (inbound && !inbound.delayApplied) return simulateInboundDelay(sessionId);
    const sent = sendDelayTickets(session);
    if (sent === 0) return publicState(session);
    addActivity(session, "Delay notice resent", `${sent} phone${sent === 1 ? "" : "s"} without rebooking or hotel.`, "Passenger Demo");
    broadcast(session);
    return publicState(session);
  }

  if (kind === "rebooking") {
    const targets = sendRebookingTickets(session);
    if (targets.length === 0) return publicState(session);
    addActivity(
      session,
      "Customer Service sent rebooking offer",
      `${targets.map((passenger) => passenger.name).join(", ")} · ${CLASSROOM_OFFER.flight} at ${CLASSROOM_OFFER.departs}.`,
      "Customer Service",
    );
    broadcast(session);
    return publicState(session);
  }

  if (kind === "hotel") {
    const targets = sendHotelTickets(session);
    if (targets.length === 0) return publicState(session);
    addActivity(
      session,
      "Hotel voucher sent",
      `${targets.map((passenger) => passenger.name).join(", ")} · ${CLASSROOM_HOTEL.name}.`,
      "Customer Service",
    );
    broadcast(session);
    return publicState(session);
  }

  return publicState(session);
}

export function claimHotel(sessionId, token) {
  const session = sessions.get(sessionId);
  if (!session) return { error: "session_missing" };
  let passengerId = null;
  for (const [id, tok] of session.tokens.entries()) {
    if (tok === token) {
      passengerId = id;
      break;
    }
  }
  if (!passengerId) return { error: "invalid_token" };
  const pax = session.passengers.find((passenger) => passenger.id === passengerId);
  if (!pax || !pax.hotel || pax.hotelStatus !== "offered") {
    return { error: "no_hotel", state: session ? publicState(session) : null, passenger: pax ? sanitizePassenger(pax) : null };
  }
  if (pax.offerStatus === "accepted") {
    return { error: "already_rebooked", state: publicState(session), passenger: sanitizePassenger(pax) };
  }
  pax.hotelStatus = "claimed";
  pax.offer = null;
  pax.offerStatus = null;
  pax.delayTicket = null;
  pax.alerts = pax.alerts.filter(
    (alert) => !/hotel|rebooking|new flight option|tight connection|connection missed|delayed \+25/i.test(alert),
  );
  addActivity(session, "Passenger claimed hotel", `${pax.name} claimed ${pax.hotel.name}.`, "Passenger Demo");
  broadcast(session);
  return { state: publicState(session), passenger: sanitizePassenger(pax) };
}

export function joinSession(sessionId, token) {
  let session = sessions.get(sessionId);
  if (!session) {
    const created = createSessionState();
    session = sessions.get(created.sessionId);
  }
  if (token) {
    for (const [passengerId, tok] of session.tokens.entries()) {
      if (tok === token) {
        const pax = session.passengers.find((p) => p.id === passengerId);
        return { token, sessionId: session.sessionId, passenger: sanitizePassenger(pax) };
      }
    }
  }
  const next = session.passengers.find((p) => !session.tokens.has(p.id));
  if (!next) return { error: "no_passes", sessionId: session.sessionId };
  const newToken = `tok-${Math.random().toString(36).slice(2, 14)}`;
  session.tokens.set(next.id, newToken);
  addActivity(session, "Boarding pass claimed", `${next.name} claimed a boarding pass.`, "Passenger Demo");
  broadcast(session);
  return { token: newToken, sessionId: session.sessionId, passenger: sanitizePassenger(next) };
}

export function passengerByToken(sessionId, token) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  for (const [passengerId, tok] of session.tokens.entries()) {
    if (tok === token) {
      const pax = session.passengers.find((p) => p.id === passengerId);
      return sanitizePassenger(pax);
    }
  }
  return null;
}

function broadcast(session) {
  const subs = subscribers.get(session.sessionId);
  if (!subs) return;
  const payload = `data: ${JSON.stringify(publicState(session))}\n\n`;
  for (const res of subs) {
    try {
      res.write(payload);
    } catch {
      /* closed */
    }
  }
}

export function subscribeSse(sessionId, res) {
  if (!subscribers.has(sessionId)) subscribers.set(sessionId, new Set());
  subscribers.get(sessionId).add(res);
  const session = sessions.get(sessionId);
  if (session) {
    res.write(`data: ${JSON.stringify(publicState(session))}\n\n`);
  }
  return () => {
    const set = subscribers.get(sessionId);
    if (set) {
      set.delete(res);
      if (set.size === 0) subscribers.delete(sessionId);
    }
  };
}

export function ensureDefaultSession() {
  if (sessions.size === 0) return createSessionState();
  const first = sessions.values().next().value;
  return publicState(first);
}

restorePersistedSession();