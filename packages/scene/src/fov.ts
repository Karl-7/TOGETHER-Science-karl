import type { GridValue } from '@together/protocol';
import { applyPose, deg, normalize, rotate, scale, type Pose, type Vec3 } from './math';
import type { FieldOfView } from './types';
import { tryConvert } from './units';

/**
 * VL53L5CX nominal field of view (datasheet): 45° × 45°, 63° diagonal, 8 × 8 zones, up to 4 m.
 * Documented, not calibrated on any station: zone angles and orientation are assumptions until a
 * zone calibration is supplied.
 */
export const VL53L5CX_FOV: FieldOfView = {
  horizontalRad: deg(45),
  verticalRad: deg(45),
  diagonalRad: deg(63),
  maxRangeM: 4,
  rows: 8,
  cols: 8,
  status: 'documented-uncalibrated',
  source: 'VL53L5CX datasheet, nominal field of view',
};

/** Station-specific zone geometry, e.g. from a reference-target calibration. */
export interface ZoneCalibration {
  id: string;
  /** Unit ray direction per zone in the sensor frame, row-major. Defaults to the nominal grid. */
  zoneDirections?: Vec3[];
  /** Added to each reading, in the grid unit. */
  rangeOffset?: number;
  /** Multiplies each reading after the offset. */
  rangeScale?: number;
}

export interface ZoneProjection {
  index: number;
  row: number;
  col: number;
  /** Unit direction in the sensor frame. */
  directionSensor: Vec3;
  /** Unit direction in the apparatus frame. */
  direction: Vec3;
  /** Reading converted to metres, or null when the zone has no valid target. */
  rangeM: number | null;
  /** Point at the reading, apparatus frame, metres. Null zones yield no point. */
  point: Vec3 | null;
  calibrated: boolean;
}

export interface ZoneProjectionResult {
  zones: ZoneProjection[];
  calibrated: boolean;
  calibrationId?: string;
  /** How a reading maps to distance along the ray. */
  rangeModel: 'radial' | 'perpendicular';
}

export interface ProjectZonesOptions {
  /** Unit of grid values. Default "mm". */
  unit?: string;
  calibration?: ZoneCalibration;
  /**
   * "radial" (default): reading is the distance along the zone ray.
   * "perpendicular": reading is the depth along the boresight.
   */
  rangeModel?: 'radial' | 'perpendicular';
}

/**
 * Nominal zone direction in the sensor frame. Zones are row-major as seen from the sensor looking out
 * along +z: row 0 is the top (+y), column 0 is on the left (+x). Zone centres are spaced evenly in angle.
 */
export function nominalZoneDirection(row: number, col: number, rows: number, cols: number, fov: FieldOfView): Vec3 {
  const u = ((col + 0.5) / cols) * 2 - 1; // -1 (left edge) .. 1 (right edge)
  const v = 1 - ((row + 0.5) / rows) * 2; // 1 (top) .. -1 (bottom)
  const ax = -u * (fov.horizontalRad / 2); // positive towards +x (left)
  const ay = v * (fov.verticalRad / 2);
  return normalize([Math.tan(ax), Math.tan(ay), 1]);
}

export function projectZones(grid: GridValue, fov: FieldOfView, pose: Pose, options: ProjectZonesOptions = {}): ZoneProjectionResult {
  const unit = options.unit ?? 'mm';
  const cal = options.calibration;
  const rangeModel = options.rangeModel ?? 'radial';
  const calibrated = cal !== undefined;
  const toMetres = tryConvert(1, unit, 'm');
  const zones: ZoneProjection[] = [];

  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const index = row * grid.cols + col;
      const calDir = cal?.zoneDirections?.[index];
      const directionSensor = calDir ? normalize(calDir) : nominalZoneDirection(row, col, grid.rows, grid.cols, fov);
      const direction = rotate(pose.rotation, directionSensor);
      const raw = grid.values[index];
      let rangeM: number | null = null;
      if (raw !== null && raw !== undefined && Number.isFinite(raw) && toMetres !== null) {
        const corrected = (raw + (cal?.rangeOffset ?? 0)) * (cal?.rangeScale ?? 1);
        rangeM = corrected * toMetres;
      }
      let point: Vec3 | null = null;
      if (rangeM !== null && rangeM >= 0) {
        const along = rangeModel === 'radial' ? rangeM : rangeM / directionSensor[2];
        point = applyPose(pose, scale(directionSensor, along));
      } else {
        rangeM = null;
      }
      zones.push({ index, row, col, directionSensor, direction, rangeM, point, calibrated });
    }
  }
  return { zones, calibrated, ...(cal ? { calibrationId: cal.id } : {}), rangeModel };
}
