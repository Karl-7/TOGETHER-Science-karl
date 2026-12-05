import { describe, expect, it } from 'vitest';
import { CAN_FULL, DRY, WATERLOGGED, spillDeg } from './model';
import { BAND_HZ, EMPTY_BEEP, FILL_BEEP, canPicture, leafColour, plantFeedback, plantLights, plantScreen, showCan, soilColour, sunRing } from './feedback';

const base = { m: 0.5, turgor: 1, parched: 0, yellow: 0, sun: 0.5, tiltDeg: 0, canLevel: CAN_FULL, landed: 0, lastBand: 'good' as const, lastCan: 1 };
const on = (c: number[]) => c.some((x) => x > 0);

describe('thirsty plant on the board', () => {
  it('stands the plant up green when full of water and droops it when wilted', () => {
    const up = plantLights(1, 0, 0).map(on);
    const down = plantLights(0, 0, 0).map(on);
    expect(up).toEqual([true, false, true, false, true, false, false, true, false]);
    expect(down).toEqual([false, true, false, true, true, true, true, false, true]);
    const g = plantLights(1, 0, 0)[0]!;
    expect(g[1]).toBeGreaterThan(g[0]);
  });
  it('the leaves brown as they parch and yellow in waterlogged soil', () => {
    const green = leafColour(0, 0);
    const brown = leafColour(1, 0);
    const yellow = leafColour(0, 1);
    expect(brown[1]).toBeLessThan(green[1]);
    expect(yellow[0]).toBeGreaterThan(green[0]);
  });
  it('a drip sound per drop on the soil', () => {
    expect(plantFeedback({ ...base, landed: 3 }).sounds).toEqual([{ effect: 'drip' }, { effect: 'drip' }, { effect: 'drip' }]);
    expect(plantFeedback({ ...base, landed: 0 }).sounds).toEqual([]);
  });
  it('beeps up into good soil and down out of it, a low note when the can runs dry, a bright one when filled', () => {
    expect(plantFeedback({ ...base, m: DRY + 0.01, lastBand: 'dry' }).beep).toEqual({ f: BAND_HZ.good, ms: 110 });
    expect(plantFeedback({ ...base, m: WATERLOGGED + 0.01 }).beep?.f).toBe(BAND_HZ.waterlogged);
    expect(plantFeedback({ ...base, lastBand: undefined }).beep).toBeUndefined();
    expect(plantFeedback(base).beep).toBeUndefined();
    expect(plantFeedback({ ...base, canLevel: 0, lastCan: 0.01 }).beep).toEqual(EMPTY_BEEP);
    expect(plantFeedback({ ...base, canLevel: 0, lastCan: 0 }).beep).toBeUndefined();
    expect(plantFeedback({ ...base, event: FILL_BEEP }).beep).toEqual(FILL_BEEP);
    expect(BAND_HZ.good).toBeGreaterThan(BAND_HZ.dry);
  });
  it('the ring is the sun, dark at night', () => {
    expect(sunRing(0)).toEqual([0, 0, 0]);
    expect(sunRing(1)[0]).toBe(255);
  });
  it('the screen shows the soil moisture, its band and the sun, or asks for button 2 when the can is empty', () => {
    const sc = plantScreen(0.42, 0.75, 1);
    expect(sc).toMatchObject({ title: 'Soil moisture', big: '42%', note: 'Good sun 75%', level: 0.42 });
    expect(plantScreen(0.42, 0.75, 0).note).toBe('Can empty: button 2');
    for (const m of [0, 0.5, 1]) for (const sun of [0, 1]) {
      const s = plantScreen(m, sun, 1);
      expect(s.title.length).toBeLessThanOrEqual(20);
      expect(s.big.length).toBeLessThanOrEqual(10);
      expect(s.note.length).toBeLessThanOrEqual(20);
    }
  });
  it('while the board tips the can, the screen shows it: water left, soil level, a stream only while there is water', () => {
    expect(showCan(0, CAN_FULL)).toBe(false);
    expect(showCan(spillDeg(0.6) / 2, 0.6)).toBe(true);
    expect(plantFeedback(base).picture).toBeNull();
    const p = plantFeedback({ ...base, tiltDeg: 80, canLevel: 0.6 }).picture!;
    expect(p.kind).toBe('V');
    expect(p.fields).toMatchObject({ m: 'r', hl: 0.6, hm: 'liquid', sg: true, bl: 0.5 });
    expect(p.lines![0]).toEqual({ kind: 'u', text: 'water' });
    expect(canPicture(0.3, 0).fields.sg).toBe(false);
    expect(soilColour(1)[0]).toBeLessThan(soilColour(0)[0]); // wet soil is darker
  });
});
