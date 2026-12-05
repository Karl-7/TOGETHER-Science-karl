import { describe, expect, it } from 'vitest';
import {
  BEAKER_H,
  H_BOIL,
  MASS0,
  MASS_MIN,
  PLATE_MAX,
  PLATE_MIN,
  T_ROOM,
  T_START,
  Trace,
  contents,
  enthalpyOf,
  iceOf,
  newSample,
  nucleation,
  plateFromNormalized,
  plateFromSensor,
  stateOf,
  step,
  tempOf,
  type Sample,
} from './model';

/** Run for `seconds` of wall-clock time at `setpoint`, recording temperature every 0.05 s. */
function run(setpoint: number, seconds: number, s: Sample = newSample(), log?: number[]) {
  for (let t = 0; t < seconds; t += 0.05) {
    step(s, setpoint, 0.05);
    log?.push(tempOf(s.h));
  }
  return s;
}

describe('heating curve', () => {
  it('starts as solid ice below freezing', () => {
    const s = newSample();
    expect(tempOf(s.h)).toBeCloseTo(T_START, 5);
    expect(iceOf(s.h)).toBe(1);
    expect(stateOf(s)).toBe('ice');
  });
  it('round-trips temperature and enthalpy', () => {
    for (const T of [-20, -1, 5, 50, 99]) expect(tempOf(enthalpyOf(T))).toBeCloseTo(T, 6);
    expect(tempOf(H_BOIL)).toBe(100);
  });
  it('holds at 0 °C while melting and at 100 °C while boiling', () => {
    const log: number[] = [];
    const s = run(PLATE_MAX, 60, newSample(), log);
    expect(log.filter((T) => T === 0).length).toBeGreaterThan(20);
    expect(log.filter((T) => T === 100).length).toBeGreaterThan(20);
    expect(stateOf(s)).toBe('boiling');
  });
  it('the temperature never rises while ice is left', () => {
    const s = newSample();
    for (let i = 0; i < 400; i++) {
      step(s, PLATE_MAX, 0.05);
      if (iceOf(s.h) > 0) expect(tempOf(s.h)).toBeLessThanOrEqual(0);
    }
  });
  it('melts within seconds on full heat and boils within a minute', () => {
    const s = newSample();
    let melted = -1;
    let boiled = -1;
    for (let t = 0; t < 60 && boiled < 0; t += 0.05) {
      step(s, PLATE_MAX, 0.05);
      if (melted < 0 && iceOf(s.h) === 0) melted = t;
      if (stateOf(s) === 'boiling') boiled = t;
    }
    expect(melted).toBeGreaterThan(2);
    expect(melted).toBeLessThan(20);
    expect(boiled).toBeGreaterThan(melted);
    expect(boiled).toBeLessThan(45);
  });
  it('boiling sends water off as steam, down to a floor', () => {
    const s = run(PLATE_MAX, 200);
    expect(s.mass).toBeLessThan(MASS0);
    expect(s.mass).toBeGreaterThanOrEqual(MASS_MIN);
    expect(s.steam).toBeGreaterThan(0);
  });
  it('cools back towards the room when the plate is turned down', () => {
    const s = run(PLATE_MAX, 40);
    run(T_ROOM, 120, s);
    expect(tempOf(s.h)).toBeLessThan(40);
    expect(tempOf(s.h)).toBeGreaterThan(T_ROOM - 0.5);
    expect(s.flow).toBeLessThanOrEqual(0.5);
  });
  it('freezes again on a cold plate, holding at 0 °C on the way', () => {
    const s = run(60, 45);
    expect(iceOf(s.h)).toBe(0);
    const log: number[] = [];
    run(PLATE_MIN, 180, s, log);
    expect(log.some((T) => T === 0)).toBe(true);
    expect(iceOf(s.h)).toBeGreaterThan(0);
  });
  it('labels melting and freezing by the direction of heat flow', () => {
    const s = newSample();
    s.h = 100;
    s.flow = 50;
    expect(stateOf(s)).toBe('melting');
    s.flow = -50;
    expect(stateOf(s)).toBe('freezing');
  });
  it('bubbles nucleate on a hot floor before the boil, not in cold water', () => {
    const s = newSample();
    s.h = enthalpyOf(85);
    s.plate = 250;
    expect(nucleation(s)).toBeGreaterThan(0);
    s.h = enthalpyOf(30);
    expect(nucleation(s)).toBe(0);
  });
});

describe('inputs', () => {
  it('maps a warm hand on the sensor from room temperature to full heat', () => {
    expect(plateFromSensor(20)).toBe(T_ROOM);
    expect(plateFromSensor(36)).toBe(PLATE_MAX);
    expect(plateFromSensor(27.5)).toBeGreaterThan(T_ROOM);
    expect(plateFromNormalized(0)).toBe(PLATE_MIN);
    expect(plateFromNormalized(1)).toBe(PLATE_MAX);
  });
});

describe('beaker contents', () => {
  it('a fresh block sits on the floor in an empty beaker', () => {
    const c = contents(newSample());
    expect(c.level).toBe(0);
    expect(c.floating).toBe(false);
    expect(c.side).toBeGreaterThan(5);
  });
  it('ice floats once there is enough melt water, and the water fits in the glass', () => {
    const s = newSample();
    s.h = 250;
    const c = contents(s);
    expect(c.floating).toBe(true);
    expect(c.level).toBeLessThan(BEAKER_H);
    s.h = 400;
    expect(contents(s).side).toBe(0);
    expect(contents(s).level).toBeGreaterThan(3);
  });
});

describe('trace', () => {
  it('keeps the newest points in order', () => {
    const t = new Trace(4);
    for (let i = 0; i < 6; i++) t.push(i, i * 10);
    expect(t.n).toBe(4);
    expect(t.at(0)).toEqual([2, 20]);
    expect(t.at(3)).toEqual([5, 50]);
  });
});
