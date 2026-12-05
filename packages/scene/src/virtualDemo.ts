import type { GridValue } from '@together/protocol';
import { nominalZoneDirection, VL53L5CX_FOV } from './fov';
import type { Vec3 } from './math';

/**
 * A fixed, documented virtual set-up for explaining what 64 zones would show when the instrument only
 * reports one nearest distance: a wall 900 mm ahead and a box 450 mm ahead covering the left of the view.
 * Values come from casting one ray per nominal zone centre. Illustrative only: never a measurement, never
 * derived from the instrument's reading, and never exported.
 */
export const VIRTUAL_DEMO_SETUP = {
  wallMm: 900,
  boxMm: 450,
  /** Box extent in the sensor frame (metres): x is to the sensor's left. */
  box: { xMin: 0.0, xMax: 0.4, yMin: -0.25, yMax: 0.12 },
  description: 'Virtual set-up: wall at 900 mm, box at 450 mm covering the left of the view. Not measured.',
} as const;

export function virtualZoneDemo(rows = VL53L5CX_FOV.rows, cols = VL53L5CX_FOV.cols): GridValue {
  const s = VIRTUAL_DEMO_SETUP;
  const values: Array<number | null> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const d: Vec3 = nominalZoneDirection(r, c, rows, cols, VL53L5CX_FOV);
      // Box face plane at z = boxMm, then the wall. Radial distance along the zone ray.
      const tb = s.boxMm / 1000 / d[2];
      const x = d[0] * tb;
      const y = d[1] * tb;
      const hitBox = x >= s.box.xMin && x <= s.box.xMax && y >= s.box.yMin && y <= s.box.yMax;
      const dist = hitBox ? tb : s.wallMm / 1000 / d[2];
      values.push(Math.round(dist * 1000));
    }
  }
  return { rows, cols, values };
}
