// linear-track: a target on a metric rail along the boresight, measured position, trail and a
// derived velocity arrow. Geometry comes resolved from @together/scene.
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { NodeState } from '@together/scene';
import { GapMarker, SensorRig } from '../apparatus/SensorRig';
import { EvidenceLine, Label, fmtMm } from '../primitives';
import type { LayerDef, SceneExtras, SceneState } from '../types';
import type { RendererProps, TemplateRenderer } from './contract';

type V3 = [number, number, number];
const MAX_TRAIL = 160;

const num = (n: NodeState | undefined, k: string, d: number) => (typeof n?.params[k] === 'number' ? (n.params[k] as number) : d);

function Rail({ node, origin, theme }: { node: NodeState | undefined; origin: V3; theme: RendererProps['theme'] }) {
  const len = num(node, 'lengthM', 1.2);
  const w = num(node, 'widthM', 0.05);
  const h = num(node, 'heightM', 0.01);
  const x = origin[0];
  const z0 = origin[2];
  const ticks = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p: number[] = [];
    const n = Math.round(len * 100);
    for (let i = 0; i <= n; i++) {
      const l = i % 10 === 0 ? 0.022 : i % 5 === 0 ? 0.014 : 0.008;
      const z = z0 + i / 100;
      p.push(x + w / 2 + 0.004, h + 0.0005, z, x + w / 2 + 0.004 + l, h + 0.0005, z);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    return g;
  }, [len, w, h, x, z0]);
  useLayoutEffect(() => () => ticks.dispose(), [ticks]);
  const labels: number[] = [];
  for (let i = 0; i <= Math.round(len * 10); i += 2) labels.push(i / 10);
  return (
    <group>
      <mesh position={[x, h / 2, z0 + len / 2]} receiveShadow castShadow>
        <boxGeometry args={[w, h, len + 0.02]} />
        <meshStandardMaterial color={theme.board} roughness={0.6} />
      </mesh>
      {[-w / 4, w / 4].map((dx) => (
        <mesh key={dx} position={[x + dx, h + 0.0025, z0 + len / 2]} castShadow>
          <boxGeometry args={[0.005, 0.005, len + 0.02]} />
          <meshStandardMaterial color={theme.metal} roughness={0.3} metalness={0.6} />
        </mesh>
      ))}
      <mesh position={[x + w / 2 + 0.016, 0.002, z0 + len / 2]} receiveShadow>
        <boxGeometry args={[0.03, 0.004, len + 0.02]} />
        <meshStandardMaterial color={theme.wood} roughness={0.75} />
      </mesh>
      <lineSegments geometry={ticks}>
        <lineBasicMaterial color={theme.ink} transparent opacity={0.6} />
      </lineSegments>
      {labels.map((m) => (
        <Label key={m} position={[x + w / 2 + 0.036, h, z0 + m]} variant="plain">{`${m.toFixed(1)} m`}</Label>
      ))}
    </group>
  );
}

function Trail({ trail, origin, y, theme }: { trail: number[]; origin: V3; y: number; theme: RendererProps['theme'] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const list = trail.slice(-MAX_TRAIL);
    for (let i = 0; i < MAX_TRAIL; i++) {
      const s = list[i];
      if (s === undefined) o.scale.setScalar(0);
      else {
        o.position.set(origin[0], y, origin[2] + s);
        o.scale.setScalar(0.45 + (0.55 * (i + 1)) / list.length);
      }
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
  }, [trail, origin, y, invalidate]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, MAX_TRAIL]}>
      <sphereGeometry args={[0.0032, 10, 8]} />
      <meshBasicMaterial color={theme.accent} transparent opacity={0.7} />
    </instancedMesh>
  );
}

function TrackScene({ state, template, extras, theme, visible, selection, select }: RendererProps) {
  const n = state.nodes;
  const origin = (n.sensor?.transform?.position ?? template.sensorPose.position) as V3;
  const railH = num(n.track, 'heightM', 0.01);
  const tgt = n.target?.status === 'ok' && n.target.transform ? n.target : null;
  const ray = n['range-ray']?.status === 'ok' && n['range-ray'].data?.type === 'segment' ? n['range-ray'].data : null;
  const arrow = n['velocity-arrow']?.status === 'ok' && n['velocity-arrow'].data?.type === 'arrow' ? n['velocity-arrow'] : null;
  const s = tgt ? num(tgt, 'positionM', 0) : null;
  const bw = num(n.target, 'widthM', 0.06), bh = num(n.target, 'heightM', 0.06), bd = num(n.target, 'depthM', 0.04);
  const markerX = origin[0] + bw / 2 + 0.012;
  return (
    <group>
      {visible.apparatus !== false ? (
        <>
          <Rail node={n.track} origin={[origin[0], 0, origin[2]]} theme={theme} />
          <SensorRig state={state} theme={theme} selected={selection?.kind === 'apparatus'} onSelect={() => select({ kind: 'apparatus', id: 'distance_sensor' })} />
        </>
      ) : null}
      {visible.trail !== false && extras.trailM ? <Trail trail={extras.trailM} origin={origin} y={railH + 0.004} theme={theme} /> : null}
      {visible.target !== false ? (
        <group>
          {tgt && s !== null ? (
            <>
              <mesh position={tgt.transform!.position as V3} castShadow>
                <boxGeometry args={[bw, bh, bd]} />
                <meshStandardMaterial color={theme.module} roughness={0.5} />
              </mesh>
              <EvidenceLine points={[[markerX, railH, origin[2] + s], [markerX, origin[1] + bh / 2 + 0.03, origin[2] + s]]} evidence={tgt.evidence} color={theme.accent} />
              <Label position={[markerX + 0.01, railH + 0.01, origin[2] + s]} variant="accent">{fmtMm(s)}</Label>
            </>
          ) : null}
          {ray ? <EvidenceLine points={[ray.from as V3, ray.to as V3]} evidence={n['range-ray']!.evidence} color={theme.accent} opacity={0.5} width={1.2} /> : null}
          <GapMarker template={template} node={n.target} offset={[0, 0.08, 0]} />
        </group>
      ) : null}
      {visible.velocity !== false && arrow && arrow.data?.type === 'arrow' && Math.abs(arrow.data.vector[2]) > 0.002 ? (() => {
        const o = arrow.data.origin as V3;
        const tip: V3 = [o[0] + arrow.data.vector[0], o[1] + arrow.data.vector[1], o[2] + arrow.data.vector[2]];
        const v = num(arrow, 'velocityMps', 0);
        return (
          <group>
            <EvidenceLine points={[o, tip]} evidence={arrow.evidence} color={theme.ink} />
            <mesh position={tip} rotation={[v > 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0]}>
              <coneGeometry args={[0.005, 0.014, 16]} />
              <meshBasicMaterial color={theme.ink} />
            </mesh>
            <Label position={[tip[0], tip[1] + 0.012, tip[2]]}>{`v ${v.toFixed(2)} m/s `}<small>derived</small></Label>
          </group>
        );
      })() : null}
    </group>
  );
}

function layers(state: SceneState, extras: SceneExtras): LayerDef[] {
  const n = state.nodes;
  const out: LayerDef[] = [
    { id: 'apparatus', label: 'Rail and sensor', evidence: 'illustrative' },
    { id: 'target', label: 'Target position', evidence: n.target?.evidence ?? 'measured' },
  ];
  if (extras.trailM) out.push({ id: 'trail', label: 'Trail', evidence: extras.trailEvidence ?? 'measured' });
  out.push({ id: 'velocity', label: 'Velocity', evidence: n['velocity-arrow']?.evidence ?? 'derived' });
  return out;
}

export const linearTrack: TemplateRenderer = {
  title: 'Linear track',
  layers,
  views: [{ id: 'bench', label: 'Bench', position: [0.78, 0.5, -0.22], target: [0, 0.03, 0.5], fov: 38 }],
  summarize: (state) => {
    const t = state.nodes.target;
    const s = t?.status === 'ok' && typeof t.params.positionM === 'number' ? t.params.positionM : null;
    return s === null ? 'Linear track: no target position.' : `Linear track: target at ${Math.round(s * 1000)} mm from the sensor.`;
  },
  gridCell: 0.1,
  apparatus: {
    id: 'distance_sensor',
    label: 'Distance sensor (VL53L5CX)',
    measures: 'Distance from sensor window to target face',
    unit: 'mm',
    range: '20–4000 mm',
    calibration: 'uncalibrated',
  },
  Scene: TrackScene,
};
