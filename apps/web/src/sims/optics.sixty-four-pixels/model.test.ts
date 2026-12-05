import { describe, expect, it } from 'vitest';
import { GRID, buildShape, clampPos, depthColor, depthFrame, nearest } from './model';

const at = (f: (number | null)[], r: number, c: number) => f[r * GRID + c];

describe('8x8 depth picture model', () => {
  it('returns 64 zones, all empty with nothing in front', () => {
    const f = depthFrame([]);
    expect(f).toHaveLength(64);
    expect(f.every((v) => v === null)).toBe(true);
  });

  it('a box straight ahead fills the middle zones at its front-face distance', () => {
    const f = depthFrame(buildShape('box', 300, 0));
    expect(at(f, 3, 3)).toBe(300);
    expect(at(f, 4, 4)).toBe(300);
    // Corners of the view miss the box at this distance.
    expect(at(f, 0, 0)).toBeNull();
    expect(at(f, 7, 7)).toBeNull();
  });

  it('a nearer object covers more zones', () => {
    const count = (x: number) => depthFrame(buildShape('ball', x, 0)).filter((v) => v !== null).length;
    expect(count(150)).toBeGreaterThan(count(400));
    expect(count(400)).toBeGreaterThan(count(800));
  });

  it('moving the object up moves it to the top rows', () => {
    const f = depthFrame(buildShape('box', 400, 140));
    const top = [0, 1, 2].some((r) => at(f, r, 3) !== null);
    expect(top).toBe(true);
    expect(at(f, 7, 3)).toBeNull();
  });

  it('a hand shows up at the distance of the palm', () => {
    const f = depthFrame(buildShape('hand', 250, -40));
    expect(nearest(f)).toBeGreaterThanOrEqual(240);
    expect(nearest(f)).toBeLessThan(275);
    expect(f.filter((v) => v !== null).length).toBeGreaterThan(8);
  });

  it('colours run from warm near to cool far, and positions are clamped', () => {
    expect(depthColor(0)).toBe('rgb(214, 40, 57)');
    expect(depthColor(5000)).toBe('rgb(74, 56, 150)');
    expect(clampPos(0, 999)).toEqual({ x: 60, z: 260 });
  });
});
