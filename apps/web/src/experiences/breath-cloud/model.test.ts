import { describe, expect, it } from 'vitest';
import { rng } from '../_air/util';
import {
  FILL_LINE,
  FRESH_LINE,
  breathEnvelope,
  micBreath,
  pickExit,
  ppmToLevel,
  sensorRise,
  stepLevel,
  stepPhase,
  targetParticles,
  yawnAmount,
  type RoomStep,
} from './model';
import { Cloud } from './particles';
import { insideRect, layoutRoom } from './room';

const base: RoomStep = { dt: 0.05, breath: 0, sensorAdd: 0, windowOpen: false, plant: 1 };
const run = (level: number, s: Partial<RoomStep>, seconds: number) => {
  let l = level;
  for (let t = 0; t < seconds; t += 0.05) l = stepLevel(l, { ...base, ...s });
  return l;
};

describe('breath cloud model', () => {
  it('maps ppm to a clamped level', () => {
    expect(ppmToLevel(400)).toBe(0);
    expect(ppmToLevel(5000)).toBe(1);
    expect(ppmToLevel(NaN)).toBe(0);
    expect(ppmToLevel(1700)).toBeGreaterThan(0.4);
    expect(ppmToLevel(1700)).toBeLessThan(0.6);
  });

  it('only counts sensor rises above jitter', () => {
    expect(sensorRise(0.3, 0.2)).toBe(0);
    expect(sensorRise(0.3, 0.301)).toBe(0);
    expect(sensorRise(0.3, 0.4)).toBeCloseTo(0.097, 5);
  });

  it('fills when breathing and reaches the fill line in a few seconds', () => {
    const l = run(0, { breath: 1 }, 5);
    expect(l).toBeGreaterThan(FILL_LINE);
    expect(l).toBeLessThanOrEqual(1);
  });

  it('a sensor spike adds to the room', () => {
    expect(stepLevel(0.1, { ...base, sensorAdd: 0.3 })).toBeGreaterThan(0.4);
  });

  it('opening the window clears the room much faster than a plant alone', () => {
    const withWindow = run(0.8, { windowOpen: true }, 4);
    const plantOnly = run(0.8, {}, 4);
    expect(withWindow).toBeLessThan(FRESH_LINE + 0.1);
    expect(plantOnly).toBeGreaterThan(0.6);
    expect(withWindow).toBeLessThan(plantOnly - 0.3);
  });

  it('a plant helps a little', () => {
    expect(run(0.8, { plant: 1 }, 10)).toBeLessThan(run(0.8, { plant: 0 }, 10));
  });

  it('never leaves 0..1', () => {
    expect(run(0.99, { breath: 1 }, 20)).toBeLessThanOrEqual(1);
    expect(run(0.01, { windowOpen: true }, 20)).toBeGreaterThanOrEqual(0);
  });

  it('goal phases: fill, then clear, then fresh', () => {
    expect(stepPhase('fill', 0.3)).toBe('fill');
    expect(stepPhase('fill', FILL_LINE + 0.01)).toBe('clear');
    expect(stepPhase('clear', 0.5)).toBe('clear');
    expect(stepPhase('clear', FRESH_LINE - 0.01)).toBe('fresh');
    expect(stepPhase('fresh', 1)).toBe('fresh');
    // Must fill before it can be fresh: a clean room alone does not win.
    expect(stepPhase('fill', 0)).toBe('fill');
  });

  it('students yawn when it is stuffy, sleepy ones later', () => {
    expect(yawnAmount(0.1, 0.1)).toBe(0);
    expect(yawnAmount(0.9, 0.1)).toBe(1);
    expect(yawnAmount(0.5, 0.05)).toBeGreaterThan(yawnAmount(0.5, 0.9));
  });

  it('breath envelope rises while holding and falls after', () => {
    let b = 0;
    for (let i = 0; i < 20; i++) b = breathEnvelope(b, true, 0.05);
    expect(b).toBeGreaterThan(0.95);
    for (let i = 0; i < 40; i++) b = breathEnvelope(b, false, 0.05);
    expect(b).toBeLessThan(0.05);
  });

  it('blowing into the mic needs to be clearly louder than room noise', () => {
    expect(micBreath(0.05)).toBe(0);
    expect(micBreath(0.9)).toBe(1);
  });

  it('particle target scales with level', () => {
    expect(targetParticles(0, 600)).toBe(0);
    expect(targetParticles(1, 600)).toBe(600);
    expect(targetParticles(0.5, 600)).toBeGreaterThan(200);
  });

  it('the exit route follows what is clearing the room', () => {
    expect(pickExit(true, 1, 0.1)).toBe('leave');
    expect(pickExit(false, 0, 0.5)).toBe('fade');
    const closed = Array.from({ length: 50 }, (_, i) => pickExit(false, 1, i / 50));
    expect(closed).not.toContain('leave');
    expect(closed).toContain('absorb');
  });
});

describe('breath cloud layout', () => {
  const sizes: [number, number][] = [
    [390, 844],
    [1440, 900],
    [320, 568],
  ];
  for (const [w, h] of sizes) {
    it(`fits ${w}x${h}`, () => {
      const L = layoutRoom(w, h, 120);
      const r = L.room;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(w);
      expect(r.y + r.h).toBeLessThanOrEqual(h - 100);
      expect(insideRect(r, L.mouth.x, L.mouth.y)).toBe(true);
      expect(insideRect(r, L.win.x + L.win.w, L.win.y + L.win.h)).toBe(true);
      expect(insideRect(r, L.plant.x, L.plant.baseY)).toBe(true);
      expect(L.students.filter((s) => s.you)).toHaveLength(1);
    });
  }
});

describe('breath cloud particles', () => {
  const L = layoutRoom(900, 700, 100);
  const leaves = [{ x: L.plant.x, y: L.plant.baseY - L.plant.r }];
  const drive = (c: Cloud, level: number, secs: number, extra: { windowOpen?: boolean } = {}) => {
    for (let t = 0; t < secs; t += 1 / 60)
      c.step({ dt: 1 / 60, time: t, level, breath: 0, windowOpen: false, plant: 1, layout: L, leaves, ...extra });
  };

  it('fills toward the target count and stays in the room', () => {
    const c = new Cloud(rng(1), 400);
    drive(c, 0.8, 4);
    expect(c.free()).toBeGreaterThan(200);
    for (const p of c.ps.filter((p) => p.mode === 0)) {
      expect(p.x).toBeGreaterThanOrEqual(L.room.x - 1);
      expect(p.x).toBeLessThanOrEqual(L.room.x + L.room.w + 1);
    }
  });

  it('empties out through the window when the level falls', () => {
    const c = new Cloud(rng(2), 400);
    drive(c, 0.8, 4);
    drive(c, 0.02, 12, { windowOpen: true });
    expect(c.ps.length).toBeLessThan(40);
  });
});
