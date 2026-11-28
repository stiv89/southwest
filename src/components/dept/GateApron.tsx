import type { ConcourseGateId } from "../../lib/concourse-layout";
import type { RampSelection } from "./RampScene";

export type ApronGateView = {
  id: Extract<ConcourseGateId, "C14" | "C15" | "C19">;
  status: "Occupied" | "Available" | "Reserved" | "Conflict";
  flight: string;
  selected: boolean;
};

const STANDS = [
  { id: "C14" as const, x: 168 },
  { id: "C15" as const, x: 450 },
  { id: "C19" as const, x: 732 },
];

export function GateApron({
  gates,
  aircraftX,
  aircraftSelected,
  path,
  zoom,
  onSelect,
}: {
  gates: ApronGateView[];
  aircraftX: number;
  aircraftSelected: boolean;
  path: boolean;
  zoom: number;
  onSelect: (selection: RampSelection) => void;
}) {
  return (
    <div className="gm-apron" data-testid="gate-apron" style={{ ["--gm-zoom" as string]: zoom }}>
      <svg viewBox="0 0 900 560" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Concourse C apron">
        <rect width="900" height="560" fill="#e6e8ec" />
        <rect x="36" y="28" width="828" height="78" rx="12" fill="#142d58" />
        <text x="56" y="74" fill="#fff" fontSize="18" fontFamily="Inter, sans-serif" fontWeight="650">
          Concourse C
        </text>
        <text x="844" y="74" fill="#dbe4f5" fontSize="13" fontFamily="Inter, sans-serif" textAnchor="end">
          MCI
        </text>
        <path d="M70 250 H830" stroke="#c5cad3" strokeWidth="10" strokeLinecap="round" />
        <path d="M70 430 H830" stroke="#c5cad3" strokeWidth="18" strokeLinecap="round" />
        <path d="M90 430 H810" stroke="#fff" strokeWidth="2" strokeDasharray="14 12" />
        {path ? (
          <path
            d="M168 300 C280 390 620 390 732 300"
            fill="none"
            stroke="#304cb2"
            strokeWidth="2.5"
            strokeDasharray="7 7"
          />
        ) : null}
        {STANDS.map((stand) => {
          const gate = gates.find((item) => item.id === stand.id);
          return (
            <g key={stand.id}>
              <rect x={stand.x - 9} y="106" width="18" height="58" rx="4" fill="#9aa3b2" />
              <rect
                x={stand.x - 78}
                y="168"
                width="156"
                height="168"
                rx="14"
                fill={gate?.selected ? "#f7f8fb" : "#f3f4f6"}
                stroke={gate?.selected ? "#304cb2" : "#d5dbe3"}
                strokeWidth={gate?.selected ? 2 : 1}
              />
              <text x={stand.x} y="196" textAnchor="middle" fill="#142d58" fontSize="16" fontFamily="Inter, sans-serif" fontWeight="700">
                {stand.id}
              </text>
              <text x={stand.x} y="312" textAnchor="middle" fill="#64748b" fontSize="12" fontFamily="Inter, sans-serif">
                {gate?.status ?? "Available"}
              </text>
              <rect
                x={stand.x - 78}
                y="168"
                width="156"
                height="168"
                rx="14"
                fill="transparent"
                className="gm-hit"
                role="button"
                tabIndex={0}
                aria-label={`Gate ${stand.id}`}
                onClick={() => onSelect({ kind: "gate", id: stand.id })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") onSelect({ kind: "gate", id: stand.id });
                }}
              >
                <title>{stand.id}</title>
              </rect>
            </g>
          );
        })}
        <g
          className={aircraftSelected ? "gm-aircraft is-on" : "gm-aircraft"}
          transform={`translate(${aircraftX} 250)`}
          role="button"
          tabIndex={0}
          aria-label="SW 412"
          onClick={() => onSelect({ kind: "flight", id: "sw412" })}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") onSelect({ kind: "flight", id: "sw412" });
          }}
        >
          <title>SW 412</title>
          <ellipse cx="0" cy="8" rx="46" ry="16" fill="rgba(20,45,88,0.12)" />
          <path d="M0-42c7 0 9 16 9 34 0 16-4 28-9 36-5-8-9-20-9-36 0-18 2-34 9-34z" fill="#304cb2" />
          <path d="M-8-2-46 16l2 8 36-12z" fill="#243f96" />
          <path d="M8-2 46 16l-2 8-36-12z" fill="#243f96" />
          <path d="M-18 24 0 12 18 24 16 30 0 20-16 30z" fill="#e31837" />
          <ellipse cx="-22" cy="10" rx="4" ry="8" fill="#1b2744" />
          <ellipse cx="22" cy="10" rx="4" ry="8" fill="#1b2744" />
          <path d="M-1.4-24h2.8v48h-2.8z" fill="#ffbf27" />
          {aircraftSelected ? <rect x="-50" y="-48" width="100" height="96" rx="18" fill="none" stroke="#304cb2" strokeWidth="1.5" /> : null}
        </g>
      </svg>
      <p className="gm-caption">Simulated airport layout</p>
    </div>
  );
}
