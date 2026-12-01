import { useMemo } from "react";
import type { AgentOption, ConsolidatedRecommendation, DemoSnapshot } from "../types/contracts";

function uniqueStrings(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function optionSignature(option: AgentOption): string {
  return JSON.stringify([option.risks, option.tradeoffs]);
}

function groupOptionsByDetail(options: AgentOption[]): { signature: string; items: AgentOption[] }[] {
  const map = new Map<string, AgentOption[]>();
  for (const option of options) {
    const sig = optionSignature(option);
    const bucket = map.get(sig) ?? [];
    bucket.push(option);
    map.set(sig, bucket);
  }
  return [...map.entries()].map(([signature, items]) => ({ signature, items }));
}

function AlternateGroup({ items, defaultOpen }: { items: AgentOption[]; defaultOpen?: boolean }) {
  const sample = items[0];
  const isSharedTemplate = items.length > 1;

  return (
    <div className="decision-alt-group">
      <ul className="decision-alt-chips" aria-label="Alternate airports for review">
        {items.map((option) => (
          <li key={option.id}>
            <span className="decision-alt-chip">{option.airport ?? option.label.replace(/^Review\s+/i, "").split("—")[0].trim()}</span>
          </li>
        ))}
      </ul>
      {isSharedTemplate ? (
        <p className="decision-alt-note">
          Same classroom template for each code above — not ranked, not cleared for diversion.
        </p>
      ) : (
        <p className="decision-alt-note">{sample.label}</p>
      )}
      <details className="decision-alt-details" open={defaultOpen}>
        <summary>
          {isSharedTemplate ? `Shared review checklist (${items.length})` : "Review checklist"}
        </summary>
        {sample.risks.length > 0 && (
          <ul className="decision-checklist">
            {sample.risks.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
        )}
        {sample.tradeoffs.length > 0 && (
          <ul className="decision-checklist decision-checklist--muted">
            {sample.tradeoffs.map((item, index) => (
              <li key={`${sample.id}-t-${index}`}>{item}</li>
            ))}
          </ul>
        )}
        <p className="source-line">Source: {sample.source}</p>
      </details>
    </div>
  );
}

function CompactOptionList({ options, heading }: { options: AgentOption[]; heading: string }) {
  const groups = useMemo(() => groupOptionsByDetail(options), [options]);
  if (options.length === 0) return null;
  return (
    <section className="decision-block">
      <h3 className="decision-block-title">{heading}</h3>
      {groups.map((group) => (
        <AlternateGroup key={group.signature} items={group.items} defaultOpen={groups.length === 1} />
      ))}
    </section>
  );
}

function FactsPanel({ known, unknown }: { known: string[]; unknown: string[] }) {
  const knownUnique = useMemo(() => uniqueStrings(known), [known]);
  const unknownUnique = useMemo(() => uniqueStrings(unknown), [unknown]);
  return (
    <details className="decision-facts" open>
      <summary>
        Known <span className="decision-count">{knownUnique.length}</span>
        <span className="decision-facts-sep" aria-hidden="true">
          ·
        </span>
        Unknown <span className="decision-count">{unknownUnique.length}</span>
      </summary>
      <p className="decision-facts-hint">Duplicates from both agents are shown once.</p>
      <div className="decision-facts-grid">
        <div>
          <h4 className="decision-facts-label">Known</h4>
          <ul className="decision-facts-list">
            {knownUnique.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="decision-facts-label decision-facts-label--warn">Unknown</h4>
          <ul className="decision-facts-list decision-facts-list--unknown">
            {unknownUnique.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </details>
  );
}

function RecommendationBody({ recommendation }: { recommendation: ConsolidatedRecommendation }) {
  const knownUnique = uniqueStrings(recommendation.knownFacts);

  return (
    <div className="decision-body" data-testid="recommendation">
      <div className="decision-hero">
        <p className="decision-hero-lead">{recommendation.lead}</p>
        <details className="decision-narrative">
          <summary>Full narrative (agents + Puter)</summary>
          <p className="summary-copy">{recommendation.summary}</p>
          <p className="source-line" data-testid="narrative-source">
            {recommendation.narrativeSource === "puter"
              ? `Narrative written by Puter.js (${recommendation.narrativeModel}). Counts, options, and unknowns still come from the tools.`
              : "Narrative built from the tool results. Puter.js did not write this run."}
          </p>
        </details>
      </div>

      <ul className="decision-glance" aria-label="Key facts at a glance">
        {knownUnique.slice(0, 5).map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>

      <CompactOptionList options={recommendation.operationalOptions} heading="Operational options (not ranked)" />

      <FactsPanel known={recommendation.knownFacts} unknown={recommendation.unknowns} />

      <details className="decision-block decision-block--passengers">
        <summary>Passengers &amp; assistance</summary>
        <p data-testid="passenger-impact">{recommendation.passengerConsequences}</p>
        <p className="decision-assist">{recommendation.requiredAssistance}</p>
      </details>

      <details className="decision-block">
        <summary>Customer service options ({recommendation.customerOptions.length})</summary>
        <ol className="decision-cs-options">
          {recommendation.customerOptions.map((option) => (
            <li key={option.id}>
              <strong>{option.label}</strong>
              {option.tradeoffs[0] ? <p>{option.tradeoffs[0]}</p> : null}
            </li>
          ))}
        </ol>
      </details>

      <details className="decision-block">
        <summary>Draft notification — not sent</summary>
        <pre className="draft">{recommendation.draftNotification}</pre>
        <p className="source-line">Draft only. Approval does not send it.</p>
      </details>

      {recommendation.agentSupport.length > 0 && (
        <details className="decision-block">
          <summary>Support agent findings ({recommendation.agentSupport.length})</summary>
          <ul className="decision-support-grid">
            {recommendation.agentSupport.map((entry) => (
              <li key={entry.agent}>
                <strong>{entry.agent.replace(/-/g, " ")}</strong>
                <p>{entry.summary}</p>
                <p className="source-line">{entry.recommendedNextStep}</p>
              </li>
            ))}
          </ul>
        </details>
      )}

      <details className="decision-sources">
        <summary>Sources</summary>
        <p className="source-line">{recommendation.sources.join(" · ")}</p>
      </details>
    </div>
  );
}

export function DecisionPanel({
  snapshot,
  approver,
  onApprover,
  onApprove,
  onReject,
}: {
  snapshot: DemoSnapshot;
  approver: string;
  onApprover: (value: string) => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  const recommendation = snapshot.recommendation;
  const canDecide = snapshot.phase === "awaiting_decision" && approver.trim().length > 0;
  const failureSummary =
    snapshot.csResult?.status === "error"
      ? snapshot.csResult.summary
      : snapshot.opsResult?.status === "error"
        ? snapshot.opsResult.summary
        : "";
  const showGate = Boolean(recommendation) && snapshot.phase === "awaiting_decision";

  return (
    <section id="decision" className="card card--panel decision-panel" aria-labelledby="decision-heading">
      <header className="decision-header">
        <div>
          <h2 id="decision-heading">Decision</h2>
          <p className="lede decision-lede">
            {recommendation
              ? "Human approval gate — approve or reject records a simulated decision only."
              : "Ground stop runs in Ops Intelligence first. When both agents finish, their merged recommendation appears here."}
          </p>
        </div>
      </header>

      {showGate ? (
        <div className="decision-gate decision-gate--top" data-testid="decision-gate">
          <label className="approver">
            Approver
            <input
              data-testid="approver"
              value={approver}
              spellCheck={false}
              onChange={(event) => onApprover(event.target.value)}
            />
          </label>
          {approver.trim().length === 0 ? (
            <p className="empty">Enter a name to record the decision.</p>
          ) : null}
          <div className="decision-actions">
            <button type="button" className="button primary" data-testid="approve" disabled={!canDecide} onClick={onApprove}>
              Approve simulated plan
            </button>
            <button type="button" className="button danger" data-testid="reject" disabled={!canDecide} onClick={onReject}>
              Reject
            </button>
          </div>
          <p className="source-line decision-gate-note">
            Does not divert aircraft, contact ATC, or send passenger messages.
          </p>
        </div>
      ) : null}

      {snapshot.outcome ? (
        <p className={`outcome outcome-${snapshot.decision}`} data-testid="outcome">
          {snapshot.outcome}
        </p>
      ) : null}

      {snapshot.phase === "incomplete" ? (
        <div className="fallback" data-testid="fallback">
          <h3>No recommendation</h3>
          <p>{failureSummary}</p>
          <p>Approve and Reject stay off. A failed tool is not a clearance.</p>
        </div>
      ) : null}

      {recommendation ? (
        <RecommendationBody recommendation={recommendation} />
      ) : snapshot.phase === "incomplete" ? null : (
        <div className="decision-steps" data-testid="decision-steps">
          <p className="empty" style={{ marginBottom: "0.75rem" }}>
            No recommendation yet. Start the case from Ops Intelligence.
          </p>
          <ol className="decision-steps-list">
            <li>
              Open Ops Intelligence and choose <strong>Ground stop</strong>.
            </li>
            <li>Wait for Flight Operations, then Customer Service.</li>
            <li>Read the recommendation on this page.</li>
            <li>Approve or reject — Audit keeps the record either way.</li>
          </ol>
        </div>
      )}

      {!showGate && recommendation ? (
        <div className="decision-gate">
          <label className="approver">
            Approver
            <input
              data-testid="approver"
              value={approver}
              spellCheck={false}
              onChange={(event) => onApprover(event.target.value)}
            />
          </label>
          {snapshot.phase === "awaiting_decision" && approver.trim().length === 0 ? (
            <p className="empty">Enter a name to record the decision.</p>
          ) : null}
          <div className="decision-actions">
            <button type="button" className="button primary" data-testid="approve" disabled={!canDecide} onClick={onApprove}>
              Approve simulated plan
            </button>
            <button type="button" className="button danger" data-testid="reject" disabled={!canDecide} onClick={onReject}>
              Reject
            </button>
          </div>
          <p className="source-line">Approving records a simulated decision only. It does not divert an aircraft, contact ATC, assign crew, or send passenger messages.</p>
        </div>
      ) : null}
    </section>
  );
}