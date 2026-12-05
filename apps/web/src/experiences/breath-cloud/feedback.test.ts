import { describe, expect, it } from 'vitest';
import { ALERT_EVERY, ALERT_PPM, alertBeep, co2Lights, co2Screen, handBreath, nextPeople, scaleColour, ventilation } from './feedback';
import { MAX_PEOPLE, bandOf } from './model';

describe('hands to room', () => {
  it('breath is hardest right at the sensor and nothing when the hand is away', () => {
    expect(handBreath(0)).toBe(1);
    expect(handBreath(1)).toBe(0);
    expect(handBreath(0.3)).toBeGreaterThan(handBreath(0.6));
  });

  it('the knob opens the room from where it sat, shaking fans it open, all clamped', () => {
    expect(ventilation(0.5, 0)).toBe(0);
    expect(ventilation(0.25, 0)).toBe(0);
    expect(ventilation(1, 0)).toBe(1);
    expect(ventilation(0.5, 1)).toBeGreaterThan(0);
    expect(ventilation(1, 1)).toBe(1);
  });

  it('button 1 adds a person and wraps after the room is full', () => {
    expect(nextPeople(2)).toBe(3);
    expect(nextPeople(MAX_PEOPLE)).toBe(1);
  });
});

describe('board feedback', () => {
  it('the warning starts where the model turns "fair" air into "poor" air', () => {
    expect(bandOf(ALERT_PPM - 1).id).toBe('fair');
    expect(bandOf(ALERT_PPM).id).toBe('poor');
  });

  it('beeps on crossing the line and then every few seconds, higher when worse, never below', () => {
    expect(alertBeep(ALERT_PPM - 50, false, 99).beep).toBeNull();
    const cross = alertBeep(ALERT_PPM + 10, false, 0);
    expect(cross.beep).not.toBeNull();
    expect(cross.above).toBe(true);
    expect(alertBeep(ALERT_PPM + 10, true, 1).beep).toBeNull();
    expect(alertBeep(ALERT_PPM + 10, true, ALERT_EVERY).beep).not.toBeNull();
    expect(alertBeep(2500, false, 0).beep!.f).toBeGreaterThan(cross.beep!.f);
  });

  it('the lights are a gauge: fresh air is dark, the bottom row fills first green, full is red at the top', () => {
    const lit = (l: number[][]) => l.filter((c) => c[0]! + c[1]! > 0).length;
    expect(lit(co2Lights(420))).toBe(0);
    expect(lit(co2Lights(900))).toBeLessThan(lit(co2Lights(1800)));
    const some = co2Lights(900);
    expect(some[6]![1]!).toBeGreaterThan(some[6]![0]!); // bottom-left is green
    expect(some[0]).toEqual([0, 0, 0]); // top-left not yet
    const full = co2Lights(5000);
    expect(full[0]![0]!).toBeGreaterThan(full[0]![1]!); // top is red
    expect(scaleColour(0)).toEqual([0, 255, 0]);
    expect(scaleColour(8)).toEqual([255, 0, 0]);
  });

  it('the screen shows ppm, the band and the head-count within the board limits', () => {
    const s = co2Screen(1503, 2);
    expect(s.big).toBe('1505 ppm');
    expect(s.note).toBe('Poor, 2 people');
    expect(co2Screen(900, 1).note).toBe('Fair, 1 person');
    for (const x of [co2Screen(420, 1), co2Screen(9000, MAX_PEOPLE)]) {
      expect(x.title.length).toBeLessThanOrEqual(20);
      expect(x.big.length).toBeLessThanOrEqual(10);
      expect(x.note.length).toBeLessThanOrEqual(20);
    }
  });
});
