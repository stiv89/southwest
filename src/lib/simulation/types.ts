export interface WatchFlight {
  id: string;
  flight: string;
  type: "arrival" | "departure";
  route: string;
  gate: string;
  proposedGate: string | null;
  originalEta: string;
  currentEta: string;
  status: string;
  delayApplied: boolean;
}

export interface GateSlot {
  id: string;
  label: string;
  status: "occupied" | "available";
  flight: string | null;
  conflict?: boolean;
}

export interface GateConflict {
  detected: boolean;
  fromGate: string;
  toGate: string;
  reason: string;
  approved: boolean;
  rejected?: boolean;
}

export interface PassengerConnection {
  flight: string;
  route: string;
  gate: string;
  departs: string;
  walkMinutes: number;
  missed?: boolean;
}

export interface FlightOffer {
  flight: string;
  route: string;
  departs: string;
  gate: string;
  seat: string;
}

export interface HotelVoucher {
  name: string;
  confirmation: string;
  nights: number;
  checkIn: string;
  shuttle: boolean;
  milesFromMci: number;
}

export interface DemoPassenger {
  id: string;
  assignable?: boolean;
  hasToken?: boolean;
  name: string;
  persona: "terminal" | "connection" | "misconnect";
  flight: string;
  route: string;
  seat: string;
  gate: string;
  boardingGroup: number;
  boardingEnds: string;
  connection: PassengerConnection | null;
  offer: FlightOffer | null;
  offerStatus: "offered" | "accepted" | null;
  hotel?: HotelVoucher | null;
  hotelStatus?: "offered" | "claimed" | null;
  delayTicket?: string | null;
  walletPulse?: number;
  alerts: string[];
}

export interface SimulationActivityEvent {
  id: string;
  at: string;
  clock?: string;
  actor?: string;
  message: string;
  detail: string;
}

export interface StationTaskRecord {
  id: string;
  status: "open" | "done";
}

export interface WeatherNote {
  id: string;
  at: string;
  clock?: string;
  source: "scenario" | "live";
  station: string;
  summary: string;
}

export interface AlertDeskRecord {
  acknowledged?: { at: string; clock?: string; actor: string };
  assignee?: string;
  escalated?: { at: string; clock?: string; actor: string };
  notes: { id: string; at: string; clock?: string; actor: string; text: string }[];
  notified: { department: string; at: string; clock?: string }[];
  analysis?: { at: string; revision: number; findings: { agent: string; text: string }[] };
  filed?: { at: string; clock?: string; actor: string };
}

export interface TaskNote {
  id: string;
  at: string;
  clock?: string;
  actor: string;
  text: string;
  kind?: "note" | "evidence";
}

export interface TaskDeskRecord {
  assignee?: string;
  priority?: "high" | "normal" | "low";
  deadline?: string;
  started?: { at: string; clock?: string; actor: string };
  blocker?: { at: string; clock?: string; actor: string; text: string };
  notes: TaskNote[];
  checks: string[];
  analysis?: { at: string; revision: number; findings: { agent: string; text: string }[] };
}

export interface ManualTask {
  id: string;
  title: string;
  flight: string;
  gate: string;
  department: string;
  status: "open" | "done";
}

export interface PassengerMessage {
  id: string;
  status: "draft" | "sent";
  template: string;
  title: string;
  body: string;
  passengerIds: string[];
  flight: string;
  clock?: string;
  actor?: string;
  deliveredIds: string[];
  failedIds: string[];
}

export interface SimulationState {
  sessionId: string;
  revision: number;
  incidentActive: boolean;
  flights: WatchFlight[];
  gates: GateSlot[];
  gateConflict: GateConflict;
  passengers: DemoPassenger[];
  stationTasks: StationTaskRecord[];
  activity: SimulationActivityEvent[];
  weatherNotes?: WeatherNote[];
  alertDesk?: Record<string, AlertDeskRecord>;
  taskDesk?: Record<string, TaskDeskRecord>;
  manualTasks?: ManualTask[];
  passengerMessages?: PassengerMessage[];
}