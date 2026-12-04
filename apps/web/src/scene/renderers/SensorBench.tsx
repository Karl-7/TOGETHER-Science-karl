// sensor-bench: our board on the bench and a target card at the measured distance.
import type { NodeState } from '@together/scene';
import { GapMarker, SensorRig } from '../apparatus/SensorRig';
import { EvidenceLine, Label, fmtMm } from '../primitives';
import type { LayerDef, SceneState } from '../types';
import type { RendererProps, TemplateRenderer } from './contract';

type V3 = [number, number, number];
const num = (n: NodeState | undefined, k: string, d: number) => (typeof n?.params[k] === 'number' ? (n.params[k] as number) : d);

function BenchScene({ state, template, theme, visible, selection, select }: RendererProps) {
  const n = state.nodes;
  const origin = (n.sensor?.transform?.position ?? template.sensorPose.position) as V3;
  const tgt = n.target?.status === 'ok' && n.target.transform ? n.target : null;
  const ray = n['range-ray']?.status === 'ok' && n['range-ray'].data?.type === 'segment' ? n['range-ray'].data : null;
  const d = tgt ? num(tgt, 'distanceM', 0) : null;
  const w = num(n.target, 'widthM', 0.1), h = num(n.target, 'heightM', 0.1), dep = num(n.target, 'depthM', 0.005);
  return (
    <group>
      {visible.apparatus !== false ? (
        <SensorRig state={state} theme={theme} selected={selection?.kind === 'apparatus'} onSelect={() => select({ kind: 'apparatus', id: 'distance_sensor' })} />
      ) : null}
      {visible.target !== false && tgt ? (
        <group>
          <mesh position={tgt.transform!.position as V3} castShadow receiveShadow>
            <boxGeometry args={[w, h, dep]} />
            <meshStandardMaterial color={theme.board} roughness={0.6} />
          </mesh>
          <mesh position={[tgt.transform!.position[0], 0.006, tgt.transform!.position[2] + 0.01]} castShadow>
            <boxGeometry args={[w * 0.8, 0.012, 0.04]} />
            <meshStandardMaterial color={theme.wood} roughness={0.7} />
          </mesh>
        </group>
      ) : null}
      {visible.distance !== false ? (
        ray && d !== null ? (
          <group>
            <EvidenceLine points={[ray.from as V3, ray.to as V3]} evidence={n['range-ray']!.evidence} color={theme.accent} />
            <EvidenceLine points={[[origin[0] - 0.05, 0.002, origin[2]], [origin[0] - 0.05, 0.002, origin[2] + d]]} evidence="illustrative" color={theme.muted} />
            <Label position={[origin[0], origin[1] + 0.012, origin[2] + d / 2]} variant="accent">{fmtMm(d)}</Label>
          </group>
        ) : (
          <GapMarker template={template} node={n['range-ray']} offset={[0, 0.03, 0.1]} />
        )
      ) : null}
    </group>
  );
}

function layers(state: SceneState): LayerDef[] {
  const ev = state.nodes.target?.evidence ?? 'measured';
  return [
    { id: 'apparatus', label: 'Board and sensor', evidence: 'illustrative' },
    { id: 'target', label: 'Target card', evidence: ev },
    { id: 'distance', label: 'Distance', evidence: state.nodes['range-ray']?.evidence ?? ev },
  ];
}

export const sensorBench: TemplateRenderer = {
  title: 'Sensor bench',
  layers,
  camera: { position: [0.42, 0.26, -0.2], target: [0, 0.04, 0.18], fov: 38 },
  gridCell: 0.05,
  apparatus: {
    id: 'distance_sensor',
    label: 'Distance sensor (VL53L5CX)',
    measures: 'Distance from sensor window to nearest target',
    unit: 'mm',
    range: '20–4000 mm',
    calibration: 'uncalibrated',
  },
  Scene: BenchScene,
};
