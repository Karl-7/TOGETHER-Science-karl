// The board's sound synthesizer: the page's copy (sfx.ts) against the firmware's C (project.yaml, lab_sfx), and what
// each sound must be like whatever its numbers: it ends, it follows its level, a bigger size sounds lower.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BOARD_SOUNDS, type BoardSound } from '@together/protocol';
import { fxError } from '@together/runtime';
import { SFX_FS, Sfx, SfxPlayer, parseSfx, sfxCommands, sfxIndex } from './sfx';

const root = path.resolve(__dirname, '../../../../../..');
const yaml = readFileSync(path.join(root, 'firmware', 'labbase', 'project.yaml'), 'utf8');
/** The C between the markers, as it compiles on the board (the yaml's 4-space indent taken off). */
const block = (() => {
  const a = yaml.indexOf('// lab_sfx begin');
  const b = yaml.indexOf('// lab_sfx end');
  return yaml
    .slice(yaml.lastIndexOf('\n', a) + 1, b)
    .split('\n')
    .map((l) => l.replace(/^ {4}/, ''))
    .join('\n');
})();
const NAMES = Object.keys(BOARD_SOUNDS) as BoardSound[];
const ONCE = NAMES.filter((n) => BOARD_SOUNDS[n] === 'once');
const LEVEL = NAMES.filter((n) => BOARD_SOUNDS[n] === 'level');

/** A script: tokens of an fx frame (s and t) or 'q' (the page gone) at sample positions. */
type Script = [number, string][];
function render(script: Script, total: number): Float32Array {
  const x = new Sfx();
  const out = new Float32Array(total);
  let k = 0;
  let at = 0;
  while (at < total) {
    while (k < script.length && script[k]![0] <= at) {
      const tok = script[k++]![1];
      if (tok === 'q') x.apply({ op: 'quiet' });
      else for (const c of sfxCommands(tok)) x.apply(c);
    }
    const next = Math.min(total, k < script.length ? script[k]![0] : total);
    x.render(out.subarray(at, next));
    at = next;
  }
  return out;
}
const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / Math.max(1, a.length));
/** The last sample louder than a thousandth of the peak, in seconds: when the sound has ended. */
function end(a: Float32Array): number {
  const floor = peak(a) * 1e-3;
  for (let i = a.length - 1; i >= 0; i--) if (Math.abs(a[i]!) > floor) return (i + 1) / SFX_FS;
  return 0;
}
/** The spectral centroid, Hz: a DFT of the loudest stretch of 2048 samples, Hann-windowed. */
function centroid(a: Float32Array): number {
  const n = 2048;
  let best = 0;
  let bestE = -1;
  for (let i = 0; i + n <= a.length; i += n / 4) {
    const e = rms(a.subarray(i, i + n));
    if (e > bestE) [bestE, best] = [e, i];
  }
  const w = a.subarray(best, best + n);
  let num = 0;
  let den = 0;
  for (let k = 1; k < n / 2; k++) {
    let re = 0;
    let im = 0;
    for (let j = 0; j < n; j++) {
      const x = w[j]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * j) / (n - 1)));
      re += x * Math.cos((2 * Math.PI * k * j) / n);
      im -= x * Math.sin((2 * Math.PI * k * j) / n);
    }
    const p = re * re + im * im;
    num += p * ((k * SFX_FS) / n);
    den += p;
  }
  return den ? num / den : 0;
}

describe('the board sound vocabulary', () => {
  it('is the firmware table, once-sounds first, in the same order as @together/protocol', () => {
    const c = /lab_sfx_names\[LAB_SFX_N\] = \{([^}]*)\}/.exec(block)![1]!;
    expect([...c.matchAll(/"([a-z]+)"/g)].map((m) => m[1])).toEqual(NAMES);
    expect(Number(/#define LAB_SFX_ONCE (\d+)/.exec(block)![1])).toBe(ONCE.length);
    expect(NAMES.slice(0, ONCE.length)).toEqual(ONCE);
  });

  it('parses exactly the s tokens the wire grammar allows', () => {
    const fixtures = JSON.parse(readFileSync(path.join(root, 'fixtures', 'labbase', 'fx.json'), 'utf8')) as { value: string }[];
    const single = fixtures.map((f) => f.value).filter((v) => v[0] === 's' && !v.includes(';'));
    expect(single.length).toBeGreaterThan(10);
    for (const v of single) expect(parseSfx(v.slice(1)) !== null, v).toBe(fxError(v) === undefined);
    expect(parseSfx('pour,l=40,s=7')).toEqual({ op: 'play', fx: sfxIndex('pour'), l: 40, s: 7 });
    expect(parseSfx('drip')).toEqual({ op: 'play', fx: sfxIndex('drip'), l: 100, s: 50 });
    expect(sfxCommands('p00;t440,250;m10;sthud,l=80')).toEqual([
      { op: 'tone', hz: 440, ms: 250 },
      { op: 'play', fx: sfxIndex('thud'), l: 80, s: 50 },
    ]);
  });
});

describe('the page copy renders what the board renders', () => {
  const work = mkdtempSync(path.join(tmpdir(), 'sfx-'));
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  let gpp = true;
  try {
    execFileSync('g++', ['--version'], { stdio: 'ignore' });
  } catch {
    gpp = false;
  }

  // Skipped where g++ is not installed: the comparison needs the C compiled on this machine.
  it.skipIf(!gpp)('sample for sample, within a thousandth of the peak, for every sound, a tone and the page going', () => {
    const harness = `#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <math.h>
${block}
int main() {
  static LabSfx x; lab_sfx_init(&x);
  long total, at, pos = 0; char tok[256]; float y;
  if (scanf("%ld", &total) != 1) return 1;
  int have = scanf("%ld %255s", &at, tok) == 2;
  while (pos < total) {
    while (have && at <= pos) {
      LabSfxCmd c; memset(&c, 0, sizeof c);
      if (tok[0] == 's' && lab_sfx_parse(tok + 1, (int)strlen(tok + 1), &c)) lab_sfx_apply(&x, &c);
      else if (tok[0] == 't') { char *e; c.op = LAB_SFX_TONE; c.hz = strtof(tok + 1, &e); c.ms = *e == ',' ? atoi(e + 1) : 200; lab_sfx_apply(&x, &c); }
      else if (tok[0] == 'q') { c.op = LAB_SFX_QUIET; lab_sfx_apply(&x, &c); }
      have = scanf("%ld %255s", &at, tok) == 2;
    }
    lab_sfx_render(&x, &y, 1);
    printf("%.9g\\n", y);
    pos++;
  }
  return 0;
}
`;
    writeFileSync(path.join(work, 'h.cpp'), harness);
    execFileSync('g++', ['-O1', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-o', path.join(work, 'h'), path.join(work, 'h.cpp')]);
    const sec = SFX_FS;
    const script: Script = [];
    ONCE.forEach((n, i) => script.push([Math.round(i * 0.4 * sec), `s${n},l=${60 + 8 * i},s=${(i * 37) % 101}`]));
    LEVEL.forEach((n, i) => {
      script.push([Math.round((2.5 + i * 0.5) * sec), `s${n},l=${30 + 10 * i},s=${(i * 29) % 101}`]);
      script.push([Math.round((3.5 + i * 0.5) * sec), `s${n},l=0`]);
    });
    script.push([Math.round(7.5 * sec), 't523.25,300'], [Math.round(8 * sec), 'spour,l=70'], [Math.round(8.2 * sec), 'q']);
    script.sort((a, b) => a[0] - b[0]);
    const total = 9 * sec;
    const js = render(script, total);
    const c = Float32Array.from(
      execFileSync(path.join(work, 'h'), { input: `${total}\n${script.map(([a, t]) => `${a} ${t}`).join('\n')}\n`, maxBuffer: 1 << 28 })
        .toString()
        .trim()
        .split('\n')
        .map(Number),
    );
    expect(c.length).toBe(total);
    let worst = 0;
    for (let i = 0; i < total; i++) worst = Math.max(worst, Math.abs(js[i]! - c[i]!));
    expect(peak(js)).toBeGreaterThan(0.3);
    expect(worst / peak(js)).toBeLessThan(1e-3);
  });
});

describe('each sound', () => {
  const S = SFX_FS;
  it('never leaves -1..1 (rounded off softly), even with everything at once', () => {
    const all: Script = NAMES.map((n) => [0, `s${n}`]);
    all.push([0, 't440,1000']);
    const a = render(all, S);
    expect(peak(a)).toBeLessThanOrEqual(1);
    expect(peak(a)).toBeGreaterThan(0.5);
  });

  it.each(ONCE)('%s plays once and ends by itself', (n) => {
    const x = new Sfx();
    x.apply(parseSfx(n)!);
    const a = new Float32Array(3 * S);
    x.render(a);
    expect(peak(a)).toBeGreaterThan(0.1);
    expect(end(a)).toBeLessThan(2);
    expect(x.busy()).toBe(false);
  });

  it.each(LEVEL)('%s sounds while its level is above 0, louder at a higher level, and stops at 0', (n) => {
    const lo = render([[0, `s${n},l=30`]], S).subarray(S / 2);
    const hi = render([[0, `s${n},l=100`]], S).subarray(S / 2);
    expect(rms(hi)).toBeGreaterThan(rms(lo));
    expect(rms(lo)).toBeGreaterThan(0);
    const x = new Sfx();
    x.apply(parseSfx(`${n},l=100`)!);
    const a = new Float32Array(S);
    x.render(a);
    x.apply(parseSfx(`${n},l=0`)!);
    const tail = new Float32Array(2 * S);
    x.render(tail);
    expect(end(tail)).toBeLessThan(1);
    expect(x.busy()).toBe(false);
  });

  it('the page going (quiet) stops every level sound and the tone', () => {
    const x = new Sfx();
    for (const n of LEVEL) x.apply(parseSfx(`${n},l=80`)!);
    x.apply({ op: 'tone', hz: 440, ms: 0 });
    x.render(new Float32Array(S / 2));
    x.apply({ op: 'quiet' });
    x.render(new Float32Array(2 * S));
    expect(x.busy()).toBe(false);
  });

  it.each(['drip', 'clink', 'thud', 'pop', 'hiss', 'flame', 'scrape'] as BoardSound[])('%s sounds lower when bigger', (n) => {
    const tok = (s: number) => (BOARD_SOUNDS[n] === 'once' ? `s${n},s=${s}` : `s${n},l=100,s=${s}`);
    expect(centroid(render([[0, tok(100)]], S))).toBeLessThan(centroid(render([[0, tok(0)]], S)));
  });

  it('a tone is a sine at its pitch, faded in and out, and stops after its time', () => {
    const a = render([[0, 't440,250']], S / 2);
    const up: number[] = []; // rising zero crossings, in samples, between the fades
    for (let i = S / 100; i < S / 5; i++) if (a[i - 1]! < 0 && a[i]! >= 0) up.push(i - 1 + a[i - 1]! / (a[i - 1]! - a[i]!));
    expect(((up.length - 1) * S) / (up.at(-1)! - up[0]!)).toBeCloseTo(440, 0);
    expect(Math.abs(a[0]!)).toBeLessThan(0.01);
    expect(end(a)).toBeGreaterThan(0.25);
    expect(end(a)).toBeLessThan(0.26);
  });
});

describe('the laptop player', () => {
  it('queues blocks back to back ahead of the clock while something sounds, then stops', () => {
    const starts: number[] = [];
    const ctx = {
      currentTime: 10,
      createBuffer: (_c: number, n: number) => {
        const d = new Float32Array(n);
        return { getChannelData: () => d };
      },
      createBufferSource: () => ({ buffer: null, connect: () => {}, start: (t: number) => starts.push(t) }),
    };
    const p = new SfxPlayer(ctx as unknown as BaseAudioContext, {} as AudioNode);
    p.send(parseSfx('drip')!);
    const step = SfxPlayer.BLOCK / SFX_FS;
    expect(starts[0]).toBe(10);
    starts.forEach((t, i) => expect(t).toBeCloseTo(10 + i * step, 9));
    expect(starts.at(-1)!).toBeGreaterThanOrEqual(10 + SfxPlayer.LEAD - step);
    for (let t = 10; t < 13; t += step) {
      ctx.currentTime = t;
      (p as unknown as { pump: () => void }).pump();
    }
    const n = starts.length;
    expect(p.sfx.busy()).toBe(false);
    ctx.currentTime = 14;
    (p as unknown as { pump: () => void }).pump();
    expect(starts.length).toBe(n);
    p.stop();
  });
});
