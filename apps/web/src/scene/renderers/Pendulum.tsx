// pendulum: the sensor looks across the swing. It reads the bob only while the bob passes through the view
// and the backstop otherwise, so the scene shows exactly that: the measured range, the derived "bob in view"
// state in the detection region, observed pass events, and the model pendulum as a separate dashed ghost.
// The bob's angle is never drawn from the range.
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { PENDULUM_GEOMETRY, type NodeState } from '@together/scene';
import { GapMarker, SensorRig, gapText } from '../apparatus/SensorRig';
import { EvidenceLine, Label, circlePoints, fmtMm } from '../primitives';
import type { LayerDef, SceneExtras, SceneState } from '../types';
import type { OverlayProps, RendererProps, TemplateRenderer } from './contract';

type V3 = [number, number, number];
const G = PENDULUM_GEOMETRY;
const H = G.sensorHeightM;
const REST_Z = G.restDistanceM;
const BACK_Z = G.restDistanceM + G.backstopGapM;
const MAX_DOTS = 160;
const RING_C: V3 = [0.24, 0.001, 0.22];
const RING_R = 0.1;

const pos = (n: NodeState | undefined): V3 | null => (n?.status === 'ok' || n?.status === 'static') && n.transform ? (n.transform.position as V3) : null;
const seg = (n: NodeState | undefined): [V3, V3] | null => (n?.status === 'ok' && n.data?.type === 'segment' ? [n.data.from as V3, n.data.to as V3] : null);
const num = (n: NodeState | undefined, k: string, d: number) => (typeof n?.params[k] === 'number' ? (n.params[k] as number) : d);

function Stand({ node, pivot, theme }: { node: NodeState | undefined; pivot: V3; theme: RendererProps['theme'] }) {
  const top = num(node, 'heightM', pivot[1] + 0.03);
  const x = G.standX;
  const armLen = Math.abs(x - pivot[0]);
  return (
    <group>
      <mesh position={[x, 0.006, REST_Z]} castShadow receiveShadow>
        <boxGeometry args={[0.14, 0.012, 0.11]} />
        <meshStandardMaterial color={theme.glass} roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[x, top / 2, REST_Z]} castShadow>
        <cylinderGeometry args={[0.0055, 0.0055, top, 24]} />
        <meshStandardMaterial color={theme.metal} roughness={0.28} metalness={0.85} />
      </mesh>
      <mesh position={[x + armLen / 2, top, REST_Z]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.0045, 0.0045, armLen + 0.02, 20]} />
        <meshStandardMaterial color={theme.metal} roughness={0.28} metalness={0.85} />
      </mesh>
      <mesh position={[x, top, REST_Z]} castShadow>
        <boxGeometry args={[0.018, 0.022, 0.018]} />
        <meshStandardMaterial color={theme.glass} roughness={0.45} metalness={0.3} />
      </mesh>
      <mesh position={[pivot[0], pivot[1] + 0.006, pivot[2]]} castShadow>
        <boxGeometry args={[0.014, 0.012, 0.014]} />
        <meshStandardMaterial color={theme.glass} roughness={0.45} metalness={0.3} />
      </mesh>
    </group>
  );
}

function Backstop({ theme }: { theme: RendererProps['theme'] }) {
  const h = 0.42;
  return (
    <group>
      <mesh position={[0, h / 2, BACK_Z + 0.007]} castShadow receiveShadow>
        <boxGeometry args={[0.42, h, 0.014]} />
        <meshStandardMaterial color={theme.board} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.008, BACK_Z + 0.04]} castShadow receiveShadow>
        <boxGeometry args={[0.3, 0.016, 0.07]} />
        <meshStandardMaterial color={theme.module} roughness={0.8} />
      </mesh>
    </group>
  );
}

/** Recent ranges as discrete marks along the beam (bob near, backstop far). Newer marks are stronger. */
function RangeMarks({ node, theme, markTime }: { node: NodeState | undefined; theme: RendererProps['theme']; markTime: number | null }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const samples = node?.status === 'ok' && node.data?.type === 'samples' ? node.data.samples : null;
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const strong = new THREE.Color(theme.accent);
    const faint = new THREE.Color(theme.dark ? '#26272b' : '#e6e6e2');
    const c = new THREE.Color();
    const list = (samples ?? []).filter((s) => s.point).slice(-MAX_DOTS);
    let mark = -1;
    if (markTime !== null) {
      let best = Infinity;
      list.forEach((s, i) => { const d = Math.abs(s.t - markTime); if (d < best && d < 0.08) { best = d; mark = i; } });
    }
    for (let i = 0; i < MAX_DOTS; i++) {
      const s = list[i];
      if (!s?.point) o.scale.setScalar(0);
      else {
        o.position.set(s.point[0], s.point[1] - 0.026, s.point[2]);
        o.scale.setScalar(i === mark ? 2.2 : 1);
      }
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.copy(faint).lerp(strong, list.length ? 0.25 + (0.75 * (i + 1)) / list.length : 1));
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
  }, [samples, theme, markTime, invalidate]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, MAX_DOTS]} frustumCulled={false}>
      <boxGeometry args={[0.0035, 0.009, 0.0035]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}

/**
 * Pass clock on the bench: one turn per model period from the shared time origin. Each observed pass is a
 * dot at its measured time; its angle is that time folded by the model period (derived), so passes that
 * keep landing on the predicted ticks agree with the model and a drift shows as a spiral.
 */
function PassClock({ t, extras, theme, emphasis, compact }: { t: number; extras: SceneExtras; theme: RendererProps['theme']; emphasis: boolean; compact: boolean }) {
  const dots = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const period = extras.predictedPeriodS ?? null;
  const t0 = extras.modelT0 ?? 0;
  const passes = useMemo(() => (extras.passes ?? []).filter((p) => p <= t), [extras.passes, t]);
  const [cx, , cz] = RING_C;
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
        o.position.set(...at(phase(tp), RING_R + 0.012 + Math.min(cycle, 12) * 0.006, 0.005));
        o.scale.setScalar(1);
      }
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passes, period, t0, invalidate]);
  const ring = useMemo(() => circlePoints(RING_R, 96).map(([x, y]) => [cx + x, 0.002, cz + y] as V3), [cx, cz]);
  if (!period) return null;
  return (
    <group>
      <EvidenceLine points={ring} evidence="illustrative" color={theme.muted} opacity={emphasis ? 1 : 0.85} width={emphasis ? 2 : undefined} />
      <EvidenceLine points={[[cx, 0.002, cz], at(phase(t), RING_R)]} evidence="derived" color={theme.ink} opacity={0.7} />
      {[0.25, 0.75].map((f) => (
        <EvidenceLine key={f} points={[at(f * Math.PI * 2, RING_R - 0.015), at(f * Math.PI * 2, RING_R + 0.09)]} evidence="predicted" color={theme.ink} scale={0.5} />
      ))}
      <instancedMesh ref={dots} args={[undefined, undefined, MAX_DOTS]} castShadow frustumCulled={false}>
        <sphereGeometry args={[0.0045, 12, 8]} />
        <meshStandardMaterial color={theme.accent} roughness={0.4} />
      </instancedMesh>
      {!compact ? <Label position={at(Math.PI, RING_R + 0.02)} variant="plain">Pass clock · one turn per model period</Label> : null}
    </group>
  );
}

function PendulumScene({ state, template, extras, theme, visible, selection, select, highlight, markTime, compact }: RendererProps) {
  const n = state.nodes;
  const hl = highlight?.toLowerCase() ?? '';
  const pivot = pos(n.pivot) ?? [0, H + G.defaultLengthM, REST_Z];
  const L = num(n.pivot, 'lengthM', G.defaultLengthM);
  const lBound = n.pivot?.params.lengthSource === 'bound';
  const rest = seg(n.string);
  const ghost = pos(n['ghost-bob']);
  const gstr = seg(n['ghost-string']);
  const ray = seg(n['range-ray']);
  const bobNode = n.bob;
  const inView = bobNode?.status === 'ok' && bobNode.params.inView === true;
  const r = G.bobRadiusM;
  const det = n.detection;
  const hw = num(det, 'halfWidthM', 0.033);
  const hh = num(det, 'halfHeightM', 0.033);
  const passes = extras.passes ?? [];
  let last: number | undefined;
  for (const p of passes) if (p <= state.t) last = p;
  const flash = last !== undefined && state.t - last < 0.15;
  const ring = useMemo(() => circlePoints(r, 40), [r]);
  const detRect: V3[] = [[hw, H - hh, REST_Z], [-hw, H - hh, REST_Z], [-hw, H + hh, REST_Z], [hw, H + hh, REST_Z], [hw, H - hh, REST_Z]];
  const dimX = -0.05;
  const lEmph = hl === 'l' || hl.includes('length');
  const tEmph = hl === 't' || hl.includes('period');
  const rangeMm = ray ? (ray[1][2] - ray[0][2]) * 1000 : null;
  const sensor = (n.sensor?.transform?.position ?? template.sensorPose.position) as V3;

  return (
    <group>
      {visible.apparatus !== false ? (
        <>
          <Stand node={n.stand} pivot={pivot} theme={theme} />
          <Backstop theme={theme} />
          <SensorRig state={state} theme={theme} selected={selection?.kind === 'apparatus' || hl === 'sensor'} onSelect={() => select({ kind: 'apparatus', id: 'distance_sensor' })} />
          {rest ? (
            <group>
              <EvidenceLine points={rest} evidence="illustrative" color={theme.muted} />
              <group position={rest[1]}>
                <EvidenceLine points={ring} evidence="illustrative" color={theme.muted} scale={0.4} />
              </group>
            </group>
          ) : null}
          {/* Length L: measured with a ruler (or the drawn default, labelled). */}
          <group>
            <EvidenceLine points={[[dimX, pivot[1], REST_Z], [dimX, H, REST_Z]]} evidence={lBound ? 'measured' : 'illustrative'} color={theme.ink} width={lEmph ? 3 : 1.4} />
            <EvidenceLine points={[[dimX - 0.01, pivot[1], REST_Z], [dimX + 0.01, pivot[1], REST_Z]]} evidence="derived" color={theme.ink} />
            <EvidenceLine points={[[dimX - 0.01, H, REST_Z], [dimX + 0.01, H, REST_Z]]} evidence="derived" color={theme.ink} />
            <Label position={[dimX, (pivot[1] + H) / 2, REST_Z]} variant={lBound ? 'left' : 'dotted left'}>
              {lBound ? <>L <b>{`${L.toFixed(3)} m`}</b></> : <>L not entered<small>{` · drawn ${L.toFixed(2)} m`}</small></>}
            </Label>
          </group>
        </>
      ) : null}

      {visible.detection !== false ? (
        <group userData={{ noFit: true }}>
          <EvidenceLine points={detRect} evidence={inView ? 'derived' : 'illustrative'} color={inView || flash ? theme.accent : theme.muted} width={flash ? 2.6 : undefined} />
          {inView ? (
            <mesh position={[0, H, REST_Z]}>
              <planeGeometry args={[hw * 2, hh * 2]} />
              <meshBasicMaterial color={theme.accent} transparent opacity={theme.dark ? 0.22 : 0.14} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
          ) : null}
          {!compact || inView ? (
            <Label position={[hw, H + hh, REST_Z]} variant={inView ? 'accent' : 'ghost'}>
              {inView ? <><b>Bob in view</b><small>{` · range below ${G.detectionLevelMm} mm`}</small></> : 'Detection region'}
            </Label>
          ) : null}
        </group>
      ) : null}

      {visible.range !== false ? (
        ray ? (
          <group>
            <EvidenceLine points={ray} evidence={n['range-ray']!.evidence} color={theme.accent} width={hl === 'range' ? 3.6 : undefined} />
            <mesh position={[ray[1][0], ray[1][1], ray[1][2] - 0.001]}>
              <circleGeometry args={[0.005, 24]} />
              <meshBasicMaterial color={theme.accent} side={THREE.DoubleSide} />
            </mesh>
            {rangeMm !== null ? (
              <Label position={[sensor[0], sensor[1] + 0.02, ray[1][2] > 0.2 ? (sensor[2] + ray[1][2]) / 2 : ray[1][2] + 0.03]} variant="accent">
                <b>{fmtMm(rangeMm / 1000)}</b>{compact ? null : <small>{rangeMm < G.detectionLevelMm ? ' · bob' : ' · backstop'}</small>}
              </Label>
            ) : null}
          </group>
        ) : (
          <GapMarker template={template} node={n['range-ray']} offset={[0, 0.05, 0.1]} />
        )
      ) : null}

      {visible.trace !== false ? <RangeMarks node={n.trace} theme={theme} markTime={markTime} /> : null}

      {visible.theory !== false && ghost && gstr ? (
        <group userData={{ noFit: true }}>
          <EvidenceLine points={[gstr[0], ghost]} evidence={n['ghost-bob']!.evidence} color={theme.ink} opacity={0.8} width={tEmph ? 2.6 : undefined} />
          <group position={ghost}>
            <EvidenceLine points={ring} evidence={n['ghost-bob']!.evidence} color={theme.ink} opacity={0.9} scale={0.35} />
          </group>
          {!compact ? (
            <Label position={[ghost[0] + r, ghost[1] - r * 2, ghost[2]]} variant="ghost">
              Model<small>{n['ghost-bob']!.params.phase === 'not-measured' ? ' · phase not measured' : ' · small-angle'}</small>
            </Label>
          ) : null}
        </group>
      ) : null}

      {visible.passes !== false ? <PassClock t={state.t} extras={extras} theme={theme} emphasis={tEmph} compact={compact} /> : null}
    </group>
  );
}

const fmtS = (s: number) => `${s.toFixed(3)} s`;

function Readout({ state, extras, visible }: OverlayProps) {
  const pred = extras.predictedPeriodS ?? null;
  const meas = extras.measuredPeriodS ?? null;
  const count = (extras.passes ?? []).filter((p) => p <= state.t).length;
  if (!extras.passes && pred === null && meas === null) return null;
  const res = pred !== null && meas !== null ? meas - pred : null;
  const sign = (x: number) => (x >= 0 ? '+' : '−');
  return (
    <>
      {extras.passes ? <span className="tg-scene__chip tg-scene__chip--muted">{`Passes ${count}`}</span> : null}
      <span className="tg-scene__chip tg-scene__chip--muted">{`Measured ${meas === null ? '—' : fmtS(meas)}`}</span>
      {pred !== null && visible.theory !== false ? (
        <span className="tg-scene__chip tg-scene__chip--muted">
          {`Model ${fmtS(pred)}${res === null ? '' : ` · ${sign(res)}${Math.abs((res / pred) * 100).toFixed(1)}%`}`}
        </span>
      ) : null}
    </>
  );
}

function layers(state: SceneState, extras: SceneExtras): LayerDef[] {
  const n = state.nodes;
  const out: LayerDef[] = [
    { id: 'apparatus', label: 'Stand, sensor and backstop', evidence: 'illustrative', note: 'Pendulum drawn at rest; its angle is not measured' },
    { id: 'detection', label: 'Detection region', evidence: n.bob?.status === 'ok' ? 'derived' : 'illustrative', note: `In view when the range is below ${G.detectionLevelMm} mm` },
  ];
  if (n['range-ray'] && n['range-ray'].status !== 'unbound') out.push({ id: 'range', label: 'Range', evidence: n['range-ray'].evidence });
  if (n.trace && n.trace.status !== 'unbound') out.push({ id: 'trace', label: 'Recent ranges', evidence: n.trace.evidence });
  if (extras.passes) out.push({ id: 'passes', label: 'Pass events', evidence: extras.passesEvidence ?? 'measured', note: 'Placed on a clock of one model period' });
  if (n['ghost-bob'] && n['ghost-bob'].status !== 'unbound') out.push({ id: 'theory', label: 'Model pendulum', evidence: n['ghost-bob'].evidence });
  return out;
}

function summarize(state: SceneState, extras: SceneExtras): string {
  const n = state.nodes;
  const L = num(n.pivot, 'lengthM', G.defaultLengthM);
  const parts = [`Pendulum, length ${n.pivot?.params.lengthSource === 'bound' ? `${L.toFixed(3)} m` : 'not entered'}, swinging across the sensor's view.`];
  const ray = seg(n['range-ray']);
  if (ray) {
    const mm = (ray[1][2] - ray[0][2]) * 1000;
    parts.push(`Range ${Math.round(mm)} mm: ${mm < G.detectionLevelMm ? 'the bob is in view' : 'the sensor sees the backstop'}.`);
  } else parts.push(`${gapText(n['range-ray']) ?? 'No range'}.`);
  const count = (extras.passes ?? []).filter((p) => p <= state.t).length;
  if (extras.passes) parts.push(`${count} passes observed.`);
  if (extras.measuredPeriodS) parts.push(`Measured period ${fmtS(extras.measuredPeriodS)}.`);
  if (extras.predictedPeriodS) parts.push(`Model period ${fmtS(extras.predictedPeriodS)}.`);
  return parts.join(' ');
}

export const pendulum: TemplateRenderer = {
  title: 'Pendulum',
  layers,
  views: [
    { id: 'bench', label: 'Bench', position: [0.78, 0.62, -0.5], target: [-0.02, 0.33, 0.16], fov: 40 },
    { id: 'swing', label: 'Swing', position: [0.06, 0.45, -0.95], target: [-0.04, 0.38, 0.1], fov: 38 },
    { id: 'sensor', label: 'Sensor', position: [0, H, 0.012], target: [0, H, 1], fov: 56, fit: 'fov' },
  ],
  gridCell: 0.1,
  apparatus: {
    id: 'distance_sensor',
    label: 'Distance sensor (VL53L5CX)',
    measures: 'Distance to the nearest surface in view: the bob as it passes, otherwise the backstop',
    unit: 'mm',
    range: '20–4000 mm',
    calibration: 'uncalibrated',
  },
  summarize,
  Scene: PendulumScene,
  Readout,
};
