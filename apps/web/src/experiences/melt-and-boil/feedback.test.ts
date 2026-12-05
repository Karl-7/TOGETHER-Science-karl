import { describe, expect, it } from 'vitest';
import { PLATE_MAX, PLATE_MIN, T_BOIL, T_ROOM, T_START, enthalpyOf, newSample, type Sample } from './model';
import { PHASE_HZ, fill, heaterRing, meltFeedback, meltLights, meltScreen, thermoColour, thermoLevel } from './feedback';

const water = (T: number, mass = 200): Sample => ({ ...newSample(), h: enthalpyOf(T), mass });
const lit = (c: number[]) => c.some((x) => x > 0);
const base = { state: 'water' as const, lastPhase: 'liquid' as const, setpoint: T_ROOM, stir: 0, bubbles: 0, time: 0 };

describe('melt and boil on the board', () => {
  it('the thermometer fills from the coldest ice to boiling and turns from blue to red', () => {
    expect(thermoLevel(T_START)).toBe(0);
    expect(thermoLevel(T_BOIL)).toBe(1);
    const cold = thermoColour(T_START);
    const hot = thermoColour(T_BOIL);
    expect(cold[2]).toBeGreaterThan(cold[0]);
    expect(hot[0]).toBeGreaterThan(hot[2]);
  });
  it('a bar graph lights the bottom row first', () => {
    const g = fill(1 / 3, [255, 0, 0]);
    expect(g.slice(6).every(lit)).toBe(true);
    expect(g.slice(0, 6).some(lit)).toBe(false);
  });
  it('warm water lights the thermometer; ice shows the ice left from the top', () => {
    const warm = meltLights(water(50), 0, 0);
    expect(lit(warm[6]!)).toBe(true); // bottom left
    expect(lit(warm[0]!)).toBe(false); // top left: 50 °C is about half way
    const ice = meltLights(newSample(), 0, 0);
    expect(ice.every((c) => c[2] > 200)).toBe(true); // all ice, pale blue-white
    const half: Sample = { ...newSample(), h: enthalpyOf(0, 0.5) };
    const g = meltLights(half, 0, 0);
    expect(g[0]![2]).toBeGreaterThan(g[8]![2]); // ice at the top brighter than the water below
  });
  it('boiling puts white bubbles in every column that rise with time', () => {
    const still = meltLights(water(T_BOIL), 0, 0);
    const a = meltLights(water(T_BOIL), 1, 0);
    const b = meltLights(water(T_BOIL), 1, 0.1);
    expect(a.filter((c) => c[1] > 200 && c[2] > 200).length).toBe(3);
    expect(still.filter((c) => c[1] > 200 && c[2] > 200).length).toBe(0);
    expect(b).not.toEqual(a);
  });
  it('the ring is red with the heater and blue with the chiller, dark when off', () => {
    expect(heaterRing(T_ROOM)).toEqual([0, 0, 0]);
    expect(heaterRing(PLATE_MAX)[0]).toBe(255);
    expect(heaterRing(PLATE_MIN)[2]).toBe(255);
  });
  it('beeps once at a change of phase, a higher note the more energy, and never on the first frame', () => {
    expect(meltFeedback({ ...base, s: water(T_BOIL), state: 'boiling', lastPhase: 'liquid' }).beep).toEqual({ f: PHASE_HZ.boiling, ms: 120 });
    expect(meltFeedback({ ...base, s: water(T_BOIL), state: 'boiling', lastPhase: 'boiling' }).beep).toBeUndefined();
    expect(meltFeedback({ ...base, s: water(T_BOIL), state: 'boiling', lastPhase: undefined }).beep).toBeUndefined();
    expect(PHASE_HZ.solid).toBeLessThan(PHASE_HZ.melting);
    expect(PHASE_HZ.liquid).toBeLessThan(PHASE_HZ.boiling);
  });
  it('bubbles on the speaker as strongly as it bubbles, and only then', () => {
    expect(meltFeedback({ ...base, s: water(T_BOIL), bubbles: 1 }).sounds).toEqual([{ effect: 'bubble', level: 1 }]);
    expect(meltFeedback({ ...base, s: water(T_BOIL), bubbles: 0.3 }).sounds).toEqual([{ effect: 'bubble', level: 0.3 }]);
    expect(meltFeedback({ ...base, s: water(40), bubbles: 0 }).sounds).toEqual([]);
  });
  it('the screen shows the state, the temperature and the plate, within the board line lengths', () => {
    const sc = meltScreen(water(37.25), 'water', PLATE_MIN, 1);
    expect(sc).toMatchObject({ title: 'Water', big: '37.3 C' });
    expect(sc.note).toBe('Plate -30C stir 100%');
    expect(sc.title.length).toBeLessThanOrEqual(20);
    expect(sc.big.length).toBeLessThanOrEqual(10);
    expect(sc.note.length).toBeLessThanOrEqual(20);
    expect(meltScreen(newSample(), 'ice', T_ROOM, 0).big).toBe('-12.0 C');
  });
});
