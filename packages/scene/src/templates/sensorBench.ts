import { add, transform } from '../math';
import { VL53L5CX_FOV } from '../fov';
import { blockingReason, gapNode, placedNode, unboundNode } from '../resolve';
import type { NodeState, SceneTemplate } from '../types';
import { APPARATUS_FRAME, benchNodes, FOV_ANCHOR, node, SENSOR_FRAME, SENSOR_POSE } from './common';

const CARD = { widthM: 0.1, heightM: 0.1, depthM: 0.005 };

export const SENSOR_BENCH: SceneTemplate = {
  id: 'sensor-bench',
  title: 'Sensor bench',
  description: 'The board on the bench and a target card at the measured distance.',
  frames: [APPARATUS_FRAME, SENSOR_FRAME],
  sensorPose: SENSOR_POSE,
  fov: VL53L5CX_FOV,
  nodes: [
    ...benchNodes(),
    node('target', 'target', 'Target card', transform(add(SENSOR_POSE.position, [0, 0, 0.3])), {
      evidence: 'measured', dynamic: true, drivenBy: ['target.distance'], params: CARD,
      description: 'Card facing the sensor; its front face is at the measured distance.',
    }),
    node('range-ray', 'range-ray', 'Measured range', transform(SENSOR_POSE.position), {
      evidence: 'measured', dynamic: true, drivenBy: ['target.distance'], description: 'Sensor window to target face.',
    }),
  ],
  targets: [
    {
      id: 'target.distance', aliases: ['minDistance', 'distance', 'target.position.z'], label: 'Distance', quantity: 'length', unit: 'mm',
      shape: 'scalar', frame: 'sensor', allowedEvidence: ['measured', 'derived'], nodes: ['target', 'range-ray'],
      description: 'Distance from the sensor window to the target along the boresight.',
    },
  ],
  anchors: [FOV_ANCHOR, { id: 'target-label', node: 'target', offset: [0, 0.08, 0], label: 'Target' }],
  camera: { position: [0.6, 0.4, -0.3], target: [0, 0.05, 0.3], up: [0, 1, 0], fovDeg: 45 },
  resolve: ({ template, targets }) => {
    const out: Record<string, NodeState> = {};
    const def = (id: string) => template.nodes.find((n) => n.id === id)!;
    const d = targets['target.distance'];
    const r = blockingReason(d);
    if (r === 'unbound') {
      out.target = unboundNode(def('target'));
      out['range-ray'] = unboundNode(def('range-ray'));
    } else if (r || !d) {
      out.target = gapNode(def('target'), r ?? 'missing', d?.evidence);
      out['range-ray'] = gapNode(def('range-ray'), r ?? 'missing', d?.evidence);
    } else {
      const m = (d.value as number) / 1000;
      const ev = d.evidence ?? 'measured';
      const q = d.quality.filter((x) => x !== 'ok');
      const face = add(SENSOR_POSE.position, [0, 0, m]);
      out.target = placedNode(def('target'), transform(add(face, [0, 0, CARD.depthM / 2])), ev, {
        interpolated: d.interpolated, quality: q, params: { distanceM: m },
      });
      out['range-ray'] = placedNode(def('range-ray'), transform(SENSOR_POSE.position), ev, {
        interpolated: d.interpolated, quality: q, data: { type: 'segment', from: SENSOR_POSE.position, to: face },
      });
    }
    return out;
  },
};
