import type { EvidenceClass } from '@together/protocol';
import { IDENTITY_QUAT, transform, type Pose, type Transform, type Vec3 } from '../math';
import { VL53L5CX_FOV } from '../fov';
import type { AnnotationAnchor, FrameDef, NodeKind, ParamValue, SceneNodeDef } from '../types';

/**
 * Shared bench geometry. Parametric and drawn for clarity: dimensions are illustrative, not a
 * measured model of any board. The sensor window sits SENSOR_HEIGHT above the bench at the apparatus origin.
 */
export const SENSOR_HEIGHT = 0.05;
export const BOARD_SIZE: Vec3 = [0.07, 0.05, 0.012];

export const SENSOR_POSE: Pose = { position: [0, SENSOR_HEIGHT, 0], rotation: [...IDENTITY_QUAT] };

export const APPARATUS_FRAME: FrameDef = {
  id: 'apparatus',
  description:
    'Metres, right-handed, +y up. Origin on the bench directly below the sensor window; +z is the horizontal boresight towards the target; +x is to the sensor\'s left looking out along +z.',
  pose: { position: [0, 0, 0], rotation: [...IDENTITY_QUAT] },
};

export const SENSOR_FRAME: FrameDef = {
  id: 'sensor',
  description: 'Origin at the sensor window centre; +z along the boresight; +y towards the top edge of the board. Ranges are measured from this origin.',
  pose: SENSOR_POSE,
};

export function node(
  id: string,
  kind: NodeKind,
  label: string,
  rest: Transform,
  opts: { params?: Record<string, ParamValue>; evidence?: EvidenceClass; dynamic?: boolean; drivenBy?: string[]; description: string },
): SceneNodeDef {
  return {
    id, kind, label, rest,
    params: opts.params ?? {},
    evidence: opts.evidence ?? 'illustrative',
    dynamic: opts.dynamic ?? false,
    drivenBy: opts.drivenBy ?? [],
    description: opts.description,
  };
}

/** Bench, board, sensor window and documented field of view: common to every template. */
export function benchNodes(benchDepth = 1.4, sensorPose: Pose = SENSOR_POSE): SceneNodeDef[] {
  const h = sensorPose.position[1];
  return [
    node('bench', 'bench', 'Bench', transform([0, 0, benchDepth / 2 - 0.1]), {
      params: { widthM: 0.8, depthM: benchDepth },
      description: 'Bench surface (y = 0).',
    }),
    node('board', 'board', 'Atech board', transform([0, h, -BOARD_SIZE[2] / 2 - 0.002]), {
      params: { widthM: BOARD_SIZE[0], heightM: BOARD_SIZE[1], depthM: BOARD_SIZE[2] },
      description: 'Board standing upright with the distance sensor facing +z. Parametric drawing, not to scale.',
    }),
    node('sensor', 'sensor', 'Distance sensor (VL53L5CX)', transform(sensorPose.position, sensorPose.rotation), {
      params: { windowM: 0.006 },
      description: 'Sensor window; origin of the sensor frame.',
    }),
    node('frustum', 'frustum', 'Field of view', transform(sensorPose.position, sensorPose.rotation), {
      params: {
        horizontalRad: VL53L5CX_FOV.horizontalRad,
        verticalRad: VL53L5CX_FOV.verticalRad,
        diagonalRad: VL53L5CX_FOV.diagonalRad,
        maxRangeM: VL53L5CX_FOV.maxRangeM,
        displayFarM: 1.0,
        status: VL53L5CX_FOV.status,
        calibrated: false,
      },
      description: 'Nominal 45° × 45° field of view from the datasheet; documented, not calibrated on this station.',
    }),
  ];
}

export const FOV_ANCHOR: AnnotationAnchor = {
  id: 'fov-note',
  node: 'frustum',
  offset: [0, 0.12, 0.3],
  label: 'Field of view: documented 45° × 45°, not calibrated',
};
