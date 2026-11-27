import type { SimulationState, TaskDeskRecord } from "./types";

export type TaskStatus = "ready" | "progress" | "blocked" | "completed";
export type TaskKind = "monitor" | "gate" | "signage" | "ramp" | "relocation" | "manual";

export interface GroundTask {
  id: string;
  code: string;
  title: string;
  flight: string;
  flightId: "sw412" | "sw2847" | "";
  gate: string;
  department: string;
  priority: "" | "high" | "normal" | "low";
  deadline: string;
  kind: TaskKind;
  status: TaskStatus;
  dependency: string;
  summary: string;
  manual: boolean;
}

const CODES: Record<string, string> = {
  "monitor-c14": "TSK-001",
  "approve-c19": "TSK-002",
  signage: "TSK-003",
  ramp: "TSK-004",
  "relocate-sw412": "TSK-005",
};

function deskOf(state: SimulationState, id: string): TaskDeskRecord | undefined {
  return state.taskDesk?.[id];
}

function statusFor(base: TaskStatus, desk?: TaskDeskRecord): TaskStatus {
  if (base === "completed") return "completed";
  if (desk?.blocker || base === "blocked") return "blocked";
  if (desk?.started) return "progress";
  return "ready";
}

export function buildGroundTasks(state: SimulationState): GroundTask[] {
  const conflict = state.gateConflict;
  const signageDone = state.stationTasks.find((task) => task.id === "signage")?.status === "done";
  const rampDone = state.stationTasks.find((task) => task.id === "ramp")?.status === "done";
  const departure = state.flights.find((flight) => flight.id === "sw412");
  const arrival = state.flights.find((flight) => flight.id === "sw2847");
  const tasks: GroundTask[] = [];

  const push = (task: Omit<GroundTask, "code" | "priority" | "deadline" | "status"> & { base: TaskStatus }) => {
    const desk = deskOf(state, task.id);
    tasks.push({
      ...task,
      code: CODES[task.id] ?? task.id.toUpperCase(),
      priority: desk?.priority ?? "",
      deadline: desk?.deadline ?? "",
      department: desk?.assignee || task.department,
      status: statusFor(task.base, desk),
    });
  };

  push({
    id: "monitor-c14",
    title: "Monitor gate overlap",
    flight: arrival?.flight ?? "SW 2847",
    flightId: "sw2847",
    gate: "C14",
    department: "Dispatch",
    kind: "monitor",
    manual: false,
    base: conflict.detected ? "completed" : "blocked",
    dependency: conflict.detected ? "" : "Dispatch has not recorded the inbound delay.",
    summary: conflict.detected
      ? `${arrival?.flight ?? "SW 2847"} is delayed to ${arrival?.currentEta ?? ""}. The C14 overlap is recorded.`
      : "No overlap is recorded in this session.",
  });

  push({
    id: "approve-c19",
    title: "Approve gate reassignment",
    flight: departure?.flight ?? "SW 412",
    flightId: "sw412",
    gate: conflict.toGate || "C19",
    department: "Station Ops",
    kind: "gate",
    manual: false,
    base: conflict.approved || conflict.rejected ? "completed" : conflict.detected ? "ready" : "blocked",
    dependency: conflict.detected ? "" : "Waiting for the overlap.",
    summary: conflict.approved
      ? `${conflict.fromGate} to ${conflict.toGate} is approved. The aircraft is still physically on ${conflict.fromGate}.`
      : conflict.rejected
        ? "Station Ops rejected the gate proposal."
        : `${departure?.flight ?? "SW 412"} is proposed for ${conflict.toGate}.`,
  });

  push({
    id: "signage",
    title: "Update FIDS and gate signage",
    flight: departure?.flight ?? "SW 412",
    flightId: "sw412",
    gate: conflict.approved ? conflict.toGate : conflict.fromGate,
    department: "Station Ops",
    kind: "signage",
    manual: false,
    base: signageDone ? "completed" : conflict.approved ? "ready" : "blocked",
    dependency: conflict.approved ? "" : "The gate assignment is not approved.",
    summary: signageDone
      ? `Terminal displays show ${conflict.toGate}.`
      : `Displays still need the ${conflict.toGate} assignment.`,
  });

  push({
    id: "ramp",
    title: "Brief ramp crew",
    flight: departure?.flight ?? "SW 412",
    flightId: "sw412",
    gate: `${conflict.fromGate} / ${conflict.toGate}`,
    department: "Station Ops",
    kind: "ramp",
    manual: false,
    base: rampDone ? "completed" : conflict.detected ? "ready" : "blocked",
    dependency: conflict.detected ? "" : "Waiting for the overlap.",
    summary: rampDone
      ? "Station Ops recorded the ramp briefing."
      : "The briefing is not recorded.",
  });

  if (conflict.approved) {
    push({
      id: "relocate-sw412",
      title: "Aircraft relocation",
      flight: departure?.flight ?? "SW 412",
      flightId: "sw412",
      gate: `${conflict.fromGate} → ${conflict.toGate}`,
      department: "Station Ops",
      kind: "relocation",
      manual: false,
      base: "blocked",
      dependency: "The session cannot confirm that the aircraft left C14.",
      summary: `${departure?.flight ?? "SW 412"} is assigned to ${conflict.toGate} and is still physically on ${conflict.fromGate}.`,
    });
  }

  for (const manual of state.manualTasks ?? []) {
    push({
      id: manual.id,
      title: manual.title,
      flight: manual.flight,
      flightId: manual.flight === "SW 2847" ? "sw2847" : manual.flight === "SW 412" ? "sw412" : "",
      gate: manual.gate,
      department: manual.department,
      kind: "manual",
      manual: true,
      base: manual.status === "done" ? "completed" : "ready",
      dependency: "",
      summary: "Desk task. Closing it records the entry and does not move an aircraft or change a gate.",
    });
  }

  const rank: Record<TaskStatus, number> = { ready: 0, progress: 1, blocked: 2, completed: 3 };
  return tasks.sort((a, b) => rank[a.status] - rank[b.status] || a.code.localeCompare(b.code));
}

export function incidentProgress(tasks: GroundTask[]) {
  const incident = tasks.filter((task) => !task.manual);
  const completed = incident.filter((task) => task.status === "completed").length;
  return { completed, total: incident.length };
}
