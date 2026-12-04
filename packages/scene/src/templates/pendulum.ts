import type { EvidenceClass } from '@together/protocol';
import { add, IDENTITY_QUAT, quatFromYTo, scale, sub, length, transform, type Vec3 } from '../math';
import { VL53L5CX_FOV } from '../fov';
import { blockingReason, gapNode, placedNode, unboundNode } from '../resolve';
import type { FunctionTrack, NodeState, SceneNodeDef, SceneTemplate, TracePoint } from '../types';
import { combineEvidence } from '../validate';
import { APPARATUS_FRAME, benchNodes, FOV_ANCHOR, node, SENSOR_FRAME, SENSOR_HEIGHT, SENSOR_POSE } from './common';

/**
 * Geometry: the sensor sits in the swing plane (apparatus y–z plane, x = 0) at bob height and ranges the
 * bob along +z. The bob hangs at rest REST_DISTANCE in front of the sensor window; the pivot is directly
 * above it at SENSOR_HEIGHT + L, so the resting bob is always on the boresight. Angle θ is measured from
 * the vertical, positive towards +z (away from the sensor).
 */
export const PENDULUM_GEOMETRY = {
  restDistanceM: 0.3,
  bobRadiusM: 0.02,
  /** Used only when no string length is bound; shown as illustrative. */
  defaultLengthM: 0.5,
} as const;

const SWING_FRAME = {
  id: 'swing-plane',
  description: 'Plane x = 0 of the apparatus frame. Angles from the downward vertical through the pivot, positive towards +z (away from the sensor).',
  pose: { position: [0, 0, PENDULUM_GEOMETRY.restDistanceM] as Vec3, rotation: [...IDENTITY_QUAT] as [number, number, number, number] },
};

const pivotFor = (L: number): Vec3 => [0, SENSOR_HEIGHT + L, PENDULUM_GEOMETRY.restDistanceM];
const bobAt = (pivot: Vec3, L: number, theta: number): Vec3 => add(pivot, [0, -L * Math.cos(theta), L * Math.sin(theta)]);

/** Bob centre angle from a range reading (metres to the near surface), or null when geometrically impossible. */
export function angleFromRange(rangeM: number, L: number): number | null {
  const dz = rangeM + PENDULUM_GEOMETRY.bobRadiusM - PENDULUM_GEOMETRY.restDistanceM;
  if (!Number.isFinite(dz) || Math.abs(dz) > L) return null;
  return Math.asin(dz / L);
}

/**
 * Small-angle model θ(t) = θ₀ cos(√(g/L)(t − t₀) + φ) as a function source for `model.angle`.
 * Its values are predictions: bind it with evidence "predicted" (or "illustrative" for a sketch).
 */
export function smallAnglePendulum(p: { lengthM: number; amplitudeRad: number; g?: number; phaseRad?: number; t0?: number }): FunctionTrack {
  const omega = Math.sqrt((p.g ?? 9.81) / p.lengthM);
  return {
    kind: 'function',
    unit: 'rad',
    evaluate: (t) => p.amplitudeRad * Math.cos(omega * (t - (p.t0 ?? 0)) + (p.phaseRad ?? 0)),
  };
}

const L0 = PENDULUM_GEOMETRY.defaultLengthM;

const nodes: SceneNodeDef[] = [
  ...benchNodes(),
  node('stand', 'stand', 'Stand', transform([0, 0, PENDULUM_GEOMETRY.restDistanceM + 0.15]), {
    dynamic: true, drivenBy: ['string.length'], description: 'Upright and cross-arm holding the pivot. Drawn, not measured.',
  }),
  node('pivot', 'pivot', 'Pivot', transform(pivotFor(L0)), { dynamic: true, drivenBy: ['string.length'], description: 'Suspension point.' }),
  node('string', 'string', 'String', transform(pivotFor(L0)), {
    evidence: 'derived', dynamic: true, drivenBy: ['string.length', 'bob.rangeFromSensor'],
    description: 'From pivot to bob; scale.y is the string length.',
  }),
  node('bob', 'bob', 'Bob', transform(bobAt(pivotFor(L0), L0, 0)), {
    evidence: 'derived', dynamic: true, drivenBy: ['bob.rangeFromSensor', 'string.length'],
    params: { radiusM: PENDULUM_GEOMETRY.bobRadiusM },
    description: 'Placed from the measured range and the string length.',
  }),
  node('range-ray', 'range-ray', 'Measured range', transform(SENSOR_POSE.position), {
    evidence: 'measured', dynamic: true, drivenBy: ['bob.rangeFromSensor'],
    description: 'From the sensor window to the measured surface point.',
  }),
  node('ghost-string', 'ghost-string', 'Model string', transform(pivotFor(L0)), {
    evidence: 'predicted', dynamic: true, drivenBy: ['model.angle', 'string.length'], description: 'String of the model pendulum.',
  }),
  node('ghost-bob', 'ghost-bob', 'Model bob', transform(bobAt(pivotFor(L0), L0, 0)), {
    evidence: 'predicted', dynamic: true, drivenBy: ['model.angle', 'string.length'],
    params: { radiusM: PENDULUM_GEOMETRY.bobRadiusM },
    description: 'Where the model says the bob is. A prediction, drawn as a ghost.',
  }),
  node('trace', 'trace', 'Bob trace', transform([0, 0, 0]), {
    evidence: 'derived', dynamic: true, drivenBy: ['trace', 'string.length'],
    description: 'Recent bob positions; breaks wherever data is missing.',
  }),
];

export const PENDULUM: SceneTemplate = {
  id: 'pendulum',
  title: 'Pendulum',
  description: 'A pendulum swinging towards and away from the distance sensor, with the model pendulum as a ghost.',
  frames: [APPARATUS_FRAME, SENSOR_FRAME, SWING_FRAME],
  sensorPose: SENSOR_POSE,
  fov: VL53L5CX_FOV,
  nodes,
  targets: [
    {
      id: 'string.length', aliases: ['L', 'pendulum.length'], label: 'String length', quantity: 'length', unit: 'm', shape: 'scalar',
      frame: null, allowedEvidence: ['measured'], nodes: ['pivot', 'stand', 'string', 'bob', 'ghost-string', 'ghost-bob', 'trace'], persistent: true,
      description: 'Pivot to bob centre, measured with a ruler (manual entry) or set as a condition.',
    },
    {
      id: 'bob.rangeFromSensor', aliases: ['bob.range', 'bob.position.z'], label: 'Range to bob', quantity: 'length', unit: 'mm', shape: 'scalar',
      frame: 'sensor', allowedEvidence: ['measured'], nodes: ['bob', 'string', 'range-ray'],
      description: 'Distance from the sensor window to the near surface of the bob, with the sensor in the swing plane.',
    },
    {
      id: 'model.angle', aliases: ['ghost.angle', 'model.theta'], label: 'Model angle θ(t)', quantity: 'angle', unit: 'rad', shape: 'scalar',
      frame: 'swing-plane', allowedEvidence: ['predicted', 'illustrative'], nodes: ['ghost-bob', 'ghost-string'],
      description: 'Angle predicted by a model; never a measurement.',
    },
    {
      id: 'trace', aliases: ['bob.trace'], label: 'Range history', quantity: 'length', unit: 'mm', shape: 'series',
      frame: 'sensor', allowedEvidence: ['measured', 'derived'], nodes: ['trace'],
      description: 'Recent range readings drawn as the bob\'s path.',
    },
  ],
  anchors: [
    FOV_ANCHOR,
    { id: 'pivot-label', node: 'pivot', offset: [0, 0.04, 0], label: 'Pivot' },
    { id: 'bob-label', node: 'bob', offset: [0, 0.06, 0], label: 'Bob (from measured range)' },
    { id: 'ghost-label', node: 'ghost-bob', offset: [0, -0.06, 0], label: 'Model prediction' },
    { id: 'range-label', node: 'range-ray', offset: [0, 0.03, 0.15], label: 'Measured range' },
  ],
  camera: { position: [1.1, 0.55, 0.3], target: [0, 0.3, 0.3], up: [0, 1, 0], fovDeg: 45 },
  resolve: ({ template, targets }) => {
    const out: Record<string, NodeState> = {};
    const def = (id: string) => template.nodes.find((n) => n.id === id)!;

    // String length: a bound, valid value is measured; otherwise the drawn default, labelled illustrative.
    const lt = targets['string.length'];
    const lOk = lt?.status === 'ok' && typeof lt.value === 'number' && lt.value > 0;
    const L = lOk ? (lt.value as number) : L0;
    const lEv: EvidenceClass = lOk ? (lt.evidence ?? 'measured') : 'illustrative';
    const pivot = pivotFor(L);
    const lengthParams = { lengthM: L, lengthSource: lOk ? 'bound' : 'default' };

    out.pivot = placedNode(def('pivot'), transform(pivot), lEv, { params: lengthParams });
    out.stand = placedNode(def('stand'), transform([0, 0, PENDULUM_GEOMETRY.restDistanceM + 0.15]), 'illustrative', {
      params: { heightM: pivot[1] + 0.03, armM: 0.15 },
    });

    const placeString = (id: string, bob: Vec3, ev: EvidenceClass, interpolated: boolean) => {
      const d = sub(bob, pivot);
      out[id] = placedNode(def(id), transform(scale(add(pivot, bob), 0.5), quatFromYTo(scale(d, -1)), [1, length(d), 1]), ev, {
        interpolated, params: lengthParams, data: { type: 'segment', from: pivot, to: bob },
      });
    };

    // Measured bob.
    const range = targets['bob.rangeFromSensor'];
    const rr = blockingReason(range);
    if (rr === 'unbound') {
      out.bob = unboundNode(def('bob'));
      out.string = unboundNode(def('string'));
      out['range-ray'] = unboundNode(def('range-ray'));
    } else if (rr) {
      for (const id of ['bob', 'string', 'range-ray']) out[id] = gapNode(def(id), rr, range?.evidence);
    } else if (range) {
      const rM = (range.value as number) / 1000;
      const rEv = range.evidence ?? 'measured';
      const q = range.quality.filter((x) => x !== 'ok');
      const hit = add(SENSOR_POSE.position, [0, 0, rM]);
      out['range-ray'] = placedNode(def('range-ray'), transform(SENSOR_POSE.position), rEv, {
        interpolated: range.interpolated, quality: q, params: { rangeM: rM }, data: { type: 'segment', from: SENSOR_POSE.position, to: hit },
      });
      const theta = angleFromRange(rM, L);
      if (theta === null) {
        out.bob = gapNode(def('bob'), 'out-of-geometry', rEv, 'invalid');
        out.string = gapNode(def('string'), 'out-of-geometry', rEv, 'invalid');
      } else {
        const ev = combineEvidence([rEv, lEv]);
        const bob = bobAt(pivot, L, theta);
        out.bob = placedNode(def('bob'), transform(bob), ev, { interpolated: range.interpolated, quality: q, params: { angleRad: theta, ...lengthParams } });
        placeString('string', bob, ev, range.interpolated);
      }
    }

    // Model ghost: always a prediction (or illustration), never measured.
    const model = targets['model.angle'];
    const mr = blockingReason(model);
    if (mr === 'unbound') {
      out['ghost-bob'] = unboundNode(def('ghost-bob'));
      out['ghost-string'] = unboundNode(def('ghost-string'));
    } else if (mr) {
      out['ghost-bob'] = gapNode(def('ghost-bob'), mr, model?.evidence);
      out['ghost-string'] = gapNode(def('ghost-string'), mr, model?.evidence);
    } else if (model) {
      const theta = model.value as number;
      const ev = combineEvidence([model.evidence ?? 'predicted', lEv]);
      const bob = bobAt(pivot, L, theta);
      out['ghost-bob'] = placedNode(def('ghost-bob'), transform(bob), ev, { interpolated: model.interpolated, params: { angleRad: theta, ...lengthParams } });
      placeString('ghost-string', bob, ev, model.interpolated);
    }

    // Trace: split into segments at every gap or impossible reading; never bridged.
    const tr = targets.trace;
    const tb = blockingReason(tr);
    if (tb === 'unbound') out.trace = unboundNode(def('trace'));
    else if (tb) out.trace = gapNode(def('trace'), tb, tr?.evidence);
    else if (tr?.series) {
      const segments: TracePoint[][] = [];
      let cur: TracePoint[] = [];
      for (const p of tr.series) {
        const theta = p.v === null ? null : angleFromRange(p.v / 1000, L);
        if (theta === null) {
          if (cur.length) segments.push(cur);
          cur = [];
        } else cur.push({ t: p.t, position: bobAt(pivot, L, theta) });
      }
      if (cur.length) segments.push(cur);
      out.trace = placedNode(def('trace'), transform([0, 0, 0]), combineEvidence([tr.evidence ?? 'measured', lEv]), {
        params: lengthParams, data: { type: 'polyline', segments },
      });
    }
    return out;
  },
};
