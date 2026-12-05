// Every lab experiment ticks on the simulator and draws its whole scene without an error: the lab's own check
// (tests/test_lab.py, every scene draws cleanly while everything moves) run on the engine as this app loads it. Every
// line the page would send the board passes the firmware grammar, and the board screen's copy draws it.
import { describe, expect, it } from 'vitest';
import { BOARD_SOUNDS } from '@together/protocol';
import { fxError } from '@together/runtime';
import { LabBoardScreen, LabEngine, LabScenes, SCENE_H, SCENE_W, type LabOut } from './lab';
import { FrameWriter, screenTokens } from '../host/frame';
import { CATALOG, PRESETS, planWantsZones } from '../presets';
import { BoardLink } from '../host/board';
import { SLIDERS, newSim, press, rawInputs, release, type SliderId } from '../host/inputs';

/** A 2D context that draws nothing and keeps the text it was asked to write. */
function fakeContext(texts: string[]): CanvasRenderingContext2D {
  const state: Record<string | symbol, unknown> = { canvas: { width: SCENE_W, height: SCENE_H } };
  const gradient = { addColorStop() {} };
  return new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'fillText' || k === 'strokeText') return (s: unknown) => texts.push(String(s));
      if (k === 'measureText') return (s: unknown) => ({ width: String(s).length * 7 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => gradient;
      return () => undefined;
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const FPS = 30;
const SECONDS = 8;
/** Every sound effect the presets asked for, by name. */
const heard = new Set<string>();

describe('the lab engine as the app loads it', () => {
  it('every effect in the catalogue asks for a scene that has a drawer', () => {
    const missing = CATALOG.effects
      .map((e) => {
        const eng = LabEngine.create(CATALOG);
        eng.load({ effects: [{ effect: e.id }] });
        return [e.id, eng.tick(rawInputs(new BoardLink({ restartTiming() {}, forgetOutputs() {}, notice() {}, changed() {} }), newSim(), 0, false, null), 0).scene?.kind] as const;
      })
      .filter(([, kind]) => !kind || !(kind in LabScenes.kinds));
    expect(CATALOG.effects.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it.each(PRESETS.map((p) => [p.id, p] as const))('%s ticks and draws on the simulator while every control moves', (_id, plan) => {
    const eng = LabEngine.create(CATALOG);
    eng.load(plan);
    const board = new BoardLink({ restartTiming() {}, forgetOutputs() {}, notice() {}, changed() {} });
    const sim = newSim();
    const wantZones = planWantsZones(plan);
    const ids = Object.keys(SLIDERS) as SliderId[];
    const errors = new Set<string>();
    const texts: string[] = [];
    const bad: string[] = [];
    const writer = new FrameWriter();
    const screen = new LabBoardScreen.Mock();
    const lines: string[] = [];
    for (let k = 0; k < SECONDS * FPS; k++) {
      const now = k / FPS;
      // The simulator's hands: each slider sweeps its whole range, the knob climbs and falls, the buttons are pressed
      // in turn, the board is shaken, dropped, swung and tipped to pour.
      ids.forEach((id, j) => {
        const s = SLIDERS[id];
        sim.slider[id] = s.min + ((s.max - s.min) * (1 + Math.sin(now * (1 + j / 2)))) / 2;
      });
      sim.knob = Math.round(10 * Math.sin(now / 2));
      ([0, 1, 2] as const).forEach((i) => ((k + 10 * i) % 30 < 5 ? press(sim, i) : release(sim, i)));
      sim.shaking = k % 90 < 10;
      if (k % 120 === 60) sim.fallUntil = now + 0.3;
      sim.swing = k % 200 < 100;
      sim.pouring = k % 150 > 120;
      const raw = rawInputs(board, sim, now, wantZones, null);
      const O: LabOut = eng.tick(raw, now);
      O.errors.forEach((e) => errors.add(e));
      O.sfx.forEach((s) => heard.add(s.name));
      const scr = screenTokens(O);
      if (scr.trouble) bad.push(`board screen at ${now}: ${scr.trouble}`);
      screen.update(scr.g, scr.d, scr.e, raw, now * 1000);
      const line = writer.build(O, now, scr, wantZones, () => {});
      if (line) lines.push(line);
      if (O.px.some((c) => c.some((v) => !(v >= 0 && v <= 255) || v !== Math.round(v)))) bad.push(`pixel at ${now}`);
      if (O.reads.some((r) => typeof r.value === 'number' && !Number.isFinite(r.value))) bad.push(`readout at ${now}`);
      if (k % 10 === 0) LabScenes.draw(fakeContext(texts), SCENE_W, SCENE_H, O, now);
    }
    expect([...errors]).toEqual([]);
    expect(bad).toEqual([]);
    expect(lines.map((l) => fxError(l)).filter(Boolean)).toEqual([]);
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter((t) => /NaN|undefined|Infinity/.test(t))).toEqual([]);
  });

  it('asks only for sound effects the board has (a misspelt one would be dropped without a word)', () => {
    expect(heard.size).toBeGreaterThan(0);
    expect([...heard].filter((n) => !(n in BOARD_SOUNDS))).toEqual([]);
  });
});
