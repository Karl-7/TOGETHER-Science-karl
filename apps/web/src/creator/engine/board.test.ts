import { describe, expect, it } from 'vitest';
import { EXAMPLE_LABS, type LabSpec } from '../spec';
import { buildModel } from './model';
import { fillLights, labBoardFeedback, resolveBoard, rgbOf } from './board';

const lab = (over: Partial<LabSpec> = {}): LabSpec => ({ ...EXAMPLE_LABS[0]!, ...over });
const scopeOf = (spec: LabSpec, input: number, t = 0) => buildModel(spec).evaluate(input, {}, t);
const lit = (lights: unknown) => (lights as number[][]).map((c) => (c[0]! + c[1]! + c[2]! > 0 ? 1 : 0));

describe('fillLights', () => {
  it('fills bottom row first, left to right, with a partial light at the edge', () => {
    expect(lit(fillLights(0, [255, 0, 0]))).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(lit(fillLights(1 / 3, [255, 0, 0]))).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1]);
    expect(lit(fillLights(1, [255, 0, 0]))).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
    const half = fillLights(0.5, [200, 100, 0]); // 4.5 of 9 lights: the fifth (middle row, centre) at half
    expect(half[4]).toEqual([100, 50, 0]);
    expect(half[3]).toEqual([200, 100, 0]);
    expect(half[5]).toEqual([0, 0, 0]);
  });
  it('clamps levels outside 0..1', () => {
    expect(fillLights(-2, [1, 1, 1])).toEqual(fillLights(0, [1, 1, 1]));
    expect(fillLights(7, [1, 1, 1])).toEqual(fillLights(1, [1, 1, 1]));
    expect(fillLights(NaN, [1, 1, 1])).toEqual(fillLights(0, [1, 1, 1]));
  });
});

describe('rgbOf', () => {
  it('reads hex and palette names', () => {
    expect(rgbOf('#ff8000')).toEqual([255, 128, 0]);
    expect(rgbOf('#f80')).toEqual([255, 136, 0]);
    expect(rgbOf('red')).toEqual([0xe5, 0x48, 0x4d]);
  });
});

describe('default board feedback (no board section)', () => {
  const spec = lab({ board: undefined });
  const { min, max } = spec.input;

  it('fills the lights with the input position in its range, in the first scene colour', () => {
    const fb = labBoardFeedback(buildModel(spec));
    const first = spec.scene.objects.find((o) => 'color' in o) as { color: string };
    const rgb = rgbOf(first.color);
    expect(fb(scopeOf(spec, min)).lights).toEqual(fillLights(0, rgb));
    expect(fb(scopeOf(spec, max)).lights).toEqual(fillLights(1, rgb));
    expect(fb(scopeOf(spec, min + (max - min) / 3)).lights).toEqual(fillLights(1 / 3, rgb));
  });

  it('shows the lab title and the first readout, within the screen lengths, and stays silent', () => {
    const model = buildModel(spec);
    const fb = labBoardFeedback(model)(scopeOf(spec, (min + max) / 2));
    expect(fb.screen?.title).toBe(spec.title.slice(0, 20));
    expect(fb.screen!.big.length).toBeLessThanOrEqual(10);
    expect(fb.screen!.note!.length).toBeLessThanOrEqual(20);
    expect(fb.screen!.big.startsWith(model.readouts[0]!.f(scopeOf(spec, (min + max) / 2)).toFixed(model.readouts[0]!.digits))).toBe(true);
    expect(fb.tone).toBe(null);
    expect(fb.beep).toBe(undefined);
  });
});

describe('a lab board section', () => {
  const spec = lab({
    board: { lights: { level: 'input / 100', color: '#00ff00' }, tone: 'input * 10', beepWhen: 'input > 50', screen: { title: 'My board', readout: 1 } },
  });

  it('maps lights, tone and screen from the expressions', () => {
    const model = buildModel(spec);
    const fb = labBoardFeedback(model)(scopeOf(spec, 30));
    expect(fb.lights).toEqual(fillLights(0.3, [0, 255, 0]));
    expect(fb.tone).toEqual({ f: 300, vol: expect.any(Number) });
    expect(fb.screen?.title).toBe('My board');
    expect(fb.screen?.note).toContain(model.readouts[1]!.label.slice(0, 10));
    expect(fb.screen?.level).toBeCloseTo(0.3);
  });

  it('a tone outside human hearing is silent', () => {
    const fb = labBoardFeedback(buildModel(spec));
    expect(fb(scopeOf(spec, 0)).tone).toBe(null);
    expect(fb(scopeOf(spec, 1)).tone).toBe(null); // 10 Hz
  });

  it('beeps once each time beepWhen turns true, never on the first frame', () => {
    const fb = labBoardFeedback(buildModel(spec));
    const beeps = [60, 60, 40, 60, 70, 40, 40, 80].map((x) => !!fb(scopeOf(spec, x)).beep);
    expect(beeps).toEqual([false, false, false, true, false, false, false, true]);
  });

  it('plays a once-sound each time its when turns true, never on the first frame, at its level and size', () => {
    const s = lab({ board: { sounds: [{ effect: 'thud', when: 'input > 50', level: 'input / 100', size: '2' }] } });
    const fb = labBoardFeedback(buildModel(s));
    const got = [60, 60, 40, 60, 70, 40, 80].map((x) => fb(scopeOf(s, x)).sounds);
    expect(got.map((x) => (x ? x.length : 0))).toEqual([0, 0, 0, 1, 0, 0, 1]);
    expect(got[3]).toEqual([{ effect: 'thud', level: 0.6, size: 1 }]);
  });

  it('a level sound sounds at its level, while its when is true, and not at level 0', () => {
    const s = lab({ board: { sounds: [{ effect: 'pour', level: 'input > 20 ? input / 100 : 0', when: 'input < 50' }, { effect: 'flame', level: 'input / 50' }] } });
    const fb = labBoardFeedback(buildModel(s));
    expect(fb(scopeOf(s, 30)).sounds).toEqual([
      { effect: 'pour', level: 0.3, size: 0.5 },
      { effect: 'flame', level: 0.6, size: 0.5 },
    ]);
    expect(fb(scopeOf(s, 55)).sounds).toEqual([{ effect: 'flame', level: 1, size: 0.5 }]);
    expect(fb(scopeOf(s, 10)).sounds).toEqual([{ effect: 'flame', level: 0.2, size: 0.5 }]);
  });

  it('parts left out keep their defaults', () => {
    const r = resolveBoard(buildModel(lab({ board: { tone: '440' } })));
    expect(r.title).toBe(EXAMPLE_LABS[0]!.title.slice(0, 20));
    expect(r.readout).toBe(0);
    expect(r.beepWhen).toBe(null);
    expect(r.sounds).toEqual([]);
    expect(r.level({ input: EXAMPLE_LABS[0]!.input.max })).toBe(1);
  });
});

describe('the vessel picture', () => {
  const spec = lab({ board: { vessel: { level: 'input / 100', color: '#0080ff', label: 'Water in the tank' } } });

  it('draws a beaker filled to the level, in the colour, that the board tips but does not pour', () => {
    const fb = labBoardFeedback(buildModel(spec))(scopeOf(spec, 40));
    expect(fb.picture?.kind).toBe('V');
    expect(fb.picture?.fields).toMatchObject({ m: 'r', hl: 0.4, hc: [0, 128, 255], hm: 'liquid', sg: false });
    expect(fb.picture?.lines?.[0]).toEqual({ kind: 'u', text: 'Water in the tank' });
    expect(fb.picture?.lines?.[1]?.text).toContain(fb.screen!.big);
    expect(fb.picture!.lines!.every((l) => l.text.length <= 26)).toBe(true);
    expect(fb.screen?.title).toBeTruthy(); // the text stays as the fallback
  });

  it('clamps the level and labels the beaker with the title when it has no label', () => {
    const s2 = lab({ board: { vessel: { level: 'input' } } });
    const fb = labBoardFeedback(buildModel(s2))(scopeOf(s2, 50));
    expect(fb.picture?.fields.hl).toBe(1);
    expect(fb.picture?.lines?.[0]?.text).toBe(EXAMPLE_LABS[0]!.title.slice(0, 26));
  });

  it('is absent without a vessel', () => {
    expect(labBoardFeedback(buildModel(lab()))(scopeOf(lab(), 10)).picture).toBe(undefined);
  });

  it('turns into a picture token the board accepts', async () => {
    const { fxError } = await import('@together/runtime');
    const { FrameWriter, screenTokens } = await import('../../experiences/_handson/host/frame');
    const { frameOf } = await import('../../experiences/_handson/board/useBoard');
    const O = frameOf(labBoardFeedback(buildModel(spec))(scopeOf(spec, 40)));
    const l = new FrameWriter().build(O, 1, screenTokens(O), false, () => {});
    expect(fxError(l)).toBeUndefined();
    expect(l).toMatch(/(^|;)gV,m=r,/);
  });
});
