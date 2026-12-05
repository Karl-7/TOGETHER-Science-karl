// sensor-bench, the repeatability bench: the board, a target card on a ruler, the independent ruler distance
// and the sensor's readings on one axis. Millimetre spread is invisible at bench scale, so a detail strip
// anchored at the card shows each reading's offset from the ruler, with earlier conditions kept below it.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { declutter, labelWidth, type ScreenBox } from '../declutter';
import { BENCH_GEOMETRY, sampleStats, type NodeState, type SampleStats } from '@together/scene';
import { GapMarker, SensorRig, gapText } from '../apparatus/SensorRig';
import { EvidenceLine, Label } from '../primitives';
import type { BenchComparison, LayerDef, SceneExtras, SceneState } from '../types';
import type { OverlayProps, RendererProps, TemplateRenderer } from './contract';

type V3 = [number, number, number];
const num = (n: NodeState | undefined, k: string, d: number) => (typeof n?.params[k] === 'number' ? (n.params[k] as number) : d);
const sgn = (x: number) => (x >= 0 ? '+' : '−');
const fmtOff = (mm: number) => `${sgn(mm)}${Math.abs(mm).toFixed(1)} mm`;

export interface BenchView {
  refMm: number | null;
  latestMm: number | null;
  readings: Array<{ t: number; v: number | null }>;
  stats: SampleStats | null;
  residualMm: number | null;
  cardM: number | null;
  placedBy: 'reference' | 'reading' | null;
}

export function readBench(state: SceneState): BenchView {
  const n = state.nodes;
  const refMm = n.reference?.status === 'ok' ? num(n.reference, 'distanceMm', NaN) : NaN;
  const latestMm = n['range-ray']?.status === 'ok' ? num(n['range-ray'], 'distanceMm', NaN) : NaN;
  const data = n.readings?.status === 'ok' && n.readings.data?.type === 'samples' ? n.readings.data.samples : [];
  const st = n.spread?.status === 'ok' && n.spread.data?.type === 'stats' ? n.spread.data.stats : null;
  const res = n.residual?.status === 'ok' ? num(n.residual, 'residualMm', NaN) : NaN;
  const card = n.target?.status === 'ok' ? num(n.target, 'distanceM', NaN) : NaN;
  return {
    refMm: Number.isFinite(refMm) ? refMm : null,
    latestMm: Number.isFinite(latestMm) ? latestMm : null,
    readings: data.map((p) => ({ t: p.t, v: p.v })),
    stats: st,
    residualMm: Number.isFinite(res) ? res : null,
    cardM: Number.isFinite(card) ? card : null,
    placedBy: n.target?.status === 'ok' ? (n.target.params.placedBy === 'reference' ? 'reference' : 'reading') : null,
  };
}

const rulerText = (mm: number, first: boolean) => (first ? `${mm} mm` : String(mm));
const refText = (mm: number, compact: boolean) => (compact ? `${Math.round(mm)}` : `Ruler ${Math.round(mm)} mm`);

/**
 * Ruler with millimetre ticks. Tick numbers are thinned on screen as the ruler recedes or the camera zooms
 * out, nearest first, and never sit under the ruler-distance tag. The unit rides on the nearest number.
 */
function Ruler({ theme, compact, refMm }: { theme: RendererProps['theme']; compact: boolean; refMm: number | null }) {
  const { rulerLengthM: len, rulerX: x, rulerWidthM: w } = BENCH_GEOMETRY;
  const ticks = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p: number[] = [];
    const n = Math.round(len * 100);
    for (let i = 0; i <= n; i++) {
      const l = i % 10 === 0 ? w * 0.55 : i % 5 === 0 ? w * 0.35 : w * 0.2;
      p.push(x - w / 2, 0.0032, i / 100, x - w / 2 + l, 0.0032, i / 100);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    return g;
  }, [len, x, w]);
  useLayoutEffect(() => () => ticks.dispose(), [ticks]);
  const step = compact ? 200 : 100;
  const labels = useMemo(() => {
    const out: number[] = [];
    for (let mm = step; mm <= len * 1000; mm += step) out.push(mm);
    return out;
  }, [step, len]);
  const [show, setShow] = useState<boolean[]>(() => labels.map(() => true));
  const shown = useRef(show);
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    const at = (px: number, pz: number) => {
      v.set(px, 0.004, pz).project(camera);
      return v.z > 1 ? null : { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height };
    };
    // Plain labels hang centred 4 px below their point; 16 px tall at the 12 px label size.
    const boxes = labels.map((mm, i): ScreenBox | null => {
      const c = at(x + w * 0.1, mm / 1000);
      return c && { x: c.x, y: c.y + 12, w: labelWidth(rulerText(mm, i === 0)), h: 16 };
    });
    const reserved: ScreenBox[] = [];
    if (refMm !== null) {
      const c = at(x + 0.024, refMm / 1000);
      const tw = labelWidth(refText(refMm, compact), compact ? 0 : 16);
      if (c) reserved.push(compact ? { x: c.x, y: c.y + 12, w: tw, h: 16 } : { x: c.x + 8 + tw / 2, y: c.y, w: tw, h: 22 });
    }
    const next = declutter(boxes, reserved, 3);
    if (next.some((on, i) => on !== shown.current[i])) {
      shown.current = next;
      setShow(next);
    }
  });
  return (
    <group>
      <mesh position={[x, 0.0015, len / 2]} receiveShadow castShadow>
        <boxGeometry args={[w, 0.003, len + 0.01]} />
        <meshStandardMaterial color={theme.wood} roughness={0.7} />
      </mesh>
      <lineSegments geometry={ticks}>
        <lineBasicMaterial color={theme.ink} transparent opacity={0.75} />
      </lineSegments>
      {labels.map((mm, i) => (show[i] ?? true) ? (
        <Label key={mm} position={[x + w * 0.1, 0.004, mm / 1000]} variant="plain">{rulerText(mm, i === 0)}</Label>
      ) : null)}
    </group>
  );
}

function Card({ z, theme, ghost, label }: { z: number; theme: RendererProps['theme']; ghost?: boolean; label?: string }) {
  const { widthM: w, heightM: h, depthM: d } = BENCH_GEOMETRY.card;
  const y = 0.05;
  if (ghost) {
    const pts: V3[] = [[w / 2, y - h / 2, z], [-w / 2, y - h / 2, z], [-w / 2, y + h / 2, z], [w / 2, y + h / 2, z], [w / 2, y - h / 2, z]];
    return (
      <group userData={{ noFit: true }}>
        <EvidenceLine points={pts} evidence="illustrative" color={theme.muted} />
        {label ? <Label position={[-w / 2, y + h / 2, z]} variant="dotted left">{label}</Label> : null}
      </group>
    );
  }
  return (
    <group>
      <mesh position={[0, y, z + d / 2]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={theme.card} roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.006, z + d + 0.018]} castShadow receiveShadow>
        <boxGeometry args={[w * 0.7, 0.012, 0.04]} />
        <meshStandardMaterial color={theme.metal} roughness={0.4} metalness={0.5} />
      </mesh>
    </group>
  );
}

/** Offsets from the ruler at a readable scale: current condition on top, earlier conditions below. */
function DetailStrip({ bench, comparison, markTime }: { bench: BenchView; comparison: BenchComparison[]; markTime: number | null }) {
  const W = 216;
  const rowH = 30;
  const centre = bench.refMm ?? bench.stats?.median ?? null;
  if (centre === null) return null;
  const rows = [
    { id: 'now', label: bench.refMm !== null ? `Now · ${Math.round(bench.refMm)} mm` : 'Now', ref: bench.refMm, values: bench.readings, current: true },
    ...comparison.map((c) => ({ id: c.id, label: c.referenceMm !== null ? `${c.label} · ${Math.round(c.referenceMm)} mm` : c.label, ref: c.referenceMm, values: c.readingsMm.map((v, i) => ({ t: i, v })), current: false })),
  ];
  const devs: number[] = [];
  for (const r of rows) {
    const c = r.ref ?? sampleStats(r.values.map((p) => p.v), 0).median;
    if (c === null) continue;
    for (const p of r.values) if (p.v !== null) devs.push(Math.abs(p.v - c));
  }
  const maxDev = Math.max(4, ...devs);
  const R = maxDev <= 5 ? 5 : maxDev <= 10 ? 10 : maxDev <= 20 ? 20 : maxDev <= 50 ? 50 : Math.ceil(maxDev / 50) * 50;
  const X = (d: number) => W / 2 + (Math.max(-R, Math.min(R, d)) / R) * (W / 2 - 6);
  const H = rows.length * rowH + 14;
  return (
    <div className="tg-strip" aria-hidden="true">
      <div className="tg-strip__head">
        <span>Reading minus ruler</span>
        <b>{bench.residualMm !== null ? fmtOff(bench.residualMm) : bench.stats ? `MAD ${bench.stats.mad?.toFixed(1)} mm` : ''}</b>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="presentation">
        <line x1={X(0)} x2={X(0)} y1={0} y2={H - 12} stroke="var(--scene-ink)" strokeWidth={1.5} />
        <line x1={4} x2={W - 4} y1={H - 12} y2={H - 12} stroke="var(--scene-panel-line)" />
        {rows.map((r, ri) => {
          const c = r.ref ?? sampleStats(r.values.map((p) => p.v), 0).median;
          if (c === null) return null;
          const st = sampleStats(r.values.map((p) => p.v), 0);
          const y0 = ri * rowH + 4;
          const vals = r.values.filter((p) => p.v !== null);
          const mid = y0 + rowH / 2 - 2;
          const op = r.current ? 1 : 0.55;
          return (
            <g key={r.id} opacity={op}>
              {st.median !== null && st.mad !== null ? (
                <rect x={X(st.median - c - st.mad)} width={Math.max(1, X(st.median - c + st.mad) - X(st.median - c - st.mad))} y={y0 + 2} height={rowH - 10}
                  fill="var(--scene-ink)" fillOpacity={0.06} stroke="var(--scene-ink)" strokeOpacity={0.35} strokeWidth={0.75} />
              ) : null}
              {vals.map((p, i) => {
                const jitter = ((i * 7919) % 11) / 10 - 0.5;
                const marked = r.current && markTime !== null && Math.abs(p.t - markTime) < 0.051;
                return <circle key={i} cx={X(p.v! - c)} cy={mid + jitter * (rowH - 14)} r={marked ? 3.4 : 2} fill="var(--scene-accent)" stroke={marked ? 'var(--scene-ink)' : 'none'} />;
              })}
              {st.median !== null ? <line x1={X(st.median - c)} x2={X(st.median - c)} y1={y0} y2={y0 + rowH - 6} stroke="var(--scene-ink)" strokeWidth={1} /> : null}
              <text x={4} y={y0 + 8} fontSize={10} fill="var(--scene-muted)">{r.label}</text>
              {st.invalid > 0 ? <text x={W - 4} y={y0 + 8} fontSize={10} textAnchor="end" fill="var(--scene-muted)">{`${st.invalid} invalid`}</text> : null}
            </g>
          );
        })}
      </svg>
      <div className="tg-strip__foot"><span>{`−${R} mm`}</span><span>ruler</span><span>{`+${R} mm`}</span></div>
    </div>
  );
}

function BenchScene({ state, template, extras, theme, visible, selection, select, highlight, markTime, compact }: RendererProps) {
  const n = state.nodes;
  const b = useMemo(() => readBench(state), [state]);
  const origin = (n.sensor?.transform?.position ?? template.sensorPose.position) as V3;
  const hl = highlight?.toLowerCase() ?? '';
  const comparison = extras.comparison ?? [];
  const x = BENCH_GEOMETRY.rulerX;
  return (
    <group>
      {visible.apparatus !== false ? (
        <>
          <SensorRig state={state} theme={theme} selected={selection?.kind === 'apparatus' || hl === 'sensor'} onSelect={() => select({ kind: 'apparatus', id: 'distance_sensor' })} />
          <Ruler theme={theme} compact={compact} refMm={visible.reference !== false ? b.refMm : null} />
        </>
      ) : null}
      {visible.previous !== false ? comparison.map((c) => (c.referenceMm !== null ? <Card key={c.id} z={c.referenceMm / 1000} theme={theme} ghost label={compact ? undefined : `${c.label} ${Math.round(c.referenceMm)} mm`} /> : null)) : null}
      {b.cardM !== null && visible.target !== false ? <Card z={b.cardM} theme={theme} /> : null}
      {visible.reference !== false && b.refMm !== null ? (
        <group>
          <EvidenceLine points={[[x - 0.022, 0.004, b.refMm / 1000], [x + 0.022, 0.004, b.refMm / 1000]]} evidence="measured" color={theme.ink} width={hl.includes('ref') || hl.includes('true') ? 3.6 : 2.6} />
          <Label position={[x + 0.024, 0.004, b.refMm / 1000]} variant={compact ? 'plain' : undefined}>
            {compact ? refText(b.refMm, true) : <>Ruler <b>{`${Math.round(b.refMm)} mm`}</b></>}
          </Label>
        </group>
      ) : null}
      {visible.distance !== false ? (
        b.latestMm !== null ? (
          <group>
            <EvidenceLine points={[origin, [origin[0], origin[1], origin[2] + b.latestMm / 1000]]} evidence={n['range-ray']!.evidence} color={theme.accent} width={hl === 'range' || hl === 'reading' ? 3.6 : undefined} />
            <mesh position={[origin[0], origin[1], origin[2] + b.latestMm / 1000 - 0.0005]}>
              <circleGeometry args={[0.0045, 24]} />
              <meshBasicMaterial color={theme.accent} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ) : (
          <GapMarker template={template} node={n['range-ray']} offset={[0, 0.06, 0.1]} />
        )
      ) : null}
      {visible.spread !== false && b.cardM !== null && (b.stats || b.refMm !== null) ? (
        <Html position={[0, 0.05 + BENCH_GEOMETRY.card.heightM / 2, b.cardM]} zIndexRange={[1, 0]} style={{ pointerEvents: 'none' }}>
          <DetailStrip bench={b} comparison={visible.previous !== false ? comparison : []} markTime={markTime} />
        </Html>
      ) : null}
    </group>
  );
}

function Readout({ state }: OverlayProps) {
  const b = readBench(state);
  if (b.latestMm === null) return null;
  return <span className="tg-scene__chip tg-scene__chip--muted">{`Reading ${Math.round(b.latestMm)} mm`}</span>;
}

function layers(state: SceneState, extras: SceneExtras): LayerDef[] {
  const n = state.nodes;
  const out: LayerDef[] = [
    { id: 'apparatus', label: 'Board, sensor and ruler', evidence: 'illustrative' },
    { id: 'target', label: 'Target card', evidence: n.target?.evidence ?? 'measured', note: n.target?.params.placedBy === 'reading' ? 'Placed at the latest reading (no ruler distance yet)' : undefined },
  ];
  if (n.reference && n.reference.status !== 'unbound') out.push({ id: 'reference', label: 'Ruler distance', evidence: 'measured', note: 'Independent reference' });
  out.push({ id: 'distance', label: 'Latest reading', evidence: n['range-ray']?.evidence ?? 'measured' });
  if (n.spread && n.spread.status !== 'unbound') out.push({ id: 'spread', label: 'Spread and offset', evidence: 'derived', note: 'Median and MAD of recent readings' });
  if (extras.comparison?.length) out.push({ id: 'previous', label: 'Earlier conditions', evidence: 'measured', note: 'Kept for comparison' });
  return out;
}

function summarize(state: SceneState, extras: SceneExtras): string {
  const b = readBench(state);
  const parts: string[] = ['Repeatability bench.'];
  parts.push(b.refMm !== null ? `Ruler distance ${Math.round(b.refMm)} mm.` : 'No ruler distance entered.');
  parts.push(b.latestMm !== null ? `Latest reading ${Math.round(b.latestMm)} mm.` : `${gapText(state.nodes['range-ray']) ?? 'No reading'}.`);
  if (b.stats && b.stats.median !== null) {
    parts.push(`Median of ${b.stats.n} readings ${b.stats.median.toFixed(1)} mm, spread (MAD) ${b.stats.mad?.toFixed(1)} mm${b.stats.invalid ? `, ${b.stats.invalid} invalid` : ''}.`);
  }
  if (b.residualMm !== null) parts.push(`Offset from the ruler ${fmtOff(b.residualMm)}.`);
  for (const c of extras.comparison ?? []) {
    const st = sampleStats(c.readingsMm, 0);
    if (st.median !== null) parts.push(`${c.label}${c.referenceMm !== null ? ` at ${Math.round(c.referenceMm)} mm` : ''}: median ${st.median.toFixed(1)} mm, MAD ${st.mad?.toFixed(1)} mm.`);
  }
  return parts.join(' ');
}

export const sensorBench: TemplateRenderer = {
  title: 'Repeatability bench',
  layers,
  views: [
    { id: 'bench', label: 'Bench', position: [0.5, 0.34, -0.34], target: [0.02, 0.04, 0.34], fov: 38 },
    { id: 'ruler', label: 'Ruler', position: [0.32, 0.62, 0.36], target: [0.02, 0.02, 0.38], fov: 40 },
  ],
  gridCell: 0.05,
  apparatus: {
    id: 'distance_sensor',
    label: 'Distance sensor (VL53L5CX)',
    measures: 'Distance from the sensor window to the nearest target',
    unit: 'mm',
    range: '20–4000 mm',
    calibration: 'uncalibrated',
  },
  summarize,
  Scene: BenchScene,
  Readout,
};

