// Choosing a reagent with one button, and the row of reagents along the bottom of the picture, as the chemistry
// experiments use them (pour-3d, titration-3d).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NONE, ReagentPick, nextPick, stripLayout, type StripItem } from './reagentStrip';
import { ReagentStrip, fitFont } from './ReagentStrip';
import { REAGENTS as POUR } from '../pour-3d/feedback';
import { REAGENTS as TITRATION } from '../titration-3d/feedback';
import { TITR_REAGENTS } from '../titration-3d/titrationLesson';
import { LIGHT_REAGENTS } from '../pour-3d/lightLesson';
import { titrationMessages } from '../titration-3d/messages';
import { lightMessages } from '../pour-3d/messages';

/** The most reagents any experiment that uses the row has. */
const MOST = Math.max(POUR.length, TITRATION.length);

describe('nextPick: one press steps one place right', () => {
  it('starts with nothing, steps right one at a time, and goes back to nothing after the last', () => {
    for (const n of [1, 2, 3, 7]) {
      const seen: number[] = [];
      let i = NONE;
      for (let k = 0; k < 2 * (n + 1); k++) seen.push((i = nextPick(i, n)));
      const lap = [...Array.from({ length: n }, (_, k) => k), NONE];
      expect(seen).toEqual([...lap, ...lap]);
    }
  });
  it('chooses nothing when there is nothing to choose, and steps on from a choice out of range', () => {
    expect(nextPick(NONE, 0)).toBe(NONE);
    expect(nextPick(5, 3)).toBe(0);
    expect(nextPick(Number.NaN, 3)).toBe(0);
  });
});

describe('ReagentPick: button 1 alone', () => {
  it('starts empty, steps once per press however long it is held, and wraps back to empty', () => {
    const p = new ReagentPick(2);
    expect(p.index).toBe(NONE);
    expect(p.chosen).toBe(false);
    const frames = [false, true, true, true, false, false, true, false, true, false];
    const after = frames.map((down) => (p.button(down), p.index));
    expect(after).toEqual([NONE, 0, 0, 0, 0, 0, 1, 1, NONE, NONE]);
  });
  it('takes a tap on a reagent directly, and nothing for a tap outside the row', () => {
    const p = new ReagentPick(3);
    p.choose(2);
    expect(p.index).toBe(2);
    p.button(true);
    expect(p.index).toBe(NONE);
    p.choose(7);
    expect(p.index).toBe(NONE);
  });
  it('holds the reagents of each lesson, in the order its steps use them', () => {
    expect(TITRATION.map((r) => r.id)).toEqual([...TITR_REAGENTS]);
    expect(POUR.map((r) => r.id)).toEqual([...LIGHT_REAGENTS]);
    for (const list of [POUR, TITRATION]) expect(list.length).toBeGreaterThan(1);
  });
  it('is what pour-3d and titration-3d choose with: each has its reagents, the strip starts empty', () => {
    for (const list of [POUR, TITRATION]) {
      expect(list.length).toBeGreaterThan(0);
      const p = new ReagentPick(list.length);
      p.button(true);
      expect(p.index).toBe(0);
    }
  });
});

describe('stripLayout: the row along the bottom of the picture', () => {
  it.each([
    ['a phone held upright', 360, 640],
    ['a laptop', 1280, 760],
    ['a wide screen', 1920, 900],
    ['a short wide strip', 900, 300],
  ])('puts every reagent on one row inside the width of %s, at its bottom', (_name, W, H) => {
    // The experiments' own largest count, and more, so the row holds for experiments yet to come.
    for (const n of [...new Set([MOST, 1, 2, 3, 5, 8])]) {
      const L = stripLayout(W, H, n);
      expect(L.slots).toHaveLength(n);
      for (const [i, s] of L.slots.entries()) {
        expect(s.y).toBe(L.slots[0]!.y); // one row
        expect(s.w).toBeGreaterThan(s.h); // wider than tall: room for the name
        expect(s.h).toBeGreaterThan(0);
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x + s.w).toBeLessThanOrEqual(W + 1e-9);
        if (i > 0) expect(s.x).toBeGreaterThan(L.slots[i - 1]!.x + L.slots[i - 1]!.w); // left to right, apart
        expect(s.y).toBeGreaterThan(L.top);
        expect(s.y + s.h).toBeLessThan(H);
      }
      // centred, and a band at the bottom, not the picture
      const first = L.slots[0]!;
      const last = L.slots[n - 1]!;
      expect(first.x).toBeCloseTo(W - (last.x + last.w), 6);
      expect(L.top).toBeGreaterThan(H * 0.75);
      expect(L.font).toBeGreaterThan(0);
    }
  });
});

describe('ReagentStrip', () => {
  it('shows every reagent with its colour, and marks only the chosen one', () => {
    const items: StripItem[] = [...TITRATION.map((r) => ({ name: titrationMessages.en[r.key], color: r.color })), ...POUR.map((r) => ({ name: lightMessages.en[r.key], color: r.color }))];
    const none = renderToStaticMarkup(<ReagentStrip items={items} selected={NONE} onPick={() => {}} label="Reagents" />);
    for (const it of items) expect(none).toContain(it.name);
    expect(none).not.toContain('aria-pressed="true"');
    const one = renderToStaticMarkup(<ReagentStrip items={items} selected={1} onPick={() => {}} label="Reagents" />);
    expect(one.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(one.indexOf('aria-pressed="true"')).toBeGreaterThan(one.indexOf(items[0]!.name));
  });
});

describe('fitFont: the names fit their slots', () => {
  it('keeps the row\'s size when the words fit, and shrinks it for a long word in a narrow slot', () => {
    const short = [{ name: 'HCl', color: '#fff' }];
    const long = [{ name: 'Phenolphthalein', color: '#fff' }];
    expect(fitFont(18, 300, short)).toBe(18);
    const f = fitFont(18, 120, long);
    expect(f).toBeLessThan(18);
    expect(f * (15 * 0.6 + 3.5)).toBeLessThanOrEqual(120 + 1e-9);
  });
  it('shrinks a long name of short words until it fits two lines', () => {
    const many = [{ name: 'Sodium hydroxide solution', color: '#fff' }];
    const f = fitFont(18, 120, many);
    expect(f).toBeLessThan(fitFont(18, 120, [{ name: 'hydroxide', color: '#fff' }]));
    expect(f * (25 * 0.6 + 2 * 3.5)).toBeLessThanOrEqual(2 * 120 + 1e-9);
  });
});
