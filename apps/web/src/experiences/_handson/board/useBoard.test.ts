import { describe, expect, it } from 'vitest';
import { fxError } from '@together/runtime';
import { FrameWriter, screenTokens } from '../host/frame';
import { frameOf } from './useBoard';

const line = (fb: Parameters<typeof frameOf>[0], w = new FrameWriter(), now = 1) => {
  const O = frameOf(fb);
  return w.build(O, now, screenTokens(O), false, () => {});
};

describe('board feedback', () => {
  it('turns feedback into firmware tokens the board accepts', () => {
    const l = line({ lights: [255, 0, 0], buzz: 0.5, tone: { f: 440 }, buttons: [[0, 255, 0], null], screen: { title: 'Gap', big: '12 mm', note: 'pull!', level: 0.5 } });
    expect(fxError(l)).toBeUndefined();
    expect(l).toContain('p' + 'ff0000'.repeat(9));
    expect(l).toContain('m173');
    expect(l).toContain('t440,250');
    expect(l).toContain('b100ff00');
    expect(l).toMatch(/d00000050\|Gap\|12 mm\|pull!/);
  });

  it('nine colours go to the nine lights in order', () => {
    const nine = Array.from({ length: 9 }, (_, i) => [i, 0, 0] as [number, number, number]);
    expect(line({ lights: nine })).toContain('p' + nine.map(([r]) => r.toString(16).padStart(2, '0') + '0000').join(''));
  });

  it('sends nothing again when nothing changed', () => {
    const w = new FrameWriter();
    line({ lights: [0, 0, 255] }, w, 1);
    expect(line({ lights: [0, 0, 255] }, w, 2)).toBe('');
  });
});
