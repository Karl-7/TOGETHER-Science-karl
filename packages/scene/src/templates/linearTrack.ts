import { add, transform, type Vec3 } from '../math';
import { VL53L5CX_FOV } from '../fov';
import { blockingReason, gapNode, placedNode, unboundNode } from '../resolve';
import type { NodeState, SceneTemplate } from '../types';
import { APPARATUS_FRAME, benchNodes, FOV_ANCHOR, node, SENSOR_FRAME, SENSOR_POSE } from './common';

export const TRACK_GEOMETRY = {
  lengthM: 1.2,
  /** Target block: its sensor-facing face is at the measured position. */
  blockSize: [0.06, 0.06, 0.04] as Vec3,
  /** Velocity arrow length = velocity × this many seconds. */
  arrowSeconds: 0.5,
} as const;

const TRACK_FRAME = {
  id: 'track',
  description: 'One-dimensional: origin at the sensor window, +s along the rail away from the sensor (parallel to the boresight). Position is the sensor-facing face of the target.',
  pose: SENSOR_POSE,
};

const facePoint = (s: number): Vec3 => add(SENSOR_POSE.position, [0, 0, s]);

export const LINEAR_TRACK: SceneTemplate = {
  id: 'linear-track',
  title: 'Linear track',
  description: 'A target sliding along a rail towards and away from the distance sensor, with its velocity.',
  frames: [APPARATUS_FRAME, SENSOR_FRAME, TRACK_FRAME],
  sensorPose: SENSOR_POSE,
  fov: VL53L5CX_FOV,
  nodes: [
    ...benchNodes(),
    node('track', 'track', 'Rail', transform([0, 0.005, TRACK_GEOMETRY.lengthM / 2]), {
      params: { lengthM: TRACK_GEOMETRY.lengthM, widthM: 0.05, heightM: 0.01 },
      description: 'Rail along +z from the sensor. Drawn, not measured.',
    }),
    node('target', 'target', 'Target', transform(add(facePoint(0.3), [0, 0, TRACK_GEOMETRY.blockSize[2] / 2])), {
      evidence: 'derived', dynamic: true, drivenBy: ['target.position'],
      params: { widthM: TRACK_GEOMETRY.blockSize[0], heightM: TRACK_GEOMETRY.blockSize[1], depthM: TRACK_GEOMETRY.blockSize[2] },
      description: 'Block whose sensor-facing face sits at the position.',
    }),
    node('range-ray', 'range-ray', 'Measured range', transform(SENSOR_POSE.position), {
      evidence: 'derived', dynamic: true, drivenBy: ['target.position'], description: 'Sensor window to target face.',
    }),
    node('velocity-arrow', 'arrow', 'Velocity', transform(facePoint(0.3)), {
      evidence: 'derived', dynamic: true, drivenBy: ['velocity', 'target.position'],
      params: { arrowSeconds: TRACK_GEOMETRY.arrowSeconds },
      description: `Arrow from the target; its length is the distance covered in ${TRACK_GEOMETRY.arrowSeconds} s at the current velocity.`,
    }),
  ],
  targets: [
    {
      id: 'target.position', aliases: ['target.position.z', 'position'], label: 'Target position', quantity: 'length', unit: 'm', shape: 'scalar',
      frame: 'track', allowedEvidence: ['measured', 'derived'], nodes: ['target', 'range-ray', 'velocity-arrow'],
      description: 'Position of the target face along the track, from the range reading.',
    },
    {
      id: 'velocity', aliases: ['target.velocity'], label: 'Velocity', quantity: 'speed', unit: 'm/s', shape: 'scalar',
      frame: 'track', allowedEvidence: ['derived'], nodes: ['velocity-arrow'],
      description: 'Rate of change of position (positive = away from the sensor). Always derived.',
    },
  ],
  anchors: [
    FOV_ANCHOR,
    { id: 'target-label', node: 'target', offset: [0, 0.07, 0], label: 'Target' },
    { id: 'velocity-label', node: 'velocity-arrow', offset: [0, 0.04, 0.05], label: 'Velocity' },
  ],
  camera: { position: [0.9, 0.55, -0.2], target: [0, 0.05, 0.55], up: [0, 1, 0], fovDeg: 45 },
  resolve: ({ template, targets }) => {
    const out: Record<string, NodeState> = {};
    const def = (id: string) => template.nodes.find((n) => n.id === id)!;
    const pos = targets['target.position'];
    const vel = targets.velocity;

    const pr = blockingReason(pos);
    if (pr === 'unbound') {
      for (const id of ['target', 'range-ray', 'velocity-arrow']) out[id] = unboundNode(def(id));
      return out;
    }
    if (pr || !pos) {
      for (const id of ['target', 'range-ray']) out[id] = gapNode(def(id), pr ?? 'missing', pos?.evidence);
      out['velocity-arrow'] = gapNode(def('velocity-arrow'), 'depends-on-gap', vel?.evidence);
      return out;
    }

    const s = pos.value as number;
    const ev = pos.evidence ?? 'derived';
    const q = pos.quality.filter((x) => x !== 'ok');
    const face = facePoint(s);
    const onTrack = s >= 0 && s <= TRACK_GEOMETRY.lengthM;
    out.target = placedNode(def('target'), transform(add(face, [0, 0, TRACK_GEOMETRY.blockSize[2] / 2])), ev, {
      interpolated: pos.interpolated, quality: q, params: { positionM: s, onTrack },
    });
    out['range-ray'] = placedNode(def('range-ray'), transform(SENSOR_POSE.position), ev, {
      interpolated: pos.interpolated, quality: q, data: { type: 'segment', from: SENSOR_POSE.position, to: face },
    });

    const vr = blockingReason(vel);
    if (vr === 'unbound') out['velocity-arrow'] = unboundNode(def('velocity-arrow'));
    else if (vr || !vel) out['velocity-arrow'] = gapNode(def('velocity-arrow'), vr ?? 'missing', vel?.evidence);
    else {
      const v = vel.value as number;
      const origin = add(face, [0, TRACK_GEOMETRY.blockSize[1] / 2 + 0.02, 0]);
      out['velocity-arrow'] = placedNode(def('velocity-arrow'), transform(origin), vel.evidence ?? 'derived', {
        interpolated: vel.interpolated || pos.interpolated,
        quality: vel.quality.filter((x) => x !== 'ok'),
        params: { velocityMps: v },
        data: { type: 'arrow', origin, vector: [0, 0, v * TRACK_GEOMETRY.arrowSeconds] },
      });
    }
    return out;
  },
};
