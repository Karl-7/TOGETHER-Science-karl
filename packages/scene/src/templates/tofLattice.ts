import type { GridValue } from '@together/protocol';
import { applyPose, transform } from '../math';
import { projectZones, VL53L5CX_FOV } from '../fov';
import { blockingReason, gapNode, placedNode, unboundNode } from '../resolve';
import type { NodeState, SceneTemplate } from '../types';
import { APPARATUS_FRAME, benchNodes, FOV_ANCHOR, node, SENSOR_FRAME, SENSOR_POSE } from './common';

const nominal = projectZones(
  { rows: VL53L5CX_FOV.rows, cols: VL53L5CX_FOV.cols, values: new Array(VL53L5CX_FOV.rows * VL53L5CX_FOV.cols).fill(null) },
  VL53L5CX_FOV,
  SENSOR_POSE,
);

const nodes = [
  ...benchNodes(),
  {
    ...node('zone-rays', 'zone-rays', '8 × 8 zone rays', transform(SENSOR_POSE.position, SENSOR_POSE.rotation), {
      params: { rows: 8, cols: 8, calibrated: false },
      description: 'Nominal zone centre directions (evenly spaced in angle across the documented field of view).',
    }),
    data: { type: 'rays' as const, origin: SENSOR_POSE.position, directions: nominal.zones.map((z) => z.direction), lengthM: 1.0, calibrated: false },
  },
  node('zone-points', 'zone-points', 'Zone readings', transform(SENSOR_POSE.position, SENSOR_POSE.rotation), {
    evidence: 'measured', dynamic: true, drivenBy: ['zones'],
    description: 'One point per zone at its measured range along the zone ray. Empty zones show no point.',
  }),
  node('target-plane', 'target-plane', 'Nearest target', transform([0, SENSOR_POSE.position[1], 0.3]), {
    evidence: 'measured', dynamic: true, drivenBy: ['minDistance'],
    description: 'Plane across the field of view at the minimum measured distance. The reading has no direction, so the plane spans the whole view.',
  }),
];

export const TOF_LATTICE: SceneTemplate = {
  id: 'tof-lattice',
  title: 'Distance lattice',
  description: 'The distance sensor\'s 8 × 8 zones as rays in space, with each zone\'s reading placed where it was measured.',
  frames: [APPARATUS_FRAME, SENSOR_FRAME],
  sensorPose: SENSOR_POSE,
  fov: VL53L5CX_FOV,
  nodes,
  targets: [
    {
      id: 'zones', aliases: ['lattice.zones', 'tof.zones'], label: 'Zone distances', quantity: 'length', unit: 'mm', shape: 'grid',
      frame: 'sensor', allowedEvidence: ['measured'], nodes: ['zone-points'],
      description: '8 × 8 grid of distances from the sensor window, row-major, null where a zone has no valid target.',
    },
    {
      id: 'minDistance', aliases: ['min_distance', 'tof.min_distance', 'target-plane.distance'], label: 'Minimum distance', quantity: 'length', unit: 'mm',
      shape: 'scalar', frame: 'sensor', allowedEvidence: ['measured', 'derived'], nodes: ['target-plane'],
      description: 'Smallest valid zone distance: measured when reported by the board, derived when computed from the zone grid.',
    },
  ],
  anchors: [
    FOV_ANCHOR,
    { id: 'zones-note', node: 'zone-points', offset: [0, 0.1, 0], label: 'Zone directions are nominal until calibrated' },
    { id: 'plane-label', node: 'target-plane', offset: [0, 0.08, 0], label: 'Nearest target' },
  ],
  camera: { position: [0.75, 0.5, -0.45], target: [0, 0.05, 0.45], up: [0, 1, 0], fovDeg: 45 },
  resolve: ({ template, targets }) => {
    const out: Record<string, NodeState> = {};
    const def = (id: string) => template.nodes.find((n) => n.id === id)!;

    const zones = targets.zones;
    const zr = blockingReason(zones);
    const zDef = def('zone-points');
    if (zr === 'unbound') out[zDef.id] = unboundNode(zDef);
    else if (zr) out[zDef.id] = gapNode(zDef, zr, zones?.evidence);
    else if (zones) {
      const proj = projectZones(zones.value as GridValue, template.fov, template.sensorPose, { unit: zones.unit });
      out[zDef.id] = placedNode(zDef, transform(template.sensorPose.position, template.sensorPose.rotation), zones.evidence ?? 'measured', {
        interpolated: zones.interpolated,
        quality: [...new Set([...zones.quality.filter((q) => q !== 'ok'), ...(proj.calibrated ? [] : ['uncalibrated' as const])])],
        params: { calibrated: proj.calibrated },
        data: {
          type: 'points',
          points: proj.zones.flatMap((z) => (z.point ? [{ index: z.index, row: z.row, col: z.col, point: z.point }] : [])),
          emptyZones: proj.zones.filter((z) => !z.point).map((z) => z.index),
          calibrated: proj.calibrated,
        },
      });
    }

    const min = targets.minDistance;
    const mr = blockingReason(min);
    const pDef = def('target-plane');
    if (mr === 'unbound') out[pDef.id] = unboundNode(pDef);
    else if (mr) out[pDef.id] = gapNode(pDef, mr, min?.evidence);
    else if (min) {
      const r = (min.value as number) / 1000;
      const w = 2 * r * Math.tan(template.fov.horizontalRad / 2);
      const h = 2 * r * Math.tan(template.fov.verticalRad / 2);
      out[pDef.id] = placedNode(pDef, transform(applyPose(template.sensorPose, [0, 0, r]), template.sensorPose.rotation), min.evidence ?? 'measured', {
        interpolated: min.interpolated,
        quality: min.quality.filter((q) => q !== 'ok'),
        params: { rangeM: r, widthM: w, heightM: h },
      });
    }
    return out;
  },
};
