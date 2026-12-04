import type { GapReason, NodeState, SceneTemplate } from '@together/scene';
import { AtechBoard, WINDOW_HEIGHT_ABOVE_BOARD } from './AtechBoard';
import { Label } from '../primitives';
import type { SceneTheme } from '../theme';
import type { SceneState } from '../types';

/** Our board model placed at the template's sensor node, window facing +z (the boresight). */
export function SensorRig({ state, theme, selected, onSelect }: {
  state: SceneState;
  theme: SceneTheme;
  selected: boolean;
  onSelect: () => void;
}) {
  const p = state.nodes.sensor?.transform?.position ?? [0, 0.05, 0];
  return (
    <group position={p}>
      <AtechBoard theme={theme} yaw={-Math.PI / 2} standHeight={Math.max(0, p[1] - WINDOW_HEIGHT_ABOVE_BOARD)} selected={selected} onSelectSensor={onSelect} />
    </group>
  );
}

const GAP_TEXT: Record<GapReason, string> = {
  'no-source': 'No data source',
  missing: 'No reading yet',
  stale: 'Reading is stale',
  invalid: 'Invalid reading',
  'wrong-shape': 'Data has the wrong shape',
  'unit-error': 'Unit cannot be converted',
  'function-source-not-allowed': 'Model values cannot drive this',
  'out-of-geometry': 'Reading outside the apparatus geometry',
  'depends-on-gap': 'Waiting on a missing input',
};

export function gapText(node: NodeState | undefined): string | null {
  if (!node || (node.status !== 'gap' && node.status !== 'invalid')) return null;
  return node.reason ? GAP_TEXT[node.reason] : 'No reading';
}

/** Shown where a dynamic node would be when its data is missing: an explicit gap, never a held pose. */
export function GapMarker({ template, node, offset = [0, 0, 0] }: { template: SceneTemplate; node: NodeState | undefined; offset?: [number, number, number] }) {
  const text = gapText(node);
  if (!node || !text) return null;
  const rest = template.nodes.find((n) => n.id === node.id)?.rest.position ?? [0, 0.1, 0.3];
  return (
    <Label position={[rest[0] + offset[0], rest[1] + offset[1], rest[2] + offset[2]]} variant="ghost">
      {`${node.id === 'zone-points' ? 'Zones' : template.nodes.find((n) => n.id === node.id)?.label ?? node.id}: ${text.toLowerCase()}`}
    </Label>
  );
}
