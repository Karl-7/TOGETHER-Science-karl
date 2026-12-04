import { describe, expect, it } from 'vitest';
import { IDENTITY_QUAT, VL53L5CX_FOV, deg, projectZones, quatFromAxisAngle, type Pose } from './index';

const atOrigin: Pose = { position: [0, 0, 0], rotation: [...IDENTITY_QUAT] };
const grid = (rows: number, cols: number, v: number | null = 1000) => ({ rows, cols, values: new Array<number | null>(rows * cols).fill(v) });

describe('projectZones', () => {
  it('the centre zone of an odd grid points along the boresight, at the measured range in metres', () => {
    const r = projectZones(grid(3, 3), VL53L5CX_FOV, atOrigin);
    const centre = r.zones[4]!;
    expect(centre.direction[0]).toBeCloseTo(0, 12);
    expect(centre.direction[1]).toBeCloseTo(0, 12);
    expect(centre.direction[2]).toBeCloseTo(1, 12);
    expect(centre.point).toEqual([0, 0, 1]);
    expect(r.calibrated).toBe(false);
    expect(centre.calibrated).toBe(false);
  });

  it('8 × 8 corner zones are symmetric about the boresight, at 7/8 of the half-angle', () => {
    const r = projectZones(grid(8, 8), VL53L5CX_FOV, atOrigin);
    const [tl, tr, bl, br] = [0, 7, 56, 63].map((i) => r.zones[i]!.direction);
    expect(tr![0]).toBeCloseTo(-tl![0], 12);
    expect(tr![1]).toBeCloseTo(tl![1], 12);
    expect(bl![0]).toBeCloseTo(tl![0], 12);
    expect(bl![1]).toBeCloseTo(-tl![1], 12);
    expect(br![0]).toBeCloseTo(-tl![0], 12);
    expect(br![1]).toBeCloseTo(-tl![1], 12);
    for (const d of [tl, tr, bl, br]) expect(d![2]).toBeCloseTo(tl![2], 12);
    // Row 0 is top (+y), column 0 is the sensor's left (+x).
    expect(tl![0]).toBeGreaterThan(0);
    expect(tl![1]).toBeGreaterThan(0);
    expect(Math.atan2(tl![0], tl![2])).toBeCloseTo((VL53L5CX_FOV.horizontalRad / 2) * (7 / 8), 12);
    // The four central zones straddle the boresight symmetrically.
    const c = [27, 28, 35, 36].map((i) => r.zones[i]!.direction);
    expect(c[0]![0] + c[1]![0]).toBeCloseTo(0, 12);
    expect(c[0]![1] + c[2]![1]).toBeCloseTo(0, 12);
  });

  it('places radial points at the range along the ray and handles a perpendicular range model', () => {
    const radial = projectZones(grid(8, 8, 500), VL53L5CX_FOV, atOrigin).zones[0]!;
    expect(Math.hypot(...radial.point!)).toBeCloseTo(0.5, 12);
    const perp = projectZones(grid(8, 8, 500), VL53L5CX_FOV, atOrigin, { rangeModel: 'perpendicular' }).zones[0]!;
    expect(perp.point![2]).toBeCloseTo(0.5, 12);
  });

  it('null zones yield no point', () => {
    const g = grid(8, 8);
    g.values[10] = null;
    const r = projectZones(g, VL53L5CX_FOV, atOrigin);
    expect(r.zones[10]!.point).toBeNull();
    expect(r.zones[10]!.rangeM).toBeNull();
    expect(r.zones[10]!.direction).toHaveLength(3);
    expect(r.zones.filter((z) => z.point).length).toBe(63);
  });

  it('applies the sensor pose and a supplied calibration', () => {
    const pose: Pose = { position: [0, 0.05, 0], rotation: quatFromAxisAngle([0, 1, 0], deg(90)) };
    const r = projectZones(grid(1, 1, 200), VL53L5CX_FOV, pose);
    expect(r.zones[0]!.point![0]).toBeCloseTo(0.2, 12);
    expect(r.zones[0]!.point![1]).toBeCloseTo(0.05, 12);
    expect(r.zones[0]!.point![2]).toBeCloseTo(0, 12);
    const cal = projectZones(grid(1, 1, 200), VL53L5CX_FOV, atOrigin, { calibration: { id: 'cal-1', rangeOffset: -10, zoneDirections: [[0, 1, 1]] } });
    expect(cal.calibrated).toBe(true);
    expect(cal.calibrationId).toBe('cal-1');
    expect(cal.zones[0]!.point![1]).toBeCloseTo(0.19 / Math.SQRT2, 12);
  });
});
