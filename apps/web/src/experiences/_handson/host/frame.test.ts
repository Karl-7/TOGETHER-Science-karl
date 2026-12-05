import { describe, expect, it, vi } from 'vitest';
import type { LabOut } from '../engine/lab';
import { FrameWriter, SCREEN_EVERY, plain, quietFrame } from './frame';

function frame(patch: Partial<LabOut> = {}): LabOut {
  return { ...quietFrame(), ...patch };
}
const lcd = (big: string): LabOut['lcd'] => ({ title: 'Pendulum', big, note: 'period', color: [255, 0, 0], level: 0.5 });
const tokens = (s: string) => (s ? s.split(';') : []);

describe('writeFrame tokens', () => {
  it('sends everything once, then only what changed', () => {
    const w = new FrameWriter();
    const off = vi.fn();
    const first = tokens(w.build(frame({ lcd: lcd('1.4 s') }), 1, false, off));
    expect(first).toEqual(['z0', 'p' + '000000'.repeat(9), 'm0', 'b1000000', 'b2000000', 'dff000050|Pendulum|1.4 s|period']);
    expect(off).toHaveBeenCalledTimes(1);
    expect(w.build(frame({ lcd: lcd('1.4 s') }), 2, false, off)).toBe('');
    const px = quietFrame().px;
    px[4] = [255, 128, 0];
    expect(tokens(w.build(frame({ px, lcd: lcd('1.4 s') }), 3, false, off))).toEqual(['p' + '000000'.repeat(4) + 'ff8000' + '000000'.repeat(4)]);
  });

  it('redraws the small screen at most four times a second', () => {
    const w = new FrameWriter();
    w.build(frame({ lcd: lcd('1') }), 10, false, () => {});
    expect(w.build(frame({ lcd: lcd('2') }), 10 + SCREEN_EVERY * 0.9, false, () => {})).toBe('');
    expect(w.build(frame({ lcd: lcd('2') }), 10 + SCREEN_EVERY * 1.1, false, () => {})).toBe('dff000050|Pendulum|2|period');
  });

  it('a held tone is renewed, a beep goes at once, silence is said once', () => {
    const w = new FrameWriter();
    w.build(frame(), 0, false, () => {});
    expect(w.build(frame({ tone: { f: 440.2, vol: 0.5 } }), 1, false, () => {})).toBe('t440,250');
    expect(w.build(frame({ tone: { f: 440.2, vol: 0.5 } }), 1.1, false, () => {})).toBe('');
    expect(w.build(frame({ tone: { f: 440.2, vol: 0.5 } }), 1.2, false, () => {})).toBe('t440,250');
    expect(w.build(frame(), 1.3, false, () => {})).toBe('t0,0');
    expect(w.build(frame(), 1.4, false, () => {})).toBe('');
    expect(w.build(frame({ beeps: [{ f: 880, ms: 50 }] }), 1.5, false, () => {})).toBe('t880,50');
  });

  it('spin drives the motor, buzz spins it off-centre, the quiet frame stops it', () => {
    const w = new FrameWriter();
    w.build(frame(), 0, false, () => {});
    expect(w.build(frame({ spin: -0.5 }), 1, false, () => {})).toBe('m-127');
    expect(w.build(frame({ vib: 1 }), 2, false, () => {})).toBe('m255');
    expect(w.build(quietFrame(), 3, false, () => {})).toBe('m0');
  });

  it('asks for the depth picture only while wanted, and starts over after forget()', () => {
    const w = new FrameWriter();
    const off = vi.fn();
    expect(tokens(w.build(frame(), 0, true, off))[0]).toBe('z1');
    expect(off).not.toHaveBeenCalled();
    expect(w.build(frame(), 1, true, off)).toBe('');
    w.forget();
    expect(tokens(w.build(frame(), 2, true, off))).toHaveLength(5);
  });

  it('writes plain ASCII for the screen, without the wire separators', () => {
    expect(plain('H₂O → 20°C; a|b "q"', 40)).toBe('H2O -> 20 degC ab q');
    expect(plain('abcdefghijkl', 10)).toBe('abcdefghij');
  });
});
