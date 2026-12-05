// @together/scene: Reality Engine core. Framework-agnostic scene templates, binding validation and
// frame resolution. Pure TypeScript; renderers consume SceneState as plain data.
import type { SceneTemplate } from './types';
import { TOF_LATTICE } from './templates/tofLattice';
import { PENDULUM } from './templates/pendulum';
import { LINEAR_TRACK } from './templates/linearTrack';
import { SENSOR_BENCH } from './templates/sensorBench';

export * from './types';
export * from './math';
export { VL53L5CX_FOV, projectZones, nominalZoneDirection } from './fov';
export type { ZoneCalibration, ZoneProjection, ZoneProjectionResult, ProjectZonesOptions } from './fov';
export { validateBinding, validateBindings, findTarget, allowedEvidenceForSource, combineEvidence, SOURCE_EVIDENCE } from './validate';
export type { ValidateContext } from './validate';
export { resolveFrame, sampleTarget, DEFAULT_RESOLVE_OPTIONS } from './resolve';
export { PENDULUM_GEOMETRY, DETECTION_HALF_WIDTH_M, smallAnglePendulum } from './templates/pendulum';
export { BENCH_GEOMETRY } from './templates/sensorBench';
export { sampleStats } from './stats';
export { virtualZoneDemo, VIRTUAL_DEMO_SETUP } from './virtualDemo';
export { TRACK_GEOMETRY } from './templates/linearTrack';
export { SENSOR_HEIGHT, SENSOR_POSE } from './templates/common';
export { TOF_LATTICE, PENDULUM, LINEAR_TRACK, SENSOR_BENCH };

export const SCENE_TEMPLATES: Record<SceneTemplate['id'], SceneTemplate> = {
  'tof-lattice': TOF_LATTICE,
  pendulum: PENDULUM,
  'linear-track': LINEAR_TRACK,
  'sensor-bench': SENSOR_BENCH,
};

export const SCENE_TEMPLATE_IDS = Object.keys(SCENE_TEMPLATES) as Array<SceneTemplate['id']>;

export function getTemplate(id: string): SceneTemplate | undefined {
  return (SCENE_TEMPLATES as Record<string, SceneTemplate>)[id];
}
