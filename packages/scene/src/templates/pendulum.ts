import type { EvidenceClass } from '@together/protocol';
import { add, IDENTITY_QUAT, quatFromYTo, scale, sub, length, transform, type Pose, type Vec3 } from '../math';
import { VL53L5CX_FOV } from '../fov';
import { blockingReason, gapNode, placedNode, unboundNode } from '../resolve';
import type { FunctionTrack, NodeState, SamplePoint, SceneNodeDef, SceneTemplate } from '../types';
import { combineEvidence } from '../validate';
import { APPARATUS_FRAME, benchNodes, FOV_ANCHOR, node, SENSOR_FRAME } from './common';

/**
 * Cross-beam geometry, as in the pendulum set-up instructions: the sensor is raised level with the bob's
 * lowest point and looks horizontally across the swing plane. The bob hangs REST_DISTANCE in front of the
 * sensor window; a flat backstop stands BACKSTOP_GAP behind it. The sensor therefore reads the bob only
 * while it passes through the view, and the backstop otherwise. It never measures the bob's angle.
 *
 * Frames: the swing plane is z = restDistanceM (parallel to the sensor face). Angles are from the downward
 * vertical through the pivot, positive towards +x.
 */
export const PENDULUM_GEOMETRY = {
  sensorHeightM: 0.22,
  restDistanceM: 0.08,
  backstopGapM: 0.35,
  bobRadiusM: 0.015,
  /** Used only when no string length is bound; drawn as illustrative. */
  defaultLengthM: 0.4,
  /** A range below this level means the bob is in view (the analysis threshold in the package). */
  detectionLevelMm: 200,
  /** Upright of the stand, beside the swing and outside the view. */
  standX: -0.3,
} as const;

const G = PENDULUM_GEOMETRY;
const SENSOR: Pose = { position: [0, G.sensorHeightM, 0], rotation: [...IDENTITY_QUAT] };
const REST_Z = G.restDistanceM;
const BACKSTOP_Z = G.restDistanceM + G.backstopGapM;

const SWING_FRAME = {
  id: 'swing-plane',
  description: 'Plane z = 0.08 m of the apparatus frame, parallel to the sensor face. Angles from the downward vertical through the pivot, positive towards +x.',
  pose: { position: [0, 0, REST_Z] as Vec3, rotation: [...IDENTITY_QUAT] as [number, number, number, number] },
};

const pivotFor = (L: number): Vec3 => [0, G.sensorHeightM + L, REST_Z];
const bobAt = (pivot: Vec3, L: number, theta: number): Vec3 => add(pivot, [L * Math.sin(theta), -L * Math.cos(theta), 0]);
const onBeam = (m: number): Vec3 => add(SENSOR.position, [0, 0, m]);

/** Half-size of the documented field of view where it crosses the swing plane (metres). */
export const DETECTION_HALF_WIDTH_M = REST_Z * Math.tan(VL53L5CX_FOV.horizontalRad / 2);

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

const L0 = G.defaultLengthM;

const nodes: SceneNodeDef[] = [
  ...benchNodes(1.0, SENSOR),
  node('backstop', 'backstop', 'Backstop', transform([0, G.sensorHeightM, BACKSTOP_Z]), {
    params: { widthM: 0.42, heightM: 0.36, depthM: 0.014, distanceM: BACKSTOP_Z },
    description: 'Flat board behind the swing, so the sensor reads it whenever the bob is out of view. Drawn at the set-up distance.',
  }),
  node('detection', 'detection', 'Detection region', transform([0, G.sensorHeightM, REST_Z]), {
    params: { halfWidthM: DETECTION_HALF_WIDTH_M, halfHeightM: REST_Z * Math.tan(VL53L5CX_FOV.verticalRad / 2), levelMm: G.detectionLevelMm },
    description: 'Where the documented field of view crosses the swing plane. The bob can only be seen inside it.',
  }),
  node('stand', 'stand', 'Stand', transform([G.standX, 0, REST_Z]), {
    dynamic: true, drivenBy: ['string.length'], description: 'Upright and arm holding the pivot, beside the view. Drawn, not measured.',
  }),
  node('pivot', 'pivot', 'Pivot', transform(pivotFor(L0)), { dynamic: true, drivenBy: ['string.length'], description: 'Suspension point.' }),
  node('string', 'string', 'Pendulum at rest', transform(pivotFor(L0)), {
    dynamic: true, drivenBy: ['string.length'], params: { radiusM: G.bobRadiusM },
    description: 'The pendulum hanging at rest, for scale. The sensor does not measure its angle, so it is drawn, not tracked.',
  }),
  node('bob', 'bob', 'Bob in view', transform([0, G.sensorHeightM, REST_Z]), {
    evidence: 'derived', dynamic: true, drivenBy: ['bob.rangeFromSensor'],
    params: { radiusM: G.bobRadiusM, levelMm: G.detectionLevelMm },
    description: `Derived from the range: the bob is in the detection region when the range is below ${G.detectionLevelMm} mm. Its position inside the region is not measured.`,
  }),
  node('range-ray', 'range-ray', 'Measured range', transform(SENSOR.position), {
    evidence: 'measured', dynamic: true, drivenBy: ['bob.rangeFromSensor'],
    description: 'From the sensor window to the nearest surface in view: the bob or the backstop.',
  }),
  node('ghost-string', 'ghost-string', 'Model string', transform(pivotFor(L0)), {
    evidence: 'predicted', dynamic: true, drivenBy: ['model.angle', 'model.period', 'string.length'], description: 'String of the model pendulum.',
  }),
  node('ghost-bob', 'ghost-bob', 'Model bob', transform(bobAt(pivotFor(L0), L0, 0)), {
    evidence: 'predicted', dynamic: true, drivenBy: ['model.angle', 'model.period', 'string.length'],
    params: { radiusM: G.bobRadiusM },
    description: 'Where the model says the bob is. A prediction, drawn as a ghost.',
  }),
  node('trace', 'samples', 'Recent ranges', transform(SENSOR.position), {
    evidence: 'measured', dynamic: true, drivenBy: ['trace'],
    description: 'Recent range readings as discrete marks along the beam: near marks are the bob, far marks the backstop.',
  }),
];

export const PENDULUM: SceneTemplate = {
  id: 'pendulum',
  title: 'Pendulum',
  description: 'A pendulum swinging across the distance sensor\'s view, the readings it produces, and the model pendulum as a ghost.',
  frames: [APPARATUS_FRAME, SENSOR_FRAME, SWING_FRAME],
  sensorPose: SENSOR,
  fov: VL53L5CX_FOV,
  nodes,
  targets: [
    {
      id: 'string.length', aliases: ['L', 'pendulum.length'], label: 'String length', quantity: 'length', unit: 'm', shape: 'scalar',
      frame: null, allowedEvidence: ['measured'], nodes: ['pivot', 'stand', 'string', 'ghost-string', 'ghost-bob'], persistent: true,
      description: 'Pivot to bob centre, measured with a ruler (manual entry) or set as a condition.',
    },
    {
      id: 'bob.rangeFromSensor', aliases: ['bob.range', 'range'], label: 'Range across the swing', quantity: 'length', unit: 'mm', shape: 'scalar',
      frame: 'sensor', allowedEvidence: ['measured'], nodes: ['bob', 'range-ray'],
      description: 'Distance from the sensor window to the nearest surface in view: the bob while it passes, otherwise the backstop.',
    },
    {
      id: 'model.angle', aliases: ['ghost.angle', 'model.theta'], label: 'Model angle θ(t)', quantity: 'angle', unit: 'rad', shape: 'scalar',
      frame: 'swing-plane', allowedEvidence: ['predicted', 'illustrative'], nodes: ['ghost-bob', 'ghost-string'],
      description: 'Angle predicted by a model; never a measurement.',
    },
    {
      id: 'model.period', aliases: ['model_period', 'predicted.period'], label: 'Model period', quantity: 'time', unit: 's', shape: 'scalar',
      frame: null, allowedEvidence: ['predicted', 'illustrative'], nodes: ['ghost-bob', 'ghost-string'], persistent: true,
      description: 'Period predicted by a model. Swings the ghost when no model angle is bound; its phase is not measured.',
    },
    {
      id: 'release.displacement', aliases: ['release', 'amplitude.displacement'], label: 'Release displacement', quantity: 'length', unit: 'mm', shape: 'scalar',
      frame: null, allowedEvidence: ['measured'], nodes: ['ghost-bob', 'ghost-string'], persistent: true,
      description: 'Horizontal release distance from rest, measured with a ruler. Sets the ghost\'s amplitude.',
    },
    {
      id: 'trace', aliases: ['bob.trace'], label: 'Range history', quantity: 'length', unit: 'mm', shape: 'series',
      frame: 'sensor', allowedEvidence: ['measured', 'derived'], nodes: ['trace'],
      description: 'Recent range readings, each drawn as a mark at its distance along the beam.',
    },
  ],
  anchors: [
    FOV_ANCHOR,
    { id: 'pivot-label', node: 'pivot', offset: [0, 0.04, 0], label: 'Pivot' },
    { id: 'detection-label', node: 'detection', offset: [0, 0.06, 0], label: 'Detection region' },
    { id: 'ghost-label', node: 'ghost-bob', offset: [0, -0.06, 0], label: 'Model prediction' },
    { id: 'range-label', node: 'range-ray', offset: [0, 0.03, 0.15], label: 'Measured range' },
  ],
  camera: { position: [0.9, 0.62, -0.55], target: [0, 0.35, 0.15], up: [0, 1, 0], fovDeg: 40 },
  resolve: ({ template, t, targets }) => {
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
    out.stand = placedNode(def('stand'), transform([G.standX, 0, REST_Z]), 'illustrative', {
      params: { heightM: pivot[1] + 0.03, armM: Math.abs(G.standX) },
    });
    const segment = (bob: Vec3) => {
      const d = sub(bob, pivot);
      return { tr: transform(scale(add(pivot, bob), 0.5), quatFromYTo(scale(d, -1)), [1, length(d), 1]), data: { type: 'segment' as const, from: pivot, to: bob } };
    };
    const rest = segment(bobAt(pivot, L, 0));
    out.string = placedNode(def('string'), rest.tr, 'illustrative', { params: { ...lengthParams, lengthEvidence: lEv }, data: rest.data });

    // Measured range and the derived in-view state. The bob's position is never placed from a range.
    const range = targets['bob.rangeFromSensor'];
    const rr = blockingReason(range);
    if (rr === 'unbound') {
      out.bob = unboundNode(def('bob'));
      out['range-ray'] = unboundNode(def('range-ray'));
    } else if (rr || !range) {
      out.bob = gapNode(def('bob'), rr ?? 'missing', 'derived');
      out['range-ray'] = gapNode(def('range-ray'), rr ?? 'missing', range?.evidence);
    } else {
      const mm = range.value as number;
      const rEv = range.evidence ?? 'measured';
      const q = range.quality.filter((x) => x !== 'ok');
      out['range-ray'] = placedNode(def('range-ray'), transform(SENSOR.position), rEv, {
        interpolated: range.interpolated, quality: q, params: { rangeM: mm / 1000 },
        data: { type: 'segment', from: SENSOR.position, to: onBeam(mm / 1000) },
      });
      out.bob = placedNode(def('bob'), transform([0, G.sensorHeightM, REST_Z]), combineEvidence([rEv]), {
        interpolated: range.interpolated, quality: q, params: { inView: mm < G.detectionLevelMm, rangeMm: mm },
      });
    }

    // Model ghost: always a prediction (or illustration), never measured.
    const model = targets['model.angle'];
    const period = targets['model.period'];
    const release = targets['release.displacement'];
    const mr = blockingReason(model);
    const placeGhost = (theta: number, ev: EvidenceClass, extra: Record<string, number | string | boolean>) => {
      const bob = bobAt(pivot, L, theta);
      const s = segment(bob);
      out['ghost-bob'] = placedNode(def('ghost-bob'), transform(bob), ev, { params: { angleRad: theta, ...lengthParams, ...extra } });
      out['ghost-string'] = placedNode(def('ghost-string'), s.tr, ev, { params: { ...lengthParams, ...extra }, data: s.data });
    };
    if (mr !== 'unbound') {
      if (mr || !model) {
        out['ghost-bob'] = gapNode(def('ghost-bob'), mr ?? 'missing', model?.evidence);
        out['ghost-string'] = gapNode(def('ghost-string'), mr ?? 'missing', model?.evidence);
      } else {
        placeGhost(model.value as number, combineEvidence([model.evidence ?? 'predicted', lEv]), { phase: 'model' });
      }
    } else if (period?.status === 'ok' && typeof period.value === 'number' && period.value > 0) {
      // Period only: swing the ghost at that period. Amplitude from the measured release distance if given.
      const relOk = release?.status === 'ok' && typeof release.value === 'number' && release.value > 0 && release.value / 1000 < L;
      const amp = relOk ? Math.asin((release!.value as number) / 1000 / L) : Math.asin(Math.min(0.075, L * 0.5) / L);
      const ev = combineEvidence([period.evidence ?? 'predicted', lEv, relOk ? 'predicted' : 'illustrative']);
      placeGhost(amp * Math.cos((2 * Math.PI * t) / period.value), ev, { periodS: period.value, amplitudeRad: amp, phase: 'not-measured' });
    } else {
      out['ghost-bob'] = unboundNode(def('ghost-bob'));
      out['ghost-string'] = unboundNode(def('ghost-string'));
    }

    // Recent ranges: discrete marks along the beam. Gaps stay gaps.
    const tr = targets.trace;
    const tb = blockingReason(tr);
    if (tb === 'unbound') out.trace = unboundNode(def('trace'));
    else if (tb || !tr?.series) out.trace = gapNode(def('trace'), tb ?? 'missing', tr?.evidence);
    else {
      const samples: SamplePoint[] = tr.series.map((p) => ({ t: p.t, v: p.v, point: p.v === null ? null : onBeam(p.v / 1000) }));
      out.trace = placedNode(def('trace'), transform(SENSOR.position), tr.evidence ?? 'measured', { data: { type: 'samples', samples } });
    }
    return out;
  },
};
