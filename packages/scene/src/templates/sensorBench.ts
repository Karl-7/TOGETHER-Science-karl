import { add, transform, type Vec3 } from '../math';
import { VL53L5CX_FOV } from '../fov';
import { blockingReason, gapNode, placedNode, unboundNode } from '../resolve';
import { sampleStats } from '../stats';
import type { EvidenceClass } from '@together/protocol';
import type { NodeState, SamplePoint, SceneTemplate } from '../types';
import { APPARATUS_FRAME, benchNodes, FOV_ANCHOR, node, SENSOR_FRAME, SENSOR_POSE } from './common';

const CARD = { widthM: 0.1, heightM: 0.1, depthM: 0.005 };

/**
 * Repeatability bench geometry. The ruler lies on the bench beside the boresight with its zero under the
 * sensor window, so the independent reference distance and the sensor's readings share one axis.
 */
export const BENCH_GEOMETRY = {
  rulerLengthM: 1.2,
  /** Ruler centre line, apparatus x (to the sensor's left, so it never sits in the beam). */
  rulerX: 0.075,
  rulerWidthM: 0.03,
  card: CARD,
} as const;

const face = (m: number): Vec3 => add(SENSOR_POSE.position, [0, 0, m]);

export const SENSOR_BENCH: SceneTemplate = {
  id: 'sensor-bench',
  title: 'Repeatability bench',
  description:
    'The board on the bench, a target card on a ruler, the independent ruler distance and the sensor\'s recent readings on one axis.',
  frames: [APPARATUS_FRAME, SENSOR_FRAME],
  sensorPose: SENSOR_POSE,
  fov: VL53L5CX_FOV,
  nodes: [
    ...benchNodes(),
    node('rail', 'rail', 'Ruler', transform([BENCH_GEOMETRY.rulerX, 0.001, BENCH_GEOMETRY.rulerLengthM / 2]), {
      params: { lengthM: BENCH_GEOMETRY.rulerLengthM, widthM: BENCH_GEOMETRY.rulerWidthM, x: BENCH_GEOMETRY.rulerX },
      description: 'Ruler along the boresight, zero under the sensor window. Drawn; the reference reading comes from the real ruler.',
    }),
    node('target', 'target', 'Target card', transform(face(0.3)), {
      evidence: 'measured', dynamic: true, drivenBy: ['reference.distance', 'target.distance'], params: CARD,
      description: 'Card facing the sensor. Placed at the ruler distance when one is entered, otherwise at the latest reading.',
    }),
    node('reference', 'reference', 'Ruler distance', transform(face(0.3)), {
      evidence: 'measured', dynamic: true, drivenBy: ['reference.distance'],
      description: 'Independent reference: the card face position read from the ruler.',
    }),
    node('range-ray', 'range-ray', 'Latest reading', transform(SENSOR_POSE.position), {
      evidence: 'measured', dynamic: true, drivenBy: ['target.distance'], description: 'Sensor window to the latest reading.',
    }),
    node('readings', 'samples', 'Recent readings', transform(SENSOR_POSE.position), {
      evidence: 'measured', dynamic: true, drivenBy: ['readings'],
      description: 'Each recent reading as one discrete mark at its distance. Invalid readings are counted, never drawn as values.',
    }),
    node('spread', 'spread', 'Spread', transform(SENSOR_POSE.position), {
      evidence: 'derived', dynamic: true, drivenBy: ['readings'],
      description: 'Median and median absolute deviation of the recent readings.',
    }),
    node('residual', 'arrow', 'Reading minus ruler', transform(SENSOR_POSE.position), {
      evidence: 'derived', dynamic: true, drivenBy: ['readings', 'reference.distance'],
      description: 'From the ruler distance to the median reading: the offset (bias) of the sensor at this distance.',
    }),
  ],
  targets: [
    {
      id: 'target.distance', aliases: ['minDistance', 'distance', 'target.position.z'], label: 'Latest reading', quantity: 'length', unit: 'mm',
      shape: 'scalar', frame: 'sensor', allowedEvidence: ['measured', 'derived'], nodes: ['target', 'range-ray'],
      description: 'Distance from the sensor window to the target along the boresight.',
    },
    {
      id: 'reference.distance', aliases: ['true_distance', 'reference', 'ruler.distance'], label: 'Ruler distance', quantity: 'length', unit: 'mm',
      shape: 'scalar', frame: 'sensor', allowedEvidence: ['measured'], nodes: ['reference', 'target', 'residual'], persistent: true,
      description: 'Independent reference distance from the sensor window to the card face, read from a ruler or tape.',
    },
    {
      id: 'readings', aliases: ['range.history', 'distance.history'], label: 'Recent readings', quantity: 'length', unit: 'mm',
      shape: 'series', frame: 'sensor', allowedEvidence: ['measured', 'derived'], nodes: ['readings', 'spread', 'residual'],
      description: 'Readings over the recent window, for spread and offset. Gaps stay gaps.',
    },
  ],
  anchors: [FOV_ANCHOR, { id: 'target-label', node: 'target', offset: [0, 0.08, 0], label: 'Target' }],
  camera: { position: [0.6, 0.4, -0.3], target: [0, 0.05, 0.3], up: [0, 1, 0], fovDeg: 45 },
  resolve: ({ template, targets, options }) => {
    const out: Record<string, NodeState> = {};
    const def = (id: string) => template.nodes.find((n) => n.id === id)!;
    const origin = template.sensorPose.position;

    // Independent reference (ruler).
    const ref = targets['reference.distance'];
    const rr = blockingReason(ref);
    const refMm = !rr && ref && typeof ref.value === 'number' ? ref.value : null;
    if (rr === 'unbound') out.reference = unboundNode(def('reference'));
    else if (refMm === null) out.reference = gapNode(def('reference'), rr ?? 'missing', ref?.evidence);
    else out.reference = placedNode(def('reference'), transform(face(refMm / 1000)), ref?.evidence ?? 'measured', { params: { distanceMm: refMm } });

    // Latest reading.
    const d = targets['target.distance'];
    const r = blockingReason(d);
    const readMm = !r && d && typeof d.value === 'number' ? d.value : null;
    if (r === 'unbound') out['range-ray'] = unboundNode(def('range-ray'));
    else if (readMm === null) out['range-ray'] = gapNode(def('range-ray'), r ?? 'missing', d?.evidence);
    else {
      out['range-ray'] = placedNode(def('range-ray'), transform(origin), d?.evidence ?? 'measured', {
        interpolated: d?.interpolated, quality: d?.quality.filter((x) => x !== 'ok'),
        params: { distanceMm: readMm }, data: { type: 'segment', from: origin, to: face(readMm / 1000) },
      });
    }

    // The card: where the ruler says it is, otherwise where the sensor says it is.
    const cardAt = refMm ?? readMm;
    const cardEv: EvidenceClass = refMm !== null ? (ref?.evidence ?? 'measured') : (d?.evidence ?? 'measured');
    if (cardAt === null) {
      out.target = r === 'unbound' && rr === 'unbound' ? unboundNode(def('target')) : gapNode(def('target'), r && r !== 'unbound' ? r : 'missing', d?.evidence);
    } else {
      out.target = placedNode(def('target'), transform(add(face(cardAt / 1000), [0, 0, CARD.depthM / 2])), cardEv, {
        interpolated: refMm === null && !!d?.interpolated,
        quality: refMm === null ? d?.quality.filter((x) => x !== 'ok') : [],
        params: { distanceM: cardAt / 1000, placedBy: refMm !== null ? 'reference' : 'reading' },
      });
    }

    // Recent readings, their spread, and the offset from the ruler.
    const hist = targets.readings;
    const hr = blockingReason(hist);
    if (hr === 'unbound') {
      for (const id of ['readings', 'spread', 'residual']) out[id] = unboundNode(def(id));
      return out;
    }
    if (hr || !hist?.series) {
      for (const id of ['readings', 'spread', 'residual']) out[id] = gapNode(def(id), hr ?? 'missing', hist?.evidence);
      return out;
    }
    const real = hist.series.filter((p) => !p.gap);
    const samples: SamplePoint[] = hist.series.map((p) => ({ t: p.t, v: p.v, point: p.v === null ? null : face(p.v / 1000) }));
    const ev = hist.evidence ?? 'measured';
    out.readings = placedNode(def('readings'), transform(origin), ev, { data: { type: 'samples', samples } });
    const stats = sampleStats(real.map((p) => p.v), options.traceWindowS);
    if (stats.median === null) {
      out.spread = gapNode(def('spread'), 'invalid', 'derived');
      out.residual = gapNode(def('residual'), 'depends-on-gap', 'derived');
      return out;
    }
    out.spread = placedNode(def('spread'), transform(face(stats.median / 1000)), 'derived', {
      params: { medianMm: stats.median, madMm: stats.mad ?? 0 }, data: { type: 'stats', stats, unit: hist.unit },
    });
    if (refMm === null) out.residual = rr === 'unbound' ? unboundNode(def('residual')) : gapNode(def('residual'), 'depends-on-gap', 'derived');
    else {
      const from = face(refMm / 1000);
      out.residual = placedNode(def('residual'), transform(from), 'derived', {
        params: { residualMm: stats.median - refMm, medianMm: stats.median, referenceMm: refMm },
        data: { type: 'arrow', origin: from, vector: [0, 0, (stats.median - refMm) / 1000] },
      });
    }
    return out;
  },
};
