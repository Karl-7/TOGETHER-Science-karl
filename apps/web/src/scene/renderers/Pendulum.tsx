// pendulum: stand, pivot, string and bob from the measured range, pass events on a time ring,
// and the dashed theory ghost. Geometry comes resolved from @together/scene.
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { NodeState } from '@together/scene';
import { GapMarker, SensorRig } from '../apparatus/SensorRig';
import { EvidenceLine, Label, circlePoints } from '../primitives';
import type { LayerDef, SceneExtras, SceneState } from '../types';
import type { OverlayProps, RendererProps, TemplateRenderer } from './contract';

type V3 = [number, number, number];
const RING_R = 0.22;
const MAX_DOTS = 256;

const pos = (n: NodeState | undefined): V3 | null => (n?.status === 'ok' || n?.status === 'static') && n.transform ? (n.transform.position as V3) : null;
const seg = (n: NodeState | undefined): [V3, V3] | null => (n?.status === 'ok' && n.data?.type === 'segment' ? [n.data.from as V3, n.data.to as V3] : null);

function Stand({ node, pivot, theme }: { node: NodeState | undefined; pivot: V3 | null; theme: RendererProps['theme'] }) {
  const base = pos(node);
  if (!base || !pivot) return null;
  const top = typeof node?.params.heightM === 'number' ? node.params.heightM : pivot[1] + 0.03;
  const armLen = Math.abs(base[2] - pivot[2]);
  return (
    <group>
      <mesh position={[base[0], 0.006, base[2] + 0.02]} castShadow receiveShadow>
        <boxGeometry args={[0.12, 0.012, 0.16]} />
        <meshStandardMaterial color={theme.wood} roughness={0.7} />
      </mesh>
      <mesh position={[base[0], top / 2, base[2]]} castShadow>
        <cylinderGeometry args={[0.006, 0.006, top, 20]} />
        <meshStandardMaterial color={theme.metal} roughness={0.3} metalness={0.6} />
      </mesh>
      <mesh position={[base[0], top, (base[2] + pivot[2]) / 2 - 0.005]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.005, 0.005, armLen + 0.02, 20]} />
        <meshStandardMaterial color={theme.metal} roughness={0.3} metalness={0.6} />
      </mesh>
      <mesh position={[pivot[0], pivot[1] + 0.004, pivot[2]]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.008, 0.008, 0.024, 24]} />
        <meshStandardMaterial color={theme.ink} roughness={0.4} metalness={0.3} />
      </mesh>
    </group>
  );
}

/**
 * Time ring on the bench under the pivot: one revolution per predicted period from the shared time
 * origin. Predicted bottom passes sit at a quarter and three quarters of a turn (dashed ticks); measured
 * passes are dots that spiral outward one step per period, so any drift from the model is visible.
 */
function TimeRing({ centre, t, extras, theme, showPasses, showTheory }: {
  centre: V3;
  t: number;
  extras: SceneExtras;
  theme: RendererProps['theme'];
  showPasses: boolean;
  showTheory: boolean;
}) {
  const dots = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const period = extras.predictedPeriodS ?? null;
  const t0 = extras.modelT0 ?? 0;
  const passes = useMemo(() => (extras.passes ?? []).filter((p) => p <= t), [extras.passes, t]);
  const [cx, , cz] = centre;
  const at = (ang: number, r: number, y = 0.002): V3 => [cx + Math.sin(ang) * r, y, cz - Math.cos(ang) * r];
  const phase = (time: number) => (period ? (((time - t0) / period) % 1) * Math.PI * 2 : 0);

  useLayoutEffect(() => {
    const m = dots.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const list = period ? passes.slice(-MAX_DOTS) : [];
    for (let i = 0; i < MAX_DOTS; i++) {
      const tp = list[i];
      if (tp === undefined || !period) o.scale.setScalar(0);
      else {
        const cycle = Math.max(0, Math.floor((tp - t0) / period));
        o.position.set(...at(phase(tp), RING_R + 0.014 + Math.min(cycle, 14) * 0.0065, 0.006));
        o.scale.setScalar(1);
      }
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passes, period, t0, cx, cz, invalidate]);

  const ring = useMemo(() => circlePoints(RING_R, 120).map(([x, y]) => [cx + x, 0.002, cz + y] as V3), [cx, cz]);
  return (
    <group>
      <EvidenceLine points={ring} evidence="illustrative" color={theme.muted} opacity={0.9} />
      {period ? (
        <>
          <EvidenceLine points={[[cx, 0.002, cz], at(phase(t), RING_R)]} evidence="derived" color={theme.ink} opacity={0.6} />
          {showTheory
            ? [0.25, 0.75].map((f) => (
                <EvidenceLine key={f} points={[at(f * Math.PI * 2, RING_R - 0.02), at(f * Math.PI * 2, RING_R + 0.12)]} evidence="predicted" color={theme.ink} scale={0.5} />
              ))
            : null}
          <Label position={at(Math.PI * 0.15, RING_R + 0.02)} variant="plain">1 turn = predicted period</Label>
        </>
      ) : null}
      <instancedMesh ref={dots} args={[undefined, undefined, MAX_DOTS]} visible={showPasses} castShadow>
        <sphereGeometry args={[0.0055, 14, 10]} />
        <meshStandardMaterial color={theme.accent} roughness={0.35} />
      </instancedMesh>
    </group>
  );
}

function PendulumScene({ state, template, extras, theme, visible, selection, select }: RendererProps) {
  const n = state.nodes;
  const pivot = pos(n.pivot);
  const bob = pos(n.bob);
  const ghost = pos(n['ghost-bob']);
  const str = seg(n.string);
  const gstr = seg(n['ghost-string']);
  const ray = seg(n['range-ray']);
  const bobR = typeof n.bob?.params.radiusM === 'number' ? n.bob.params.radiusM : 0.02;
  const passes = extras.passes ?? [];
  let last: number | undefined;
  for (const p of passes) if (p <= state.t) last = p;
  const flash = last !== undefined && state.t - last < 0.12;
  const ghostRing = useMemo(() => circlePoints(bobR, 40), [bobR]);
  const trace = n.trace?.status === 'ok' && n.trace.data?.type === 'polyline' ? n.trace.data.segments : [];
  const centre: V3 = pivot ? [pivot[0], 0, pivot[2]] : [0, 0, 0.3];

  return (
    <group>
      {visible.apparatus !== false ? (
        <>
          <Stand node={n.stand} pivot={pivot} theme={theme} />
          <SensorRig state={state} theme={theme} selected={selection?.kind === 'apparatus'} onSelect={() => select({ kind: 'apparatus', id: 'distance_sensor' })} />
        </>
      ) : null}

      {visible.range !== false && ray ? (
        <EvidenceLine points={ray} evidence={n['range-ray']!.evidence} color={theme.accent} width={flash ? 3.4 : undefined} />
      ) : null}

      {visible.bob !== false ? (
        <group>
          {str ? <EvidenceLine points={str} evidence={n.string!.evidence} color={theme.ink} /> : null}
          {bob ? (
            <mesh position={bob} castShadow>
              <sphereGeometry args={[bobR, 40, 28]} />
              <meshStandardMaterial color={theme.metal} roughness={0.22} metalness={0.75} />
            </mesh>
          ) : null}
          {trace.map((s, i) => (s.length > 1 ? (
            <EvidenceLine key={i} points={s.map((p) => p.position as V3)} evidence={n.trace!.evidence} color={theme.accent} opacity={0.55} />
          ) : null))}
          <GapMarker template={template} node={n.bob} offset={[0, 0.05, 0]} />
        </group>
      ) : null}

      {visible.theory !== false && ghost && gstr ? (
        <group>
          <EvidenceLine points={[gstr[0], ghost.map((c, i) => c + (gstr[0][i]! - c) * (bobR / Math.max(1e-6, Math.hypot(gstr[0][0] - ghost[0], gstr[0][1] - ghost[1], gstr[0][2] - ghost[2])))) as V3]} evidence={n['ghost-bob']!.evidence} color={theme.ink} opacity={0.75} />
          <group position={ghost} rotation={[0, Math.PI / 2, 0]}>
            <EvidenceLine points={ghostRing} evidence={n['ghost-bob']!.evidence} color={theme.ink} opacity={0.85} scale={0.35} />
          </group>
          <Label position={[ghost[0], ghost[1] + bobR * 2.6, ghost[2] - bobR]} variant="ghost">Theory: small-angle model</Label>
        </group>
      ) : null}

      <TimeRing centre={centre} t={state.t} extras={extras} theme={theme} showPasses={visible.passes !== false} showTheory={visible.theory !== false} />
    </group>
  );
}

const fmtS = (s: number) => `${s.toFixed(3)} s`;

function ResidualOverlay({ state, extras, visible }: OverlayProps) {
  const pred = extras.predictedPeriodS ?? null;
  const meas = extras.measuredPeriodS ?? null;
  const res = pred !== null && meas !== null ? meas - pred : null;
  const count = (extras.passes ?? []).filter((p) => p <= state.t).length;
  const sign = (x: number) => (x >= 0 ? '+' : '−');
  return (
    <div className="tg-scene__panel tg-scene__readout" role="status" aria-live="off">
      <span className="tg-k">Passes</span><b>{count}</b>
      <span className="tg-sep">|</span>
      <span className="tg-k">Measured</span><b>{meas === null ? '—' : fmtS(meas)}</b>
      {pred !== null && visible.theory !== false ? (
        <>
          <span className="tg-sep">|</span>
          <span className="tg-k">Predicted</span><b>{fmtS(pred)}</b>
          <span className="tg-sep">|</span>
          <span className="tg-k">Residual</span>
          <b>{res === null ? '—' : `${sign(res)}${fmtS(Math.abs(res))} (${sign(res)}${Math.abs((res / pred) * 100).toFixed(1)}%)`}</b>
        </>
      ) : null}
    </div>
  );
}

function layers(state: SceneState, extras: SceneExtras): LayerDef[] {
  const n = state.nodes;
  const out: LayerDef[] = [{ id: 'apparatus', label: 'Stand and sensor', evidence: 'illustrative' }];
  if (n['range-ray'] && n['range-ray'].status !== 'unbound') out.push({ id: 'range', label: 'Range to bob', evidence: n['range-ray'].evidence });
  if (n.bob && n.bob.status !== 'unbound') out.push({ id: 'bob', label: 'Bob and string', evidence: n.bob.evidence });
  if (extras.passes) out.push({ id: 'passes', label: 'Pass events', evidence: extras.passesEvidence ?? 'measured' });
  if (n['ghost-bob'] && n['ghost-bob'].status !== 'unbound') out.push({ id: 'theory', label: 'Theory ghost', evidence: n['ghost-bob'].evidence });
  return out;
}

export const pendulum: TemplateRenderer = {
  title: 'Pendulum',
  layers,
  camera: { position: [1.0, 0.8, -0.2], target: [0, 0.26, 0.26], fov: 38 },
  gridCell: 0.1,
  apparatus: {
    id: 'distance_sensor',
    label: 'Distance sensor (VL53L5CX)',
    measures: "Distance from sensor window to bob's near surface",
    unit: 'mm',
    range: '20–4000 mm',
    calibration: 'uncalibrated',
  },
  Scene: PendulumScene,
  Overlay: ResidualOverlay,
};
