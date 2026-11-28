import { Suspense, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { ContactShadows, Environment, Html, Lightformer, Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  CONCOURSE_CENTER_X,
  GATE_X,
  WATCH_GATE_IDS,
  type ConcourseGateId,
} from "../../lib/concourse-layout";

export type RampGateId = ConcourseGateId;

export type RampSelection = { kind: "gate"; id: ConcourseGateId } | { kind: "flight"; id: "sw412" | "sw2847" };

export type RampSceneMode = "watch" | "gate-map";
export type RampMapView = "top" | "3d";
export type RampCameraFocus = "overview" | "pair";

export type GateLabel = {
  id: ConcourseGateId;
  detail: string;
  tone: "idle" | "amber" | "proposed" | "confirmed";
};

const CONCRETE = "#5c6a7e";
const JOINT = "#8492a6";
const FIELD = "#24362c";
const VEST = "#f0b429";
const VEST_ALT = "#e25b2a";

function usePointerCursor() {
  const gl = useThree((state) => state.gl);
  return {
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      gl.domElement.style.cursor = "pointer";
    },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      gl.domElement.style.cursor = "auto";
    },
  };
}

type TaxiKeyframe = { t: number; x: number; z: number; yaw: number };

const PARKED_C14: TaxiKeyframe[] = [
  { t: 0, x: -13.5, z: 0.6, yaw: 0.18 },
  { t: 1, x: -13.5, z: 0.6, yaw: 0.18 },
];

const DEPARTURE_LOOP: TaxiKeyframe[] = [
  { t: 0, x: -13.5, z: 0.6, yaw: 0.18 },
  { t: 8, x: -13.5, z: 0.6, yaw: 0.18 },
  { t: 16, x: -13.5, z: 4.8, yaw: 0.18 },
  { t: 21, x: -10.6, z: 5.5, yaw: Math.PI / 2 },
  { t: 34, x: 16, z: 5.3, yaw: Math.PI / 2 },
  { t: 40, x: 17.5, z: 8.4, yaw: Math.PI },
  { t: 48, x: 8, z: 8.6, yaw: -Math.PI / 2 },
  { t: 62, x: -14.2, z: 8.2, yaw: -Math.PI / 2 },
  { t: 70, x: -13.5, z: 3.6, yaw: 0.18 },
  { t: 76, x: -13.5, z: 0.6, yaw: 0.18 },
];

const ARRIVAL_LOOP: TaxiKeyframe[] = [
  { t: 0, x: 18, z: 8.6, yaw: -Math.PI / 2 },
  { t: 14, x: 1.5, z: 7.8, yaw: -Math.PI / 2 },
  { t: 22, x: -4.6, z: 3.4, yaw: -0.25 },
  { t: 30, x: -4.5, z: 1.35, yaw: 0.08 },
  { t: 40, x: -4.5, z: 1.35, yaw: 0.08 },
  { t: 48, x: -1.5, z: 6.2, yaw: Math.PI / 2 },
  { t: 62, x: 20, z: 6.6, yaw: Math.PI / 2 },
  { t: 68, x: 18, z: 8.6, yaw: -Math.PI / 2 },
];

function sampleLoop(keys: TaxiKeyframe[], time: number) {
  const duration = keys[keys.length - 1].t;
  const t = ((time % duration) + duration) % duration;
  let index = 0;
  while (index < keys.length - 2 && keys[index + 1].t < t) index += 1;
  const from = keys[index];
  const to = keys[index + 1];
  const span = Math.max(0.001, to.t - from.t);
  const eased = smoothstep((t - from.t) / span);
  let turn = to.yaw - from.yaw;
  if (turn > Math.PI) turn -= Math.PI * 2;
  if (turn < -Math.PI) turn += Math.PI * 2;
  return {
    x: from.x + (to.x - from.x) * eased,
    z: from.z + (to.z - from.z) * eased,
    yaw: from.yaw + turn * eased,
  };
}

function smoothstep(value: number) {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped * clamped * (3 - 2 * clamped);
}

const RampTimeContext = createContext<RefObject<number> | null>(null);

function RampTime({
  playing,
  speed,
  resetToken,
  children,
}: {
  playing: boolean;
  speed: number;
  resetToken: number;
  children: ReactNode;
}) {
  const time = useRef(0);
  useEffect(() => {
    time.current = 0;
  }, [resetToken]);
  useFrame((_, delta) => {
    if (!playing) return;
    time.current += Math.min(delta, 0.05) * speed;
  });
  return <RampTimeContext.Provider value={time}>{children}</RampTimeContext.Provider>;
}

function JetBody() {
  return (
      <group position={[0, 1.02, 0]}>
        <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
          <capsuleGeometry args={[0.48, 4.4, 4, 12]} />
          <meshStandardMaterial color="#304cb2" metalness={0.28} roughness={0.38} emissive="#16356f" emissiveIntensity={0.16} />
        </mesh>
        <mesh castShadow position={[0, 0.02, -3.05]} rotation={[-Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.48, 1.05, 12]} />
          <meshStandardMaterial color="#304cb2" metalness={0.28} roughness={0.38} emissive="#16356f" emissiveIntensity={0.16} />
        </mesh>
        <mesh position={[0.5, 0.16, -0.15]}>
          <boxGeometry args={[0.06, 0.14, 4.6]} />
          <meshStandardMaterial color="#d7e6f8" emissive="#f4f7fb" emissiveIntensity={0.35} roughness={0.25} />
        </mesh>
        <mesh position={[-0.5, 0.16, -0.15]}>
          <boxGeometry args={[0.06, 0.14, 4.6]} />
          <meshStandardMaterial color="#d7e6f8" emissive="#f4f7fb" emissiveIntensity={0.35} roughness={0.25} />
        </mesh>
        <mesh castShadow position={[0, -0.12, 0.15]}>
          <boxGeometry args={[7.2, 0.1, 1.25]} />
          <meshStandardMaterial color="#2a4fad" metalness={0.22} roughness={0.42} />
        </mesh>
        <mesh castShadow position={[1.65, -0.42, 0.2]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.26, 0.3, 1.35, 10]} />
          <meshStandardMaterial color="#243044" metalness={0.55} roughness={0.32} />
        </mesh>
        <mesh castShadow position={[-1.65, -0.42, 0.2]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.26, 0.3, 1.35, 10]} />
          <meshStandardMaterial color="#243044" metalness={0.55} roughness={0.32} />
        </mesh>
        <mesh castShadow position={[0, 0.72, 2.45]}>
          <boxGeometry args={[0.08, 1.2, 0.85]} />
          <meshStandardMaterial color="#304cb2" metalness={0.22} roughness={0.4} />
        </mesh>
        <mesh position={[0.08, 0.95, 2.45]}>
          <boxGeometry args={[0.04, 0.42, 0.55]} />
          <meshStandardMaterial color="#e31837" />
        </mesh>
        <mesh position={[0.08, 0.55, 2.45]}>
          <boxGeometry args={[0.04, 0.28, 0.55]} />
          <meshStandardMaterial color="#ffbf27" />
        </mesh>
        <mesh castShadow position={[0, 0.28, 2.62]}>
          <boxGeometry args={[2.3, 0.07, 0.62]} />
          <meshStandardMaterial color="#2a4fad" metalness={0.22} roughness={0.42} />
        </mesh>
        <mesh position={[0.85, -0.68, 1.15]}>
          <cylinderGeometry args={[0.06, 0.06, 0.72, 6]} />
          <meshStandardMaterial color="#1c2433" />
        </mesh>
        <mesh position={[-0.85, -0.68, 1.15]}>
          <cylinderGeometry args={[0.06, 0.06, 0.72, 6]} />
          <meshStandardMaterial color="#1c2433" />
        </mesh>
        <mesh position={[0, -0.68, -1.7]}>
          <cylinderGeometry args={[0.06, 0.06, 0.72, 6]} />
          <meshStandardMaterial color="#1c2433" />
    </mesh>
      </group>
  );
}

function LiveJet({
  loop,
  selected,
  onSelect,
  tag,
}: {
  loop: TaxiKeyframe[];
  selected: boolean;
  onSelect: () => void;
  tag: { title: string; detail: string; testId: string } | null;
}) {
  const time = useContext(RampTimeContext);
  const group = useRef<THREE.Group>(null);
  const cursor = usePointerCursor();
  useFrame(() => {
    const pose = sampleLoop(loop, time?.current ?? 0);
    if (!group.current) return;
    group.current.position.set(pose.x, 0, pose.z);
    group.current.rotation.set(0, pose.yaw, 0);
  });
  return (
    <group
      ref={group}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
      {...cursor}
    >
      {selected ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
          <ringGeometry args={[3.7, 4.02, 48]} />
          <meshBasicMaterial color="#9ec1ff" />
        </mesh>
      ) : null}
      <JetBody />
      <ContactShadows position={[0, 0.02, 0.2]} opacity={0.32} scale={9} blur={2.2} far={2.4} color="#1a2433" />
      {tag ? (
        <Html position={[0, 4.3, 0]} center zIndexRange={[40, 0]}>
          <button
            type="button"
            className={["ramp-label", "ramp-label--flight", selected ? "is-selected" : ""].filter(Boolean).join(" ")}
            data-testid={tag.testId}
            onClick={(event) => {
              event.stopPropagation();
              onSelect();
            }}
          >
            <strong>{tag.title}</strong>
            <span>{tag.detail}</span>
          </button>
        </Html>
      ) : null}
    </group>
  );
}

function JetBridge({ x }: { x: number }) {
  return (
    <group position={[x, 0, 0]}>
      <mesh castShadow position={[0, 2.15, -12.4]}>
        <cylinderGeometry args={[0.72, 0.78, 2.5, 18]} />
        <meshStandardMaterial color="#8ea0b8" metalness={0.55} roughness={0.28} />
      </mesh>
      <mesh castShadow position={[0, 2.2, -9.15]}>
        <boxGeometry args={[1.2, 1.2, 5.4]} />
        <meshStandardMaterial color="#9aabbf" metalness={0.4} roughness={0.32} />
      </mesh>
      <mesh position={[0, 2.45, -9.15]}>
        <boxGeometry args={[1.24, 0.18, 5.4]} />
        <meshStandardMaterial color="#d5e4f5" metalness={0.7} roughness={0.16} emissive="#9ec9ff" emissiveIntensity={0.2} />
      </mesh>
      <mesh castShadow position={[0, 1.75, -6.35]}>
        <boxGeometry args={[1.65, 1.7, 1.35]} />
        <meshStandardMaterial color="#a9b8cc" metalness={0.45} roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.85, -5.66]}>
        <boxGeometry args={[1.15, 0.7, 0.06]} />
        <meshStandardMaterial color="#d7e6f8" emissive="#9ec9ff" emissiveIntensity={0.55} metalness={0.2} roughness={0.18} />
      </mesh>
    </group>
  );
}

function Terminal({ centerX, width }: { centerX: number; width: number }) {
  const windows = useMemo(() => {
    const start = centerX - width / 2 + 2.5;
    const step = (width - 5) / 25;
    return Array.from({ length: 26 }, (_, index) => start + index * step);
  }, [centerX, width]);
  return (
    <group>
      <mesh castShadow receiveShadow position={[centerX, 2.55, -15.6]}>
        <boxGeometry args={[width, 5.1, 5.6]} />
        <meshStandardMaterial color="#4d5d76" roughness={0.62} metalness={0.12} />
      </mesh>
      <mesh castShadow position={[centerX, 5.2, -15.6]}>
        <boxGeometry args={[width + 1.2, 0.32, 6.2]} />
        <meshStandardMaterial color="#3c4c64" metalness={0.2} roughness={0.45} />
      </mesh>
      <mesh position={[centerX, 2.7, -12.72]}>
        <boxGeometry args={[width - 3, 2.35, 0.16]} />
        <meshStandardMaterial color="#16345c" emissive="#1d4e89" emissiveIntensity={0.4} metalness={0.35} roughness={0.22} />
      </mesh>
      {windows.map((x) => (
        <mesh key={x} position={[x, 2.75, -12.6]}>
          <boxGeometry args={[1.05, 1.35, 0.08]} />
          <meshStandardMaterial color="#ffe3b0" emissive="#ffc56a" emissiveIntensity={1.35} roughness={0.35} />
        </mesh>
      ))}
      <Html position={[centerX, 6.15, -15.2]} center zIndexRange={[12, 0]}>
        <div className="ramp-terminal">Concourse C</div>
      </Html>
    </group>
  );
}

function Apron({
  onClear,
  centerX,
  width,
  centerZ,
  depth,
  showTaxiLine,
}: {
  onClear: () => void;
  centerX: number;
  width: number;
  centerZ: number;
  depth: number;
  showTaxiLine: boolean;
}) {
  const cursor = usePointerCursor();
  const joints = useMemo(() => {
    const count = Math.floor(width / 12);
    const start = centerX - width / 2 + 6;
    return Array.from({ length: count }, (_, index) => start + index * 12);
  }, [centerX, width]);
  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[centerX, 0, centerZ]}
        receiveShadow
        onClick={(event) => {
          event.stopPropagation();
          onClear();
        }}
        onPointerOut={cursor.onPointerOut}
      >
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color={CONCRETE} roughness={0.42} metalness={0.38} envMapIntensity={0.85} />
      </mesh>
      {joints.map((x) => (
        <mesh key={x} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.012, centerZ]}>
          <planeGeometry args={[0.07, depth * 0.82]} />
          <meshStandardMaterial color={JOINT} />
        </mesh>
      ))}
      {showTaxiLine ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[centerX, 0.02, centerZ + depth * 0.28]}>
          <planeGeometry args={[Math.max(8, width - 8), 0.18]} />
          <meshStandardMaterial color="#e2b340" emissive="#a67c12" emissiveIntensity={0.35} />
        </mesh>
      ) : null}
    </group>
  );
}

function Stand({
  gate,
  selected,
  onSelect,
}: {
  gate: GateLabel & { x: number };
  selected: boolean;
  onSelect: () => void;
}) {
  const cursor = usePointerCursor();
  const outline = useMemo(() => {
    const width = 3.7;
    const depth = 5.4;
    return [
      new THREE.Vector3(-width, 0.07, -depth),
      new THREE.Vector3(width, 0.07, -depth),
      new THREE.Vector3(width, 0.07, depth),
      new THREE.Vector3(-width, 0.07, depth),
      new THREE.Vector3(-width, 0.07, -depth),
    ];
  }, []);

  return (
    <group position={[gate.x, 0, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 1.6]}>
        <planeGeometry args={[0.12, 15.5]} />
        <meshStandardMaterial color="#c5d2e4" emissive="#8ea4c4" emissiveIntensity={0.18} />
      </mesh>
      {gate.tone === "amber" ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 2.1]}>
          <planeGeometry args={[8.4, 12.2]} />
          <meshStandardMaterial color="#f0b45a" transparent opacity={0.42} />
        </mesh>
      ) : null}
      {gate.tone === "confirmed" ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 1.4]}>
          <planeGeometry args={[7.6, 11]} />
          <meshStandardMaterial color="#8eadd9" transparent opacity={0.28} />
        </mesh>
      ) : null}
      {gate.tone === "proposed" || gate.tone === "confirmed" || gate.tone === "amber" || selected ? (
        <Line
          points={outline}
          color={gate.tone === "amber" ? "#f5b04a" : "#9ec1ff"}
          dashed={gate.tone === "proposed"}
          dashSize={0.42}
          gapSize={0.26}
          lineWidth={gate.tone === "proposed" ? 2.5 : 3}
        />
      ) : null}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.04, 1.5]}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
        {...cursor}
      >
        <planeGeometry args={[7.4, 11.2]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <Html position={[0, 4.55, -8.6]} center zIndexRange={[40, 0]}>
        <button
          type="button"
          className={[
            "ramp-label",
            gate.tone === "amber" ? "is-amber" : "",
            gate.tone === "proposed" ? "is-proposed" : "",
            gate.tone === "confirmed" ? "is-confirmed" : "",
            selected ? "is-selected" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          data-testid={`ramp-gate-${gate.id}`}
          onClick={(event) => {
            event.stopPropagation();
            onSelect();
          }}
        >
          <strong>{gate.id}</strong>
          <span>{gate.detail}</span>
        </button>
      </Html>
    </group>
  );
}

function CrewMember({
  position,
  yaw = 0,
  vest = VEST,
}: {
  position: [number, number, number];
  yaw?: number;
  vest?: string;
}) {
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.72, 0]} castShadow>
        <capsuleGeometry args={[0.16, 0.42, 3, 6]} />
        <meshStandardMaterial color={vest} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.38, 0]} castShadow>
        <capsuleGeometry args={[0.13, 0.28, 2, 6]} />
        <meshStandardMaterial color="#2a3344" roughness={0.7} />
      </mesh>
      <mesh position={[0, 1.18, 0]} castShadow>
        <sphereGeometry args={[0.13, 8, 8]} />
        <meshStandardMaterial color="#e0b48a" roughness={0.7} />
      </mesh>
      <mesh position={[0, 1.28, 0]}>
        <cylinderGeometry args={[0.15, 0.16, 0.08, 8]} />
        <meshStandardMaterial color="#f4c430" roughness={0.45} />
      </mesh>
    </group>
  );
}

function BaggageCart({ position, yaw = 0 }: { position: [number, number, number]; yaw?: number }) {
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.32, 0]} castShadow>
        <boxGeometry args={[0.72, 0.28, 1.25]} />
        <meshStandardMaterial color="#d5dbe4" metalness={0.25} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.58, -0.15]} castShadow>
        <boxGeometry args={[0.55, 0.28, 0.7]} />
        <meshStandardMaterial color="#8d98a8" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.78, 0.22]} castShadow>
        <boxGeometry args={[0.48, 0.2, 0.45]} />
        <meshStandardMaterial color="#304cb2" roughness={0.55} />
      </mesh>
      {[
        [-0.28, 0.1, 0.42],
        [0.28, 0.1, 0.42],
        [-0.28, 0.1, -0.42],
        [0.28, 0.1, -0.42],
      ].map((wheel) => (
        <mesh key={wheel.join(",")} position={wheel as [number, number, number]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.1, 0.1, 0.08, 8]} />
          <meshStandardMaterial color="#1c2433" />
        </mesh>
      ))}
    </group>
  );
}

function BeltLoader({ position }: { position: [number, number, number] }) {
  return (
    <group position={position} rotation={[0, -0.35, 0]}>
      <mesh position={[0, 0.42, 0]} castShadow>
        <boxGeometry args={[0.95, 0.62, 1.55]} />
        <meshStandardMaterial color="#e7edf4" metalness={0.2} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.72, -0.35]}>
        <boxGeometry args={[0.7, 0.28, 0.55]} />
        <meshStandardMaterial color="#16356f" />
      </mesh>
      <mesh position={[0, 1.05, -1.15]} rotation={[0.5, 0, 0]} castShadow>
        <boxGeometry args={[0.62, 0.08, 2.1]} />
        <meshStandardMaterial color="#c5ced8" metalness={0.35} roughness={0.35} />
      </mesh>
    </group>
  );
}

function Tug({ position, yaw = 0 }: { position: [number, number, number]; yaw?: number }) {
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.38, 0.15]} castShadow>
        <boxGeometry args={[1.15, 0.55, 1.7]} />
        <meshStandardMaterial color="#f4c430" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.85, -0.2]} castShadow>
        <boxGeometry args={[1.05, 0.48, 0.85]} />
        <meshStandardMaterial color="#f4c430" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.88, -0.55]}>
        <boxGeometry args={[0.85, 0.32, 0.06]} />
        <meshStandardMaterial color="#9ec9ff" emissive="#9ec9ff" emissiveIntensity={0.25} />
      </mesh>
    </group>
  );
}

function Cone({ position }: { position: [number, number, number] }) {
  return (
    <mesh position={[position[0], 0.22, position[2]]} castShadow>
      <coneGeometry args={[0.12, 0.44, 8]} />
      <meshStandardMaterial color="#f97316" roughness={0.5} />
    </mesh>
  );
}

function LightPole({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 2.3, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.08, 4.6, 6]} />
        <meshStandardMaterial color="#9aa6b5" metalness={0.45} roughness={0.35} />
      </mesh>
      <mesh position={[0, 4.55, 0.2]}>
        <boxGeometry args={[0.7, 0.1, 0.32]} />
        <meshStandardMaterial color="#ffe7c2" emissive="#ffc56a" emissiveIntensity={0.7} />
      </mesh>
    </group>
  );
}

function RampSurround({
  centerX,
  centerZ,
  width,
  depth,
}: {
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
}) {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[centerX, -0.04, centerZ]} receiveShadow>
        <planeGeometry args={[width + 36, depth + 26]} />
        <meshStandardMaterial color={FIELD} roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[centerX, -0.02, centerZ + depth * 0.5 + 2.2]}>
        <planeGeometry args={[width + 18, 4.2]} />
        <meshStandardMaterial color="#3a4454" roughness={0.9} />
      </mesh>
      <LightPole position={[centerX - width * 0.42, 0, centerZ + depth * 0.42]} />
      <LightPole position={[centerX + width * 0.42, 0, centerZ + depth * 0.42]} />
      <LightPole position={[centerX - width * 0.46, 0, centerZ - depth * 0.15]} />
    </group>
  );
}

function RampActivity() {
  return (
    <group>
      <BeltLoader position={[-11.15, 0, 0.35]} />
      <Tug position={[-10.1, 0, 3.1]} yaw={-0.6} />
      <BaggageCart position={[-10.6, 0, 1.85]} yaw={0.4} />
      <BaggageCart position={[-9.7, 0, 1.35]} yaw={0.35} />
      <CrewMember position={[-11.7, 0, 1.7]} yaw={-0.8} />
      <CrewMember position={[-12.15, 0, -0.55]} yaw={0.4} vest={VEST_ALT} />
      <CrewMember position={[-10.35, 0, 2.15]} yaw={2.4} />
      <CrewMember position={[-14.6, 0, 2.5]} yaw={1.2} vest={VEST_ALT} />
      <Cone position={[-15.1, 0, 3.15]} />
      <Cone position={[-12.55, 0, 3.45]} />
      <Cone position={[-10.9, 0, 3.7]} />
      <BaggageCart position={[-3.4, 0, 2.4]} yaw={-0.2} />
      <CrewMember position={[-4.8, 0, 2.8]} yaw={0.6} />
      <CrewMember position={[5.2, 0, 2.2]} yaw={-1} vest={VEST_ALT} />
      <BaggageCart position={[6.1, 0, 1.6]} yaw={0.5} />
      <CrewMember position={[12.4, 0, 1.8]} yaw={2.2} />
      <Cone position={[13.8, 0, 3.1]} />
      <Tug position={[2.2, 0, 6.2]} yaw={1.4} />
    </group>
  );
}

const WATCH_EYE = new THREE.Vector3(-1.5, 4.4, 7.2);
const WATCH_TARGET = new THREE.Vector3(-12.4, 0.8, -1.2);

function RampCamera({
  mode,
  mapView,
  focus,
  zoomLevel = 1,
  frameToken = 0,
}: {
  mode: RampSceneMode;
  mapView: RampMapView;
  focus: RampCameraFocus;
  zoomLevel?: number;
  frameToken?: number;
}) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const pairCenter = (GATE_X.C14 + GATE_X.C19) / 2;

  const target = useMemo(() => {
    if (mode === "watch") return WATCH_TARGET;
    if (focus === "pair") {
      return mapView === "top" ? new THREE.Vector3(pairCenter, 0, 0) : new THREE.Vector3(pairCenter, 1.6, -4);
    }
    if (mapView === "top") return new THREE.Vector3(CONCOURSE_CENTER_X, 0, 0);
    return new THREE.Vector3(CONCOURSE_CENTER_X + 4, 1.8, -5);
  }, [mode, focus, pairCenter, mapView]);

  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const homeKey = `${mode}|${mapView}|${focus}|${zoomLevel}|${frameToken}`;
  const appliedHome = useRef("");

  useLayoutEffect(() => {
    if (size.width < 48 || size.height < 48) return;
    if (appliedHome.current === homeKey) return;
    appliedHome.current = homeKey;

    const fitZoom = (value: number) => Math.max(2, value);

    if (mode === "watch") {
      const perspective = camera as THREE.PerspectiveCamera;
      camera.position.copy(WATCH_EYE);
      camera.lookAt(target);
      if (perspective.isPerspectiveCamera) {
        perspective.fov = 32;
        perspective.zoom = zoomLevel;
      }
    } else {
      let zoom = 8;
      if (focus === "pair") {
      if (mapView === "top") {
        camera.position.set(pairCenter, 54, 0.001);
          camera.lookAt(target);
        zoom = fitZoom(Math.min(size.width / 44, size.height / 38));
      } else {
          camera.position.set(pairCenter + 22, 11, 24);
          camera.lookAt(target);
          zoom = fitZoom(Math.min(size.width / 58, size.height / 46));
      }
    } else if (mapView === "top") {
      camera.position.set(CONCOURSE_CENTER_X, 58, 0.001);
        camera.lookAt(target);
      zoom = fitZoom(Math.min(size.width / 78, size.height / 54));
    } else {
        camera.position.set(CONCOURSE_CENTER_X + 34, 12, 30);
        camera.lookAt(target);
        zoom = fitZoom(Math.min(size.width / 96, size.height / 68));
    }
    camera.zoom = zoom * zoomLevel;
    }
    camera.updateProjectionMatrix();
    if (controls.current) {
      controls.current.target.copy(target);
      controls.current.update();
    }
  }, [camera, size, homeKey, mode, mapView, focus, pairCenter, target, zoomLevel]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.72}
      zoomSpeed={0.85}
      panSpeed={0.7}
      enableRotate
      enablePan
      enableZoom
      zoomToCursor
      screenSpacePanning
      minDistance={mode === "watch" ? 3.5 : 0}
      maxDistance={mode === "watch" ? 80 : Infinity}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI / 2 - 0.06}
      minZoom={2}
      maxZoom={42}
    />
  );
}

function Scene({
  mode,
  mapView,
  cameraFocus,
  zoomLevel = 1,
  frameToken = 0,
  gates,
  selection,
  arrivalLabel,
  aircraftCaption,
  showFlightTags,
  playing,
  speed,
  resetToken,
  relocationPath,
  onSelect,
}: {
  mode: RampSceneMode;
  mapView: RampMapView;
  cameraFocus: RampCameraFocus;
  zoomLevel?: number;
  frameToken?: number;
  gates: (GateLabel & { x: number })[];
  selection: RampSelection | null;
  arrivalLabel: string;
  aircraftCaption: string;
  showFlightTags: boolean;
  playing: boolean;
  speed: number;
  resetToken: number;
  relocationPath: boolean;
  onSelect: (selection: RampSelection | null) => void;
}) {
  const aircraftSelected = selection?.kind === "flight" && selection.id === "sw412";
  const arrivalSelected = selection?.kind === "flight" && selection.id === "sw2847";
  const gateXs = gates.map((gate) => gate.x);
  const spanMin = Math.min(...gateXs);
  const spanMax = Math.max(...gateXs);
  const spanCenter = (spanMin + spanMax) / 2;
  const spanWidth = Math.max(24, spanMax - spanMin);
  const terminalWidth = mode === "gate-map" ? spanWidth + 16 : 44;
  const terminalCenter = mode === "gate-map" ? spanCenter : 0;
  const apronWidth = mode === "gate-map" ? spanWidth + 26 : 46;
  const apronDepth = mode === "gate-map" ? 36 : 32;
  const apronCenter = mode === "gate-map" ? spanCenter : 0;
  const apronCenterZ = mode === "gate-map" ? 1 : -6;
  return (
    <>
      <color attach="background" args={["#8ea4b8"]} />
      <hemisphereLight args={["#d7e6f8", "#667488", 0.72]} />
      <ambientLight intensity={0.32} />
      <directionalLight
        position={[18, 26, 14]}
        intensity={1.25}
        color="#fff6ea"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={1}
        shadow-camera-far={100}
        shadow-camera-left={mode === "gate-map" ? -56 : -30}
        shadow-camera-right={mode === "gate-map" ? 40 : 30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
        shadow-bias={-0.0006}
      />
      <directionalLight position={[-16, 10, 12]} intensity={0.42} color="#c5d6ff" />
      <directionalLight position={[-22, 7, -2]} intensity={0.38} color="#ffffff" />
      <pointLight position={[-8, 7, 12]} intensity={12} distance={26} decay={2} color="#f4f8ff" />
      <Environment resolution={256} environmentIntensity={0.48} frames={2}>
        <Lightformer form="rect" intensity={2.2} color="#fff4dc" position={[0, 8, -10]} scale={[28, 6, 1]} />
        <Lightformer form="rect" intensity={2.6} color="#f7fbff" position={[-8, 7, 12]} scale={[10, 4, 1]} />
        <Lightformer form="rect" intensity={1.4} color="#9ec1ff" position={[14, 6, 6]} scale={[12, 5, 1]} />
        <Lightformer form="rect" intensity={1.1} color="#ffffff" position={[-13, 3, 8]} rotation={[0, Math.PI / 2, 0]} scale={[6, 2, 1]} />
      </Environment>
      <RampCamera mode={mode} mapView={mapView} focus={cameraFocus} zoomLevel={zoomLevel} frameToken={frameToken} />
      <RampSurround centerX={apronCenter} centerZ={apronCenterZ} width={apronWidth} depth={apronDepth} />
      <Apron
        onClear={() => onSelect(null)}
        centerX={apronCenter}
        width={apronWidth}
        centerZ={apronCenterZ}
        depth={apronDepth}
        showTaxiLine={mode === "watch"}
      />
      <Terminal centerX={terminalCenter} width={terminalWidth} />
      {gates.map((gate) => (
        <JetBridge key={`bridge-${gate.id}`} x={gate.x} />
      ))}
      {gates.map((gate) => (
        <Stand
          key={gate.id}
          gate={gate}
          selected={selection?.kind === "gate" && selection.id === gate.id}
          onSelect={() => onSelect({ kind: "gate", id: gate.id })}
        />
      ))}
      {relocationPath ? (
        <Line
          points={[
            [-13.5, 0.12, 2.4],
            [0, 0.12, 5.6],
            [13.5, 0.12, 2.4],
          ]}
          color="#304cb2"
          dashed
          dashSize={0.55}
          gapSize={0.32}
          lineWidth={1.4}
        />
      ) : null}
      <RampTime playing={mode === "gate-map" ? false : playing} speed={speed} resetToken={resetToken}>
        <LiveJet
          loop={mode === "gate-map" ? PARKED_C14 : DEPARTURE_LOOP}
          selected={aircraftSelected || (mode === "gate-map" && selection?.kind === "gate" && selection.id === "C14")}
          onSelect={() => onSelect({ kind: "flight", id: "sw412" })}
          tag={showFlightTags ? { title: "SW 412", detail: aircraftCaption, testId: "ramp-aircraft" } : null}
        />
        {mode === "gate-map" ? null : (
          <LiveJet
            loop={ARRIVAL_LOOP}
            selected={arrivalSelected}
            onSelect={() => onSelect({ kind: "flight", id: "sw2847" })}
            tag={showFlightTags ? { title: "SW 2847", detail: arrivalLabel, testId: "ramp-arrival" } : null}
          />
        )}
      </RampTime>
      <RampActivity />
    </>
  );
}

function buildGateRows(labels: GateLabel[], visibleGateIds: ConcourseGateId[]) {
  return visibleGateIds.map((id) => {
    const label = labels.find((item) => item.id === id);
    return {
      id,
      x: GATE_X[id],
      detail: label?.detail ?? "Available",
      tone: label?.tone ?? "idle",
    };
  });
}

export function RampScene({
  labels,
  arrivalLabel,
  selection,
  onSelect,
  mode = "watch",
  mapView = "3d",
  cameraFocus = "overview",
  zoomLevel = 1,
  frameToken = 0,
  visibleGateIds = WATCH_GATE_IDS,
  showFlightTags = true,
  aircraftCaption = "On stand C14",
  relocationPath = false,
  badge = null,
}: {
  labels: GateLabel[];
  arrivalLabel: string;
  selection: RampSelection | null;
  onSelect: (selection: RampSelection | null) => void;
  mode?: RampSceneMode;
  mapView?: RampMapView;
  cameraFocus?: RampCameraFocus;
  zoomLevel?: number;
  frameToken?: number;
  visibleGateIds?: ConcourseGateId[];
  showFlightTags?: boolean;
  aircraftCaption?: string;
  relocationPath?: boolean;
  badge?: ReactNode;
}) {
  const gates = buildGateRows(labels, visibleGateIds);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [resetToken, setResetToken] = useState(0);

  return (
    <div className="ramp-stage" data-testid="ramp-scene">
      {badge}
      {mode === "gate-map" ? null : (
      <div className="ramp-playback" role="group" aria-label="Ramp playback">
        <button
          type="button"
          className="ramp-playback-button"
          aria-pressed={playing}
          onClick={() => setPlaying((value) => !value)}
          data-testid="ramp-playback-toggle"
        >
          {playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          className="ramp-playback-button"
          onClick={() => setResetToken((value) => value + 1)}
          data-testid="ramp-playback-restart"
        >
          Restart
        </button>
        <button
          type="button"
          className="ramp-playback-button"
          aria-pressed={speed === 2}
          onClick={() => setSpeed((value) => (value === 1 ? 2 : 1))}
          data-testid="ramp-playback-speed"
        >
          {speed}×
        </button>
        <span className="ramp-playback-hint">{playing ? "Live" : "Paused"} · drag, scroll, right-drag</span>
      </div>
      )}
      <Canvas
        orthographic={mode !== "watch"}
        shadows
        resize={{ scroll: false, debounce: { scroll: 0, resize: 0 } }}
        camera={
          mode === "watch"
            ? { fov: 32, position: [WATCH_EYE.x, WATCH_EYE.y, WATCH_EYE.z], near: 0.1, far: 400 }
            : { position: [26, 20, 32], zoom: 12, near: 0.1, far: 300 }
        }
        dpr={[1, 1.6]}
        style={{ width: "100%", height: "100%", display: "block" }}
        gl={{ antialias: true, alpha: false, toneMapping: THREE.ACESFilmicToneMapping }}
        onCreated={({ gl, camera }) => {
          gl.toneMappingExposure = 1.05;
          gl.shadowMap.type = THREE.PCFSoftShadowMap;
          camera.lookAt(mode === "watch" ? WATCH_TARGET : new THREE.Vector3(CONCOURSE_CENTER_X, 0, 0));
        }}
        onPointerMissed={() => onSelect(null)}
      >
        <Suspense fallback={null}>
          <Scene
            mode={mode}
            mapView={mapView}
            cameraFocus={cameraFocus}
            zoomLevel={zoomLevel}
            frameToken={frameToken}
            gates={gates}
            selection={selection}
            arrivalLabel={arrivalLabel}
            aircraftCaption={aircraftCaption}
            showFlightTags={showFlightTags}
            playing={playing}
            speed={speed}
            resetToken={resetToken}
            relocationPath={relocationPath}
            onSelect={onSelect}
          />
        </Suspense>
      </Canvas>
    </div>
  );
}

