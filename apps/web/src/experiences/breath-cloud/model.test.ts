import { describe, expect, it } from 'vitest';
import { rng } from '../_air/util';
import {
  OUTDOOR_PPM,
  airChanges,
  bandOf,
  breathEnvelope,
  drowsiness,
  followSensor,
  micBreath,
  pickExit,
  ppmToLevel,
  steadyPpm,
  stepPpm,
  targetParticles,
  type RoomStep,
} from './model';
import { Cloud } from './particles';
import { depthScale, insideRect, layoutRoom, mouthOf, project } from './room';

const base: RoomStep = { dt: 0.05, people: 2, breath: 0, windowOpen: 0, plant: false };
const run = (ppm: number, s: Partial<RoomStep>, seconds: number) => {
  let c = ppm;
  for (let t = 0; t < seconds; t += 0.05) c = stepPpm(c, { ...base, ...s });
  return c;
};

describe('room CO2', () => {
  it('settles at believable levels for a closed room', () => {
    expect(steadyPpm(1, 0, false)).toBeGreaterThan(1000);
    expect(steadyPpm(1, 0, false)).toBeLessThan(1400);
    expect(steadyPpm(2, 0, false)).toBeGreaterThan(1800);
    expect(steadyPpm(6, 0, false)).toBeGreaterThan(4000);
  });

  it('an open window keeps it close to outdoor air', () => {
    expect(steadyPpm(2, 1, false)).toBeLessThan(600);
    expect(steadyPpm(0, 1, false)).toBeCloseTo(OUTDOOR_PPM, 5);
    expect(airChanges(1)).toBeGreaterThan(airChanges(0) * 10);
  });

  it('builds up with people breathing, faster with more people', () => {
    const two = run(600, {}, 20);
    const six = run(600, { people: 6 }, 20);
    expect(two).toBeGreaterThan(900);
    expect(six).toBeGreaterThan(two + 500);
  });

  it('breathing hard adds more on top', () => {
    expect(run(600, { breath: 1 }, 6)).toBeGreaterThan(run(600, {}, 6) + 250);
  });

  it('opening the window clears a stuffy room in seconds', () => {
    const open = run(2200, { windowOpen: 1 }, 10);
    const shut = run(2200, {}, 10);
    expect(open).toBeLessThan(700);
    expect(shut).toBeGreaterThan(1800);
  });

  it('a plant helps, but only a little', () => {
    const withPlant = steadyPpm(2, 0, true);
    const without = steadyPpm(2, 0, false);
    expect(withPlant).toBeLessThan(without);
    expect(without - withPlant).toBeLessThan(60);
  });

  it('is frame-rate independent and never drops below outdoor air', () => {
    let a = 800;
    let b = 800;
    for (let i = 0; i < 100; i++) a = stepPpm(a, { ...base, dt: 0.01 });
    b = stepPpm(b, { ...base, dt: 1 });
    expect(a).toBeCloseTo(b, 6);
    expect(run(430, { people: 0, windowOpen: 1, plant: true }, 30)).toBeGreaterThanOrEqual(OUTDOOR_PPM - 20);
  });

  it('follows a live sensor reading', () => {
    let c = 600;
    for (let i = 0; i < 60; i++) c = followSensor(c, 1500, 0.05);
    expect(c).toBeGreaterThan(1400);
    expect(followSensor(900, NaN, 0.05)).toBe(900);
    expect(followSensor(900, 0, 0.05)).toBe(900);
  });

  it('bands follow indoor air guidance', () => {
    expect(bandOf(450).id).toBe('good');
    expect(bandOf(950).id).toBe('fair');
    expect(bandOf(1500).id).toBe('poor');
    expect(bandOf(2400).id).toBe('bad');
  });

  it('maps ppm to a clamped haze level', () => {
    expect(ppmToLevel(OUTDOOR_PPM)).toBe(0);
    expect(ppmToLevel(5000)).toBe(1);
    expect(ppmToLevel(NaN)).toBe(0);
    expect(ppmToLevel(1500)).toBeGreaterThan(0.4);
    expect(ppmToLevel(1500)).toBeLessThan(0.6);
  });

  it('people get drowsy only when the air is stale', () => {
    expect(drowsiness(900)).toBe(0);
    expect(drowsiness(3000)).toBe(1);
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
    expect(pickExit(1, true, 0.1)).toBe('leave');
    expect(pickExit(0, false, 0.5)).toBe('fade');
    const closed = Array.from({ length: 50 }, (_, i) => pickExit(0, true, i / 50));
    expect(closed).not.toContain('leave');
    expect(closed).toContain('absorb');
  });
});

describe('breath cloud layout', () => {
  const sizes: [number, number][] = [
    [390, 760],
    [1408, 800],
    [320, 500],
  ];
  for (const [w, h] of sizes) {
    it(`fits ${w}x${h}`, () => {
      const L = layoutRoom(w, h);
      expect(L.back.x).toBeGreaterThanOrEqual(0);
      expect(L.back.x + L.back.w).toBeLessThanOrEqual(w);
      expect(L.win.x).toBeGreaterThan(L.back.x);
      expect(L.win.x + L.win.w).toBeLessThan(L.back.x + L.back.w);
      expect(L.plant.base.x).toBeGreaterThan(0);
      for (let i = 0; i < L.seats.length; i++) {
        const m = mouthOf(L, i);
        expect(m.x).toBeGreaterThan(0);
        expect(m.x).toBeLessThan(w);
      }
      expect(insideRect(L.room, L.mouth.x, L.mouth.y)).toBe(true);
    });
  }

  it('farther things are drawn smaller and closer to the vanishing point', () => {
    const L = layoutRoom(1200, 800);
    expect(depthScale(L, 4)).toBeLessThan(depthScale(L, 1));
    const near = project(L, 0, 0, 0);
    const far = project(L, 0, 0, 4);
    expect(Math.abs(far.x - L.vp.x)).toBeLessThan(Math.abs(near.x - L.vp.x));
  });
});

describe('breath cloud particles', () => {
  const L = layoutRoom(900, 700);
  const leaves = [{ x: L.plant.base.x, y: L.plant.base.y - L.plant.r }];
  const mouths = [L.mouth];
  const drive = (c: Cloud, level: number, secs: number, extra: { windowOpen?: number } = {}) => {
    for (let t = 0; t < secs; t += 1 / 60)
      c.step({ dt: 1 / 60, time: t, level, breath: 0, windowOpen: 0, plant: true, layout: L, leaves, mouths, ...extra });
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
    drive(c, 0.02, 12, { windowOpen: 1 });
    expect(c.ps.length).toBeLessThan(40);
  });
});
