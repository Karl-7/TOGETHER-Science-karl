import { describe, expect, it } from 'vitest';
import type { RGB } from '../_handson/board/useBoard';
import { PULL_RGB, PUSH_RGB, magnets3dFeedback, strengthOf } from './feedback';
import { MAX_GAP, heldForce } from './physics';

const at = (gap: number, turn = 0, clack = 0) =>
  magnets3dFeedback({ gap, force: heldForce(gap, turn), touching: gap < 0.0012, clack });
const brightness = (c: RGB) => Math.max(...c);

describe('magnets-3d on the board', () => {
  it('lights brighter and hums louder and higher as the gap closes', () => {
    const gaps = [MAX_GAP * 0.8, MAX_GAP * 0.4, MAX_GAP * 0.1, MAX_GAP * 0.02];
    const fb = gaps.map((g) => at(g));
    const light = fb.map((f) => brightness(f.lights as RGB));
    const vol = fb.map((f) => f.tone?.vol ?? 0);
    const pitch = fb.map((f) => f.tone?.f ?? 0);
    for (let i = 1; i < gaps.length; i++) {
      expect(light[i]).toBeGreaterThan(light[i - 1]!);
      expect(vol[i]).toBeGreaterThan(vol[i - 1]!);
      expect(pitch[i]).toBeGreaterThan(pitch[i - 1]!);
    }
  });

  it('is dark and silent at the far end of the range and full at contact', () => {
    expect(strengthOf(heldForce(MAX_GAP))).toBe(0);
    expect(at(MAX_GAP).tone).toBeNull();
    expect(strengthOf(heldForce(0))).toBeCloseTo(1, 6);
  });

  it('shows pull and push in their own colours, by the turn of the magnet', () => {
    const pull = at(0.05, 0);
    const push = at(0.05, Math.PI);
    expect(pull.screen?.color).toEqual(PULL_RGB);
    expect(push.screen?.color).toEqual(PUSH_RGB);
    expect(pull.screen?.title).toContain('PULL');
    expect(push.screen?.title).toContain('PUSH');
  });

  it('clinks when the magnets snap together, harder for a faster snap, and the hum makes way', () => {
    const soft = at(0, 0, 0.3);
    const hard = at(0, 0, 2);
    expect(soft.sounds?.[0]?.effect).toBe('clink');
    expect(hard.sounds![0]!.level!).toBeGreaterThan(soft.sounds![0]!.level!);
    expect(hard.tone).toBeNull();
    expect(at(0.05).sounds).toEqual([]);
  });
});
