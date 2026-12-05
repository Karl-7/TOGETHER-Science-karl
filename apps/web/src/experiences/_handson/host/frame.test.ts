import { describe, expect, it, vi } from 'vitest';
import { FX_MAX_CHARS } from '@together/protocol';
import { fxError } from '@together/runtime';
import type { LabOut } from '../engine/lab';
import { BOARD_VOLUME, FrameWriter, HOST_QUIET, SCREEN_EVERY, plain, quietFrame, screenTokens } from './frame';

function frame(patch: Partial<LabOut> = {}): LabOut {
  return { ...quietFrame(), ...patch };
}
const lcd = (big: string): LabOut['lcd'] => ({ title: 'Pendulum', big, note: 'period', color: [255, 0, 0], level: 0.5 });
const tokens = (s: string) => (s ? s.split(';') : []);
/** One frame as the bench builds it: the screen's words first, then the line. */
const build = (w: FrameWriter, O: LabOut, now: number, wantZones = false, off: () => void = () => {}) =>
  w.build(O, now, screenTokens(O), wantZones, off);
const vessel = (fl: number): LabOut['pic'] => ({ kind: 'V', fields: { m: 't', fl }, lines: [{ kind: 's', text: '12 mL' }] });
const drop = (n: number): LabOut['events'][number] => ({ name: 'drop', fields: { n, r: 4 } });

describe('writeFrame tokens', () => {
  it('sends everything once, then only what changed', () => {
    const w = new FrameWriter();
    const off = vi.fn();
    const first = tokens(build(w, frame({ lcd: lcd('1.4 s') }), 1, false, off));
    expect(first).toEqual(['z0', 'p' + '000000'.repeat(9), 'm0', 'b1000000', 'b2000000', 'g0', 'dff000050|Pendulum|1.4 s|period']);
    expect(off).toHaveBeenCalledTimes(1);
    expect(build(w, frame({ lcd: lcd('1.4 s') }), 2, false, off)).toBe('');
    const px = quietFrame().px;
    px[4] = [255, 128, 0];
    expect(tokens(build(w, frame({ px, lcd: lcd('1.4 s') }), 3, false, off))).toEqual(['p' + '000000'.repeat(4) + 'ff8000' + '000000'.repeat(4)]);
  });

  it('redraws the small screen at most four times a second', () => {
    const w = new FrameWriter();
    build(w, frame({ lcd: lcd('1') }), 10);
    expect(build(w, frame({ lcd: lcd('2') }), 10 + SCREEN_EVERY * 0.9)).toBe('');
    expect(build(w, frame({ lcd: lcd('2') }), 10 + SCREEN_EVERY * 1.1)).toBe('dff000050|Pendulum|2|period');
  });

  it('a held tone is renewed, a beep goes at once, silence is said once', () => {
    const w = new FrameWriter();
    build(w, frame(), 0);
    expect(tokens(build(w, frame({ tone: { f: 440.2, vol: 0.5 } }), 1))).toContain('t440,250');
    expect(build(w, frame({ tone: { f: 440.2, vol: 0.5 } }), 1.1)).toBe('');
    expect(build(w, frame({ tone: { f: 440.2, vol: 0.5 } }), 1.2)).toBe('t440,250');
    expect(tokens(build(w, frame(), 1.3))).toContain('t0,0');
    expect(build(w, frame(), 1.4)).toBe('');
    expect(build(w, frame({ beeps: [{ f: 880, ms: 50 }] }), 1.5)).toBe('t880,50');
  });

  it('sends the speaker volume with a tone, never above the safe default, and restores it for beeps', () => {
    const w = new FrameWriter();
    build(w, frame(), 0);
    const vol = (O: LabOut, now: number) => tokens(build(w, O, now)).filter((t) => t[0] === 'v').map((t) => +t.slice(1));
    const quiet = vol(frame({ tone: { f: 300, vol: 0.1 } }), 1);
    const loud = vol(frame({ tone: { f: 300, vol: 1 } }), 2);
    expect(quiet).toHaveLength(1);
    expect(loud[0]).toBeGreaterThan(quiet[0]!);
    expect(loud[0]).toBeLessThanOrEqual(BOARD_VOLUME);
    expect(vol(frame({ tone: { f: 300, vol: 0.1 } }), 3)).toEqual(quiet);
    expect(vol(frame({ tone: { f: 300, vol: 0.1 }, beeps: [{ f: 880, ms: 50 }] }), 4)).toEqual([BOARD_VOLUME]); // a beep plays at the default
    expect(vol(frame({ beeps: [{ f: 880, ms: 50 }] }), 5)).toEqual([]); // already there
  });

  it('spin drives the motor, buzz spins it off-centre, the quiet frame stops it', () => {
    const w = new FrameWriter();
    build(w, frame(), 0);
    expect(build(w, frame({ spin: -0.5 }), 1)).toBe('m-127');
    expect(build(w, frame({ vib: 1 }), 2)).toBe('m255');
    expect(build(w, quietFrame(), 3)).toBe('m0');
  });

  it('sends a once-sound each time, a level sound when its level or size changes, and l=0 once when it goes', () => {
    const w = new FrameWriter();
    build(w, frame(), 0);
    const snd = (name: string, level: number, size = 0.5) => ({ name, level, size });
    expect(build(w, frame({ sfx: [snd('drip', 1), snd('drip', 0.5, 0)] }), 1)).toBe('sdrip,l=100,s=50;sdrip,l=50,s=0');
    expect(build(w, frame({ sfx: [snd('pour', 0.4)] }), 2)).toBe('spour,l=40,s=50');
    expect(build(w, frame({ sfx: [snd('pour', 0.404)] }), 3)).toBe(''); // the same in whole percent
    expect(build(w, frame({ sfx: [snd('pour', 0.2), snd('pour', 0.6, 1), snd('thud', 0)] }), 4)).toBe('spour,l=60,s=100'); // the loudest wins; level 0 plays nothing
    expect(build(w, frame(), 5)).toBe('spour,l=0');
    expect(build(w, frame(), 6)).toBe('');
    expect(build(w, frame({ sfx: [snd('boom', 1)] }), 7)).toBe(''); // a sound the board does not have
    expect(fxError(build(w, frame({ sfx: [snd('flame', 0.77, 0.123), snd('clink', 2, -1)] }), 8))).toBeUndefined();
  });

  it('plays the noise as the hiss at its biggest size, not as random tones, and the quiet frame stops it', () => {
    const w = new FrameWriter();
    build(w, frame(), 0);
    expect(build(w, frame({ noise: 0.5 }), 1)).toBe('shiss,l=50,s=100');
    expect(build(w, frame({ noise: 0.5 }), 2)).toBe('');
    expect(build(w, quietFrame(), 3)).toBe('shiss,l=0');
  });

  it('asks for the depth picture only while wanted, and starts over after forget()', () => {
    const w = new FrameWriter();
    const off = vi.fn();
    expect(tokens(build(w, frame(), 0, true, off))[0]).toBe('z1');
    expect(off).not.toHaveBeenCalled();
    expect(build(w, frame(), 1, true, off)).toBe('');
    w.forget();
    expect(tokens(build(w, frame(), 2, true, off))).toHaveLength(6);
  });

  it('writes plain ASCII for the screen, without the wire separators, and keeps ± apart from the number', () => {
    expect(plain('H₂O → 20°C; a|b "q"', 40)).toBe('H2O -> 20 degC ab q');
    expect(plain('abcdefghijkl', 10)).toBe('abcdefghij');
    expect(plain('0.62 ± 0.01 s', 20)).toBe('0.62 +- 0.01 s');
  });
});

describe('the board screen on the wire', () => {
  it('sends the picture when it changes, g0 and the text again when it goes', () => {
    const w = new FrameWriter();
    const first = tokens(build(w, frame({ pic: vessel(0.5), lcd: lcd('1') }), 10));
    expect(first).toContain('gV,m=t,fl=0.5|s12 mL');
    expect(first).toContain('dff000050|Pendulum|1|period'); // still sent, for firmware with no pictures
    expect(build(w, frame({ pic: vessel(0.5), lcd: lcd('1') }), 10.1)).toBe('');
    expect(build(w, frame({ pic: vessel(0.6), lcd: lcd('1') }), 10.2)).toBe('gV,m=t,fl=0.625|s12 mL'); // a pixel's step
    expect(tokens(build(w, frame({ lcd: lcd('1') }), 10.3))).toEqual(['g0', 'dff000050|Pendulum|1|period']);
  });

  it('keeps sending a held picture while the scene is still, so the board keeps it', () => {
    const w = new FrameWriter();
    const O = frame({ pic: vessel(0.5) });
    const sent: number[] = [];
    for (let k = 0; k <= 4 * 30; k++) {
      const now = k / 30;
      const line = build(w, O, now);
      if (!line) continue;
      sent.push(now);
      if (k) expect(line).toBe('gV,m=t,fl=0.5|s12 mL');
    }
    const gaps = sent.slice(1).map((t, i) => t - sent[i]!);
    expect(sent.length).toBeGreaterThan(3);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(HOST_QUIET / 3 + 1 / 30 + 1e-9); // well inside the board's patience
  });

  it('does not keep a text screen alive: the board shows the text by itself', () => {
    const w = new FrameWriter();
    build(w, frame({ lcd: lcd('1') }), 10);
    for (let k = 1; k < 90; k++) expect(build(w, frame({ lcd: lcd('1') }), 10 + k / 30)).toBe('');
  });

  it('sends events in order at the end of the line, and keeps those that do not fit for the next one', () => {
    const w = new FrameWriter();
    build(w, frame(), 0);
    expect(build(w, frame({ events: [drop(1), drop(2)] }), 1)).toBe('edrop,n=1,r=4;edrop,n=2,r=4');
    // A queue of just under one line's worth, sent with the light grid: the events that do not fit wait.
    const evs: LabOut['events'] = [];
    let size = 0;
    for (let i = 0; size + `edrop,n=${i},r=4`.length + 1 <= FX_MAX_CHARS; i++) {
      evs.push(drop(i));
      size += `edrop,n=${i},r=4`.length + 1;
    }
    const px = quietFrame().px;
    px[0] = [255, 255, 255];
    const line = build(w, frame({ px, events: evs }), 2);
    expect(line.length).toBeLessThanOrEqual(FX_MAX_CHARS);
    expect(fxError(line)).toBeUndefined();
    const rest = build(w, frame({ px }), 3);
    expect(rest).not.toBe('');
    expect(tokens(line).slice(1).concat(tokens(rest))).toEqual(evs.map((e) => `edrop,n=${e.fields.n},r=4`));
  });

  it('holds at most one line of events: the oldest go first', () => {
    const w = new FrameWriter();
    build(w, frame(), 0);
    const many = Array.from({ length: 400 }, (_, i) => drop(i));
    const sent = tokens(build(w, frame({ events: many }), 1)).concat(tokens(build(w, frame(), 2)));
    expect(sent.length).toBeLessThan(many.length);
    expect(sent).toEqual(many.slice(-sent.length).map((e) => `edrop,n=${e.fields.n},r=4`));
  });

  it('drops queued events when the board forgets (it restarted)', () => {
    const w = new FrameWriter();
    build(w, frame(), 0);
    build(w, frame({ events: Array.from({ length: 400 }, (_, i) => drop(i)) }), 1);
    w.forget();
    expect(tokens(build(w, frame(), 2)).filter((t) => t[0] === 'e')).toEqual([]);
  });

  it('shows the text when the picture cannot be written, leaves a bad event out, and says why', () => {
    const scr = screenTokens(frame({ pic: { kind: 'V', fields: { fl: NaN }, lines: [] }, events: [{ name: 'Drop', fields: {} }, drop(3)], lcd: lcd('1') }));
    expect(scr.g).toBe('g0');
    expect(scr.d).toBe('dff000050|Pendulum|1|period');
    expect(scr.e).toEqual(['edrop,n=3,r=4']);
    expect(scr.trouble).toMatch(/not a finite number: NaN/);
    expect(screenTokens(frame({ pic: vessel(0.5) })).trouble).toBe('');
  });
});
