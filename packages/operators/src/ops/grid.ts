/** Grid operators for zone sensors: grid_select_zone, grid_min, grid_to_points. */
import { z } from 'zod';
import type { QualityFlag } from '@together/protocol';
import { defineOp } from './basic.js';
import { ok, refuse, type GridFrames, type GridMinSeries, type PointFrames, type RayPoint, type Series } from '../types.js';

const zoneParam = z.union([
  z.number().int().min(0),
  z.object({ row: z.number().int().min(0), col: z.number().int().min(0) }),
]);

export const grid_select_zone = defineOp({
  id: 'grid_select_zone',
  version: '1.0.0',
  label: 'Select zone',
  description: 'One zone of a grid over time (row-major index or {row, col}). Invalid zone readings become NaN flagged "invalid"; none are filled in.',
  inputs: [{ name: 'grid', shapes: ['grid-frames'], dimension: 'any', description: 'Grid frames' }],
  outputShape: 'series',
  params: z.object({ zone: zoneParam }),
  outputUnit: (u) => u.grid ?? '1',
  run(inputs, p) {
    const g = inputs.grid as GridFrames;
    if (g.frames.length === 0) return refuse('INSUFFICIENT_DATA', 'No grid frames.');
    const v: number[] = [];
    const quality: QualityFlag[][] = [];
    let invalid = 0;
    for (const f of g.frames) {
      const idx = typeof p.zone === 'number' ? p.zone : p.zone.row * f.cols + p.zone.col;
      const inGrid = typeof p.zone === 'number' ? idx < f.rows * f.cols : p.zone.row < f.rows && p.zone.col < f.cols;
      if (!inGrid) return refuse('BAD_PARAMS', `Zone ${JSON.stringify(p.zone)} is outside the ${f.rows}x${f.cols} grid.`);
      const x = f.values[idx];
      if (x === null || x === undefined || !Number.isFinite(x)) { v.push(NaN); quality.push(['invalid']); invalid++; }
      else { v.push(x); quality.push(['ok']); }
    }
    const out: Series = { t: [...g.t], v, unit: g.unit, quality };
    return ok(out, invalid ? [`${invalid} frame(s) had no valid reading in this zone (kept as invalid, not filled).`] : []);
  },
});

export const grid_min = defineOp({
  id: 'grid_min',
  version: '1.0.0',
  label: 'Grid minimum',
  description: 'Smallest valid zone value in each frame (optionally among listed zones), ignoring invalid zones, plus the zone it came from.',
  inputs: [{ name: 'grid', shapes: ['grid-frames'], dimension: 'any', description: 'Grid frames' }],
  outputShape: 'series',
  params: z.object({ zones: z.array(z.number().int().min(0)).optional() }),
  outputUnit: (u) => u.grid ?? '1',
  run(inputs, p) {
    const g = inputs.grid as GridFrames;
    if (g.frames.length === 0) return refuse('INSUFFICIENT_DATA', 'No grid frames.');
    const v: number[] = [];
    const zone: (number | null)[] = [];
    const quality: QualityFlag[][] = [];
    let empty = 0;
    for (const f of g.frames) {
      let best: number | null = null;
      let bestZone: number | null = null;
      const idxs = p.zones ?? f.values.map((_, i) => i);
      for (const i of idxs) {
        const x = f.values[i];
        if (x === null || x === undefined || !Number.isFinite(x)) continue;
        if (best === null || x < best) { best = x; bestZone = i; }
      }
      if (best === null) { v.push(NaN); quality.push(['invalid']); empty++; }
      else { v.push(best); quality.push(['ok']); }
      zone.push(bestZone);
    }
    const out: GridMinSeries = { t: [...g.t], v, unit: g.unit, quality, zone };
    return ok(out, empty ? [`${empty} frame(s) had no valid zone (kept as invalid, not filled).`] : []);
  },
});

const deg = Math.PI / 180;

export const grid_to_points = defineOp({
  id: 'grid_to_points',
  version: '1.0.0',
  label: 'Zones to points',
  description:
    'Places each valid zone reading along the ray through the zone centre, using a stated field of view and sensor ' +
    'orientation (pinhole model; row 0 at the top, column 0 at the left looking out of the sensor; reading taken as ' +
    'range along the ray). Sensor frame: x right, y up, z out of the window; orientation rotates it into `frame`. ' +
    'Always flagged as needing calibration.',
  inputs: [{ name: 'grid', shapes: ['grid-frames'], dimension: 'length', description: 'Grid of distances' }],
  outputShape: 'points',
  params: z.object({
    fovDeg: z.union([z.number().positive().lt(180), z.tuple([z.number().positive().lt(180), z.number().positive().lt(180)])]),
    orientation: z.object({ yawDeg: z.number(), pitchDeg: z.number(), rollDeg: z.number() }),
    frame: z.string().default('apparatus'),
    frames: z.enum(['all', 'last']).default('all'),
  }),
  outputUnit: (u) => u.grid ?? 'mm',
  run(inputs, p) {
    const g = inputs.grid as GridFrames;
    if (g.frames.length === 0) return refuse('INSUFFICIENT_DATA', 'No grid frames.');
    const [fovH, fovV] = typeof p.fovDeg === 'number' ? [p.fovDeg, p.fovDeg] : p.fovDeg;
    const { yawDeg, pitchDeg, rollDeg } = p.orientation;
    // Rotation R = Ry(yaw) * Rx(pitch) * Rz(roll), applied to sensor-frame vectors.
    const [cy, sy, cp, sp, cr, sr] = [Math.cos(yawDeg * deg), Math.sin(yawDeg * deg), Math.cos(pitchDeg * deg), Math.sin(pitchDeg * deg), Math.cos(rollDeg * deg), Math.sin(rollDeg * deg)];
    const rotate = (x: number, y: number, z: number): [number, number, number] => {
      const x1 = cr * x - sr * y; const y1 = sr * x + cr * y; const z1 = z; // roll about z
      const y2 = cp * y1 - sp * z1; const z2 = sp * y1 + cp * z1; const x2 = x1; // pitch about x
      return [cy * x2 + sy * z2, y2, -sy * x2 + cy * z2]; // yaw about y
    };
    const tx = Math.tan((fovH * deg) / 2);
    const ty = Math.tan((fovV * deg) / 2);
    const chosen = p.frames === 'last' ? [g.frames.length - 1] : g.frames.map((_, i) => i);
    let skipped = 0;
    const frames = chosen.map((fi) => {
      const f = g.frames[fi]!;
      const points: RayPoint[] = [];
      for (let r = 0; r < f.rows; r++) {
        for (let c = 0; c < f.cols; c++) {
          const zoneIdx = r * f.cols + c;
          const range = f.values[zoneIdx];
          if (range === null || range === undefined || !Number.isFinite(range)) { skipped++; continue; }
          const u = ((c + 0.5) / f.cols * 2 - 1) * tx;
          const v = (1 - (r + 0.5) / f.rows * 2) * ty;
          const len = Math.hypot(u, v, 1);
          const [x, y, z] = rotate((u / len) * range, (v / len) * range, range / len);
          points.push({ zone: zoneIdx, row: r, col: c, x, y, z, range });
        }
      }
      return { t: g.t[fi]!, points };
    });
    const out: PointFrames = {
      kind: 'points', unit: g.unit, frame: p.frame, frames, needsCalibration: true,
      assumptions: [
        `Field of view ${fovH}° x ${fovV}° as stated, zones evenly spaced on the image plane.`,
        'Row 0 is the top row and column 0 the left column, looking out of the sensor.',
        'Each reading is the range along the ray through the zone centre.',
        `Orientation yaw ${yawDeg}°, pitch ${pitchDeg}°, roll ${rollDeg}° as stated.`,
      ],
    };
    const warnings = ['Zone positions use a stated field of view and orientation, not a calibration: treat them as approximate until calibrated against a known target.'];
    if (skipped) warnings.push(`${skipped} invalid zone reading(s) produced no point.`);
    return ok(out, warnings);
  },
});
