import { useMemo, useState } from "react";
import { AgentRoster } from "./AgentRoster";
import { AGENT_ROSTER, type AgentRosterId } from "../lib/agent-roster";
import { canRun } from "../orchestration/orchestrator";
import type { AgentResult, AgentRunState, DemoSnapshot, ToolCallRecord } from "../types/contracts";

type Tone = "idle" | "running" | "waiting" | "complete" | "error";
type Tab = "overview" | "tools" | "results" | "history" | "architecture";

interface AgentView {
  id: AgentRosterId;
  name: string;
  role: string;
  tone: Tone;
  status: string;
  task: string;
  tools: ToolCallRecord[];
  result: AgentResult | null;
  x: number;
  y: number;
}

const PLACES: Record<AgentRosterId, { x: number; y: number }> = {
  orchestrator: { x: 50, y: 46 },
  "route-planning": { x: 78, y: 18 },
  "customer-service": { x: 86, y: 62 },
  scheduling: { x: 62, y: 84 },
  communications: { x: 38, y: 84 },
  "compliance-safety": { x: 14, y: 62 },
  maintenance: { x: 22, y: 18 },
};

function toneOf(state: AgentRunState | "phase", phase?: DemoSnapshot["phase"]): Tone {
  if (state === "phase") {
    if (phase === "running") return "running";
    if (phase === "awaiting_decision") return "waiting";
    if (phase === "decided") return "complete";
    if (phase === "incomplete") return "error";
    return "idle";
  }
  if (state === "Running") return "running";
  if (state === "Waiting") return "waiting";
  if (state === "Complete") return "complete";
  if (state === "Error") return "error";
  return "idle";
}

const NAMES: Record<AgentRosterId, string> = {
  orchestrator: "Orchestrator",
  "route-planning": "Aircraft Planning",
  "customer-service": "Customer Service",
  scheduling: "Scheduling",
  communications: "Communications",
  "compliance-safety": "Compliance / Safety",
  maintenance: "Maintenance",
};

function views(snapshot: DemoSnapshot, classroom: boolean): AgentView[] {
  const roster = (id: AgentRosterId) => AGENT_ROSTER.find((entry) => entry.id === id);
  const idleTask = "Not delegated for the classroom incident.";
  const base = (id: AgentRosterId): Pick<AgentView, "id" | "name" | "role" | "x" | "y"> => ({
    id,
    name: NAMES[id],
    role: roster(id)?.tagline ?? "",
    ...PLACES[id],
  });
  if (classroom) {
    return (Object.keys(NAMES) as AgentRosterId[]).map((id) => ({
      ...base(id),
      tone: "idle",
      status: "Idle",
      task: idleTask,
      tools: [],
      result: null,
    }));
  }
  const orch = toneOf("phase", snapshot.phase);
  return [
    {
      ...base("orchestrator"),
      tone: orch,
      status: orch === "idle" ? "Idle" : orch === "running" ? "Running" : orch === "waiting" ? "Awaiting approval" : orch === "complete" ? "Completed" : "Error",
      task: snapshot.phase === "idle" ? "Waiting for operational event" : snapshot.opsAction || "Coordinating",
      tools: [],
      result: null,
    },
    {
      ...base("route-planning"),
      tone: toneOf(snapshot.opsRunState),
      status: snapshot.opsRunState,
      task: snapshot.opsAction,
      tools: snapshot.opsHistory,
      result: snapshot.opsResult,
    },
    {
      ...base("customer-service"),
      tone: toneOf(snapshot.csRunState),
      status: snapshot.csRunState,
      task: snapshot.csAction,
      tools: snapshot.csHistory,
      result: snapshot.csResult,
    },
    ...(["scheduling", "communications", "compliance-safety", "maintenance"] as const).map((id) => {
      const slot = snapshot.agentSlots[id];
      return {
        ...base(id),
        tone: toneOf(slot.runState),
        status: slot.runState,
        task: slot.action,
        tools: slot.history,
        result: slot.result,
      };
    }),
  ];
}

export function InspectAgents({
  snapshot,
  onBack,
  onOpenAlerts,
  onRetry,
}: {
  snapshot: DemoSnapshot;
  onBack: () => void;
  onOpenAlerts: () => void;
  onRetry: () => void;
}) {
  const hasRun = snapshot.scenarioId !== null || snapshot.phase !== "idle";
  const [session, setSession] = useState(hasRun ? "ground-stop" : "classroom");
  const classroom = session === "classroom" || !hasRun;
  const agents = useMemo(() => views(snapshot, classroom), [snapshot, classroom]);
  const [selectedId, setSelectedId] = useState<AgentRosterId>("orchestrator");
  const [statusFilter, setStatusFilter] = useState("all");
  const [tab, setTab] = useState<Tab>("overview");
  const [toolIndex, setToolIndex] = useState(0);
  const [copied, setCopied] = useState("");
  const selected = agents.find((agent) => agent.id === selectedId) ?? agents[0];
  const directory = agents.filter((agent) => statusFilter === "all" || agent.tone === statusFilter);
  const running = agents.filter((agent) => agent.tone === "running").length;
  const completed = agents.filter((agent) => agent.tone === "complete").length;
  const errors = agents.filter((agent) => agent.tone === "error").length;
  const live = agents.some((agent) => agent.tone === "running");
  const retryReason = canRun(snapshot)
    ? ""
    : "The ground-stop run is not waiting to start. The classroom incident does not retry through that orchestrator.";
  const tool = selected.tools[toolIndex] ?? null;

  async function copyText(label: string, value: string) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(label);
  }

  function exportReport() {
    const lines = [
      selected.name,
      `Status: ${selected.status}`,
      `Task: ${selected.task}`,
      `Tool calls: ${selected.tools.length}`,
      selected.result ? `Result: ${selected.result.summary}` : "Result: none recorded",
      ...selected.tools.map((call, index) => `${index + 1}. ${call.name} · ${call.ok ? "ok" : "failed"} · ${call.summary}`),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selected.id}-execution.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="page-screen ia-screen" aria-labelledby="inspect-agents-heading">
      <button type="button" className="ia-back" onClick={onBack}>
        <span aria-hidden="true">←</span> Back to Operations Activity
      </button>
      <header className="fw-head">
        <div>
          <h2 id="inspect-agents-heading">Agent inspector</h2>
          <p>Monitor orchestration, execution and results</p>
        </div>
        <span className="wx-source">{live ? "Running" : "Standby"}</span>
      </header>
      <div className="ac-kpis">
        <article className="ac-kpi"><strong>{String(agents.length).padStart(2, "0")}</strong><span>Total agents</span></article>
        <article className="ac-kpi"><strong>{String(running).padStart(2, "0")}</strong><span>Running</span></article>
        <article className="ac-kpi is-resolved"><strong>{String(completed).padStart(2, "0")}</strong><span>Completed</span></article>
        <article className="ac-kpi is-critical"><strong>{String(errors).padStart(2, "0")}</strong><span>Errors</span></article>
      </div>
      <div className="ia-toolbar">
        <label>
          Execution
          <select value={session} onChange={(event) => setSession(event.target.value)}>
            <option value="classroom">Classroom incident</option>
            {hasRun ? <option value="ground-stop">Ground-stop run</option> : null}
          </select>
        </label>
        <label>
          Status
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All</option>
            <option value="idle">Idle</option>
            <option value="running">Running</option>
            <option value="waiting">Awaiting approval</option>
            <option value="complete">Completed</option>
            <option value="error">Failed</option>
          </select>
        </label>
        <button type="button" disabled={!canRun(snapshot)} title={retryReason || undefined} onClick={onRetry}>Retry run</button>
        <button type="button" onClick={onOpenAlerts}>Open alerts</button>
      </div>
      {retryReason ? <p className="wx-source">{retryReason}</p> : null}
      <div className={`ia-net ${live ? "is-live" : ""}`} data-testid="agent-network">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {agents.filter((agent) => agent.id !== "orchestrator").map((agent) => (
            <line key={agent.id} x1="50" y1="46" x2={agent.x} y2={agent.y} />
          ))}
        </svg>
        {agents.map((agent) => (
          <button
            key={agent.id}
            type="button"
            className={agent.id === selected.id ? `ia-node is-${agent.tone} is-on` : `ia-node is-${agent.tone}`}
            style={{ left: `${agent.x}%`, top: `${agent.y}%` }}
            onClick={() => { setSelectedId(agent.id); setToolIndex(0); setTab("overview"); }}
          >
            <strong>{agent.name}</strong>
            <span>{agent.status}</span>
          </button>
        ))}
      </div>
      <div className="ia-split">
        <ul className="ia-directory" aria-label="Agents">
          {directory.map((agent) => (
            <li key={agent.id}>
              <button type="button" className={agent.id === selected.id ? "is-on" : ""} onClick={() => { setSelectedId(agent.id); setToolIndex(0); setTab("overview"); }}>
                <strong>{agent.name}</strong>
                <span>{agent.status}</span>
              </button>
            </li>
          ))}
          {directory.length === 0 ? <li className="wx-source">No agent is in that state.</li> : null}
        </ul>
        <article className="ia-inspector">
          <header>
            <div>
              <h3>{selected.name}</h3>
              <p>{selected.role}</p>
            </div>
            <span className={`ac-life is-${selected.tone}`}>{selected.status}</span>
          </header>
          <div className="ac-tabs" role="tablist">
            {(["overview", "tools", "results", "history", "architecture"] as const).map((item) => (
              <button key={item} type="button" aria-pressed={tab === item} onClick={() => setTab(item)}>
                {item === "architecture" ? "Architecture" : item[0].toUpperCase() + item.slice(1)}
              </button>
            ))}
          </div>
          {tab === "overview" ? (
            <dl className="ac-facts">
              <div><dt>Execution status</dt><dd>{selected.status}</dd></div>
              <div><dt>Tool calls</dt><dd>{selected.tools.length}</dd></div>
              <div><dt>Current task</dt><dd>{selected.task || "Waiting for operational event"}</dd></div>
              <div><dt>Duration</dt><dd>Not recorded</dd></div>
            </dl>
          ) : null}
          {tab === "tools" ? (
            selected.tools.length === 0 ? <p>No tool calls are recorded.</p> : (
              <div className="ia-tools">
                <ul>
                  {selected.tools.map((call, index) => (
                    <li key={`${call.name}-${index}`}>
                      <button type="button" className={index === toolIndex ? "is-on" : ""} onClick={() => setToolIndex(index)}>
                        {call.name} · {call.ok ? "Result" : "Failed"}
                      </button>
                    </li>
                  ))}
                </ul>
                {tool ? (
                  <div>
                    <p>{tool.summary}</p>
                    <pre>{JSON.stringify({ input: tool.input, result: tool.result }, null, 2)}</pre>
                    <button type="button" onClick={() => void copyText(tool.name, JSON.stringify({ input: tool.input, result: tool.result, summary: tool.summary }, null, 2))}>Copy output</button>
                  </div>
                ) : null}
              </div>
            )
          ) : null}
          {tab === "results" ? (
            selected.result ? (
              <>
                <p>{selected.result.summary}</p>
                <p className="wx-source">{selected.result.recommendedNextStep}</p>
                {selected.result.unknowns.length ? <p className="wx-source">Unknown: {selected.result.unknowns.join(" ")}</p> : null}
                <p className="wx-source">{selected.result.requiresHumanApproval ? "This result still needs a human decision." : "No approval flag is set."}</p>
              </>
            ) : <p>No result is recorded. This agent has not returned findings for the selected run.</p>
          ) : null}
          {tab === "history" ? (
            selected.tools.length === 0 ? <p>No execution record is stored for this agent.</p> : (
              <ol className="ac-history">
                {selected.tools.map((call, index) => (
                  <li key={`${call.name}-${index}`}><strong>{call.name}</strong><p>{call.summary}</p></li>
                ))}
              </ol>
            )
          ) : null}
          {tab === "architecture" ? <AgentRoster /> : null}
          <div className="ac-actions">
            <button type="button" disabled={!selected.result && selected.tools.length === 0} onClick={() => void copyText("report", `${selected.name}\n${selected.task}\n${selected.result?.summary ?? ""}`)}>Copy execution</button>
            <button type="button" onClick={exportReport}>Export report</button>
            {copied ? <span className="wx-source">Copied {copied}</span> : null}
          </div>
        </article>
      </div>
    </section>
  );
}
