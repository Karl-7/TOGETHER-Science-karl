// The board speaker's sound effects, the page's copy: the line-by-line mirror of the synthesizer between
// `// lab_sfx begin` and `// lab_sfx end` in firmware/labbase/project.yaml. For the same commands both render the same
// samples, to float rounding (sfx.test.ts compiles the C with g++ and compares). Change both together. The laptop
// plays it (SfxPlayer) so a page without a board, and a developer, hear what the board would play.
import { BOARD_SOUNDS, type BoardSound } from '@together/protocol';

export const SFX_FS = 16000;
const VOICES = 12;
const NAMES = Object.keys(BOARD_SOUNDS) as BoardSound[];
const ONCE = NAMES.filter((n) => BOARD_SOUNDS[n] === 'once').length;
const N = NAMES.length;
const LEVELS = N - ONCE;
const CTL = 32;
const ONE = 65536;
const at = (name: BoardSound) => NAMES.indexOf(name);
const [DRIP, SPLASH, POP, CLINK, THUD, WHOOSH] = [at('drip'), at('splash'), at('pop'), at('clink'), at('thud'), at('whoosh')];
const [POUR, BUBBLE, FIZZ, HISS, CRACKLE, FLAME, SCRAPE] = [at('pour'), at('bubble'), at('fizz'), at('hiss'), at('crackle'), at('flame'), at('scrape')];
const f32 = Math.fround;

// Sound-design definitions, as in project.yaml (LAB_<EFFECT>_<WHAT>).
const C = {
  DRIP_HZ_SMALL: 900, DRIP_HZ_BIG: 300, DRIP_TAU_SMALL: 0.015, DRIP_TAU_BIG: 0.05, DRIP_RISE: 0.6, DRIP_GAIN: 0.35,
  SPLASH_HZ_SMALL: 3500, SPLASH_HZ_BIG: 1200, SPLASH_HZ_LOW: 300, SPLASH_TAU_SMALL: 0.06, SPLASH_TAU_BIG: 0.15,
  SPLASH_DROPS: 4, SPLASH_DROP_FIRST: 0.04, SPLASH_DROP_LAST: 0.35, SPLASH_DROP_LEVEL: 0.5, SPLASH_GAIN: 1.6,
  POP_HZ_SMALL: 900, POP_HZ_BIG: 220, POP_TAU_SMALL: 0.006, POP_TAU_BIG: 0.02, POP_FALL: -0.5, POP_SNAP_TAU: 0.0008,
  POP_SNAP: 0.7, POP_RING: 0.6,
  CLINK_HZ_SMALL: 3000, CLINK_HZ_BIG: 1100, CLINK_TAU_SMALL: 0.15, CLINK_TAU_BIG: 0.45, CLINK_TICK_TAU: 0.0005,
  CLINK_TICK: 0.4, CLINK_GAIN: 0.45,
  THUD_HZ_SMALL: 260, THUD_HZ_BIG: 90, THUD_TAU_SMALL: 0.04, THUD_TAU_BIG: 0.12, THUD_DROP: 1.0, THUD_NOISE_TAU: 0.012,
  THUD_NOISE_HZ: 600, THUD_NOISE: 1.2, THUD_RING: 0.7,
  WHOOSH_LEN_SMALL: 0.4, WHOOSH_LEN_BIG: 0.9, WHOOSH_ATTACK: 0.15, WHOOSH_HZ_SMALL: 500, WHOOSH_HZ_BIG: 200,
  WHOOSH_SWEEP: 3.0, WHOOSH_DAMP: 0.7, WHOOSH_GAIN: 0.9,
  POUR_HZ_SMALL: 1100, POUR_HZ_BIG: 450, POUR_DAMP: 0.6, POUR_WOBBLE: 12.0, POUR_WOBBLE_HZ: 6.0, POUR_BUBBLES: 14,
  POUR_BUBBLE: 0.35, POUR_GAIN: 0.35,
  BUBBLE_RATE: 40, BUBBLE_SPREAD: 0.5, BUBBLE_LEVEL: 0.6, BUBBLE_RUMBLE_HZ: 200, BUBBLE_RUMBLE: 0.25,
  FIZZ_HZ_SMALL: 4000, FIZZ_HZ_BIG: 1500, FIZZ_RATE: 1500, FIZZ_GRAIN_TAU: 0.0004, FIZZ_FLOOR: 0.08, FIZZ_GAIN: 0.8,
  HISS_HZ_SMALL: 2500, HISS_HZ_BIG: 300, HISS_DAMP: 1.2, HISS_GAIN: 0.3,
  CRACKLE_RATE: 25, CRACKLE_TAU_SMALL: 0.0006, CRACKLE_TAU_BIG: 0.002, CRACKLE_POP: 0.1, CRACKLE_HP_HZ: 1000,
  CRACKLE_ROAR_HZ: 350, CRACKLE_ROAR: 0.05, CRACKLE_GAIN: 0.9,
  FLAME_HZ_SMALL: 800, FLAME_HZ_BIG: 250, FLAME_FLICKER: 15.0, FLAME_FLICKER_HZ: 5.0, FLAME_GAIN: 0.35,
  SCRAPE_HZ_SMALL: 2400, SCRAPE_HZ_BIG: 700, SCRAPE_DAMP: 0.5, SCRAPE_SLIPS_SLOW: 20, SCRAPE_SLIPS_FAST: 120,
  SCRAPE_JITTER: 0.8, SCRAPE_SLIP_TAU: 0.004, SCRAPE_RUB: 0.25, SCRAPE_GAIN: 0.3,
  TONE_SLEW: 0.003, TOP: 0.45,
} as const;
const CLINK_RATIO = [1.0, 2.32, 4.25];
const CLINK_LEVEL = [1.0, 0.5, 0.25];

/** One command, as the firmware's LabSfxCmd: play an effect (fx, l, s 0..100), a tone (hz, ms) or quiet. */
export type SfxCmd =
  | { op: 'play'; fx: number; l: number; s: number }
  | { op: 'tone'; hz: number; ms: number }
  | { op: 'quiet' };

interface Voice {
  fx: number;
  wait: number;
  age: number;
  len: number;
  amp: number;
  f0: number;
  rise: number;
  ph: number[];
  inc: number[];
  env: number[];
  dec: number[];
  a: number;
  b: number;
  c: number;
  d: number;
}

interface Level {
  tgt: number;
  cur: number;
  thr: number;
  size: number;
  k1: number;
  k2: number;
  norm: number;
  s1: number;
  s2: number;
  s3: number;
  e: number;
  edec: number;
  ph: number;
}

const voice = (): Voice => ({ fx: -1, wait: 0, age: 0, len: 0, amp: 0, f0: 0, rise: 0, ph: [0, 0, 0], inc: [0, 0, 0], env: [0, 0, 0], dec: [0, 0, 0], a: 0, b: 0, c: 0, d: 0 });
const level = (): Level => ({ tgt: 0, cur: 0, thr: 0, size: 0, k1: 0, k2: 0, norm: 0, s1: 0, s2: 0, s3: 0, e: 0, edec: 0, ph: 0 });

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** sin(2 pi ph / 2^32): a parabola, refined once (within 0.1 % of full scale). */
function sin(ph: number): number {
  const x = (ph | 0) / 4294967296;
  const y = 8 * x - 16 * x * (x < 0 ? -x : x);
  return y + 0.225 * (y * (y < 0 ? -y : y) - y);
}
const INC = f32(4294967296 / SFX_FS);
/** The phase step of a frequency, in float as the board reckons it (a phase that runs for seconds must not drift). */
function inc(hz: number): number {
  if (hz > C.TOP * SFX_FS) hz = C.TOP * SFX_FS;
  if (hz < 0) hz = 0;
  return Math.floor(f32(f32(hz) * INC)) >>> 0;
}
const decay = (tau: number) => 1 - 1 / (tau * SFX_FS + 1);
/** One-pole low-pass coefficient. */
function lp(hz: number): number {
  const w = (6.2831853 * hz) / SFX_FS;
  return w / (1 + w);
}
/** State-variable filter coefficient, 2 sin(pi hz / fs). */
const svf = (hz: number) => 2 * sin(Math.floor(f32(f32(hz) * f32(2147483648 / SFX_FS))) >>> 0);
const clamp01 = (s: number) => (s < 0 ? 0 : s > 1 ? 1 : s);

export class Sfx {
  private seed = 0x2545f491;
  private v: Voice[] = Array.from({ length: VOICES }, voice);
  private lv: Level[] = Array.from({ length: LEVELS }, level);
  private tph = 0;
  private tinc = 0;
  private tleft = 0;
  private tamp = 0;
  private ctl = 0;

  private rand(): number {
    let r = this.seed;
    r ^= r << 13;
    r ^= r >>> 17;
    r ^= r << 5;
    this.seed = r >>> 0;
    return this.seed;
  }
  private noise() {
    return (this.rand() | 0) / 2147483648;
  }
  private uni() {
    return (this.rand() >>> 8) / 16777216;
  }

  /** A free voice, or else the oldest sounding one. */
  private voice(): Voice {
    let best = 0;
    let old = -1;
    for (let i = 0; i < VOICES; i++) {
      const v = this.v[i]!;
      if (v.fx < 0) return v;
      if (v.wait === 0 && v.age > old) {
        old = v.age;
        best = i;
      }
    }
    return this.v[best]!;
  }

  private start(fx: number, l: number, s: number, wait: number) {
    const v = this.voice();
    Object.assign(v, voice());
    v.fx = fx;
    v.wait = wait;
    v.amp = l;
    let tau: number;
    switch (fx) {
      case DRIP:
        tau = mix(C.DRIP_TAU_SMALL, C.DRIP_TAU_BIG, s);
        v.f0 = mix(C.DRIP_HZ_SMALL, C.DRIP_HZ_BIG, s);
        v.rise = C.DRIP_RISE;
        v.env[0] = C.DRIP_GAIN;
        v.dec[0] = decay(tau);
        v.len = Math.trunc(6 * tau * SFX_FS + 0.5);
        break;
      case SPLASH:
        tau = mix(C.SPLASH_TAU_SMALL, C.SPLASH_TAU_BIG, s);
        v.env[0] = C.SPLASH_GAIN;
        v.dec[0] = decay(tau);
        v.c = lp(mix(C.SPLASH_HZ_SMALL, C.SPLASH_HZ_BIG, s));
        v.d = lp(C.SPLASH_HZ_LOW);
        v.len = Math.trunc(6 * tau * SFX_FS + 0.5);
        for (let k = 0; k < C.SPLASH_DROPS; k++) {
          const at = mix(C.SPLASH_DROP_FIRST, C.SPLASH_DROP_LAST, this.uni());
          const dl = l * C.SPLASH_DROP_LEVEL * (0.5 + 0.5 * this.uni());
          this.start(DRIP, dl, s * this.uni(), wait + Math.trunc(at * SFX_FS));
        }
        break;
      case POP:
        tau = mix(C.POP_TAU_SMALL, C.POP_TAU_BIG, s);
        v.f0 = mix(C.POP_HZ_SMALL, C.POP_HZ_BIG, s);
        v.rise = C.POP_FALL;
        v.env[0] = C.POP_RING;
        v.dec[0] = decay(tau);
        v.env[1] = C.POP_SNAP;
        v.dec[1] = decay(C.POP_SNAP_TAU);
        v.len = Math.trunc(6 * tau * SFX_FS + 0.5);
        break;
      case CLINK: {
        const f = mix(C.CLINK_HZ_SMALL, C.CLINK_HZ_BIG, s);
        tau = mix(C.CLINK_TAU_SMALL, C.CLINK_TAU_BIG, s);
        for (let k = 0; k < 3; k++) {
          const fk = f * CLINK_RATIO[k]!;
          if (fk < C.TOP * SFX_FS) {
            v.inc[k] = inc(fk);
            v.env[k] = CLINK_LEVEL[k]! * C.CLINK_GAIN;
          }
          v.dec[k] = decay(tau / (1 + k));
        }
        v.a = C.CLINK_TICK;
        v.b = decay(C.CLINK_TICK_TAU);
        v.len = Math.trunc(5 * tau * SFX_FS + 0.5);
        break;
      }
      case THUD:
        tau = mix(C.THUD_TAU_SMALL, C.THUD_TAU_BIG, s);
        v.f0 = mix(C.THUD_HZ_SMALL, C.THUD_HZ_BIG, s);
        v.env[0] = C.THUD_RING;
        v.dec[0] = decay(tau);
        v.env[1] = 1;
        v.dec[1] = decay(C.THUD_NOISE_TAU);
        v.c = lp(C.THUD_NOISE_HZ);
        v.len = Math.trunc(6 * tau * SFX_FS + 0.5);
        break;
      case WHOOSH:
        v.f0 = mix(C.WHOOSH_HZ_SMALL, C.WHOOSH_HZ_BIG, s);
        v.len = Math.trunc(mix(C.WHOOSH_LEN_SMALL, C.WHOOSH_LEN_BIG, s) * SFX_FS + 0.5);
        break;
    }
  }

  private voiceOut(v: Voice): number {
    const t = v.age / v.len;
    let y = 0;
    let n: number;
    let e: number;
    switch (v.fx) {
      case DRIP:
      case POP:
        v.inc[0] = inc(v.f0 * (1 + v.rise * t));
        y = sin(v.ph[0]!) * v.env[0]!;
        if (v.fx === POP) y += this.noise() * v.env[1]!;
        break;
      case SPLASH:
        n = this.noise();
        v.a += v.c * (n - v.a);
        v.b += v.d * (n - v.b);
        y = (v.a - v.b) * v.env[0]!;
        break;
      case CLINK:
        y = sin(v.ph[0]!) * v.env[0]! + sin(v.ph[1]!) * v.env[1]! + sin(v.ph[2]!) * v.env[2]! + this.noise() * v.a;
        v.a *= v.b;
        break;
      case THUD:
        v.inc[0] = inc(v.f0 * (1 + C.THUD_DROP * v.env[1]!));
        v.a += v.c * (this.noise() - v.a);
        y = sin(v.ph[0]!) * v.env[0]! + v.a * v.env[1]! * C.THUD_NOISE;
        break;
      case WHOOSH: {
        e = t < C.WHOOSH_ATTACK ? t / C.WHOOSH_ATTACK : (1 - t) / (1 - C.WHOOSH_ATTACK);
        e = e * e;
        const f = svf(v.f0 * (1 + C.WHOOSH_SWEEP * e));
        v.a += f * v.b; // a: low, b: band
        v.b += f * (this.noise() - v.a - C.WHOOSH_DAMP * v.b);
        y = v.b * e * C.WHOOSH_GAIN;
        break;
      }
    }
    for (let k = 0; k < 3; k++) {
      v.ph[k] = (v.ph[k]! + v.inc[k]!) >>> 0;
      v.env[k]! *= v.dec[k]!;
    }
    if (++v.age >= v.len) v.fx = -1;
    return y * v.amp;
  }

  /** A level effect's size sets its filters. */
  private size(L: Level, fx: number) {
    const s = L.size;
    switch (fx) {
      case POUR:
        L.k1 = mix(C.POUR_HZ_SMALL, C.POUR_HZ_BIG, s);
        L.k2 = lp(C.POUR_WOBBLE_HZ);
        break;
      case BUBBLE:
        L.k1 = lp(C.BUBBLE_RUMBLE_HZ);
        L.norm = 1 / Math.sqrt(L.k1);
        break;
      case FIZZ:
        L.k1 = lp(mix(C.FIZZ_HZ_SMALL, C.FIZZ_HZ_BIG, s));
        L.edec = decay(C.FIZZ_GRAIN_TAU);
        break;
      case HISS:
        L.k1 = svf(mix(C.HISS_HZ_SMALL, C.HISS_HZ_BIG, s));
        L.norm = 1 / Math.sqrt(L.k1);
        break;
      case CRACKLE:
        L.k1 = lp(C.CRACKLE_HP_HZ);
        L.k2 = lp(C.CRACKLE_ROAR_HZ);
        L.norm = 1 / Math.sqrt(L.k2);
        break;
      case FLAME:
        L.k1 = lp(mix(C.FLAME_HZ_SMALL, C.FLAME_HZ_BIG, s));
        L.k2 = lp(C.FLAME_FLICKER_HZ);
        L.norm = 1 / Math.sqrt(L.k1);
        break;
      case SCRAPE:
        L.k1 = svf(mix(C.SCRAPE_HZ_SMALL, C.SCRAPE_HZ_BIG, s));
        L.edec = decay(C.SCRAPE_SLIP_TAU);
        break;
    }
  }

  /** Events a second at level 1. */
  private static rate(fx: number): number {
    return fx === POUR ? C.POUR_BUBBLES : fx === BUBBLE ? C.BUBBLE_RATE : fx === FIZZ ? C.FIZZ_RATE : fx === CRACKLE ? C.CRACKLE_RATE : 0;
  }

  private levelOut(L: Level, fx: number): number {
    const g = L.cur / ONE;
    let y = 0;
    const n = this.noise();
    let s: number;
    const hit = L.thr > 0 && this.rand() >>> 16 < L.thr;
    switch (fx) {
      case POUR: {
        L.s3 += L.k2 * (n - L.s3);
        const f = svf(L.k1 * (1 + C.POUR_WOBBLE * L.s3));
        L.s1 += f * L.s2;
        L.s2 += f * (n - L.s1 - C.POUR_DAMP * L.s2);
        y = L.s2 * g * C.POUR_GAIN;
        if (hit) {
          s = L.size + (this.uni() - 0.5) * C.BUBBLE_SPREAD;
          this.start(DRIP, C.POUR_BUBBLE * g, clamp01(s), 0);
        }
        break;
      }
      case BUBBLE:
        L.s1 += L.k1 * (n - L.s1);
        y = L.s1 * L.norm * g * C.BUBBLE_RUMBLE;
        if (hit) {
          s = L.size + (this.uni() - 0.5) * C.BUBBLE_SPREAD;
          this.start(DRIP, C.BUBBLE_LEVEL * (0.3 + 0.7 * this.uni()), clamp01(s), 0);
        }
        break;
      case FIZZ:
        L.s1 += L.k1 * (n - L.s1);
        if (hit) L.e = this.uni();
        y = (n - L.s1) * (L.e + C.FIZZ_FLOOR * g) * C.FIZZ_GAIN;
        L.e *= L.edec;
        break;
      case HISS:
        L.s1 += L.k1 * L.s2;
        L.s2 += L.k1 * (n - L.s1 - C.HISS_DAMP * L.s2);
        y = L.s2 * L.norm * g * C.HISS_GAIN;
        break;
      case CRACKLE:
        L.s1 += L.k1 * (n - L.s1);
        L.s2 += L.k2 * (n - L.s2);
        if (hit) {
          const u = this.uni();
          const tau = mix(C.CRACKLE_TAU_SMALL, C.CRACKLE_TAU_BIG, L.size);
          const pop = this.uni() < C.CRACKLE_POP;
          L.e = pop ? 1 : u * u * u;
          L.edec = decay(pop ? 3 * tau : tau * (0.5 + u));
        }
        y = ((n - L.s1) * L.e + L.s2 * L.norm * g * C.CRACKLE_ROAR) * C.CRACKLE_GAIN;
        L.e *= L.edec;
        break;
      case FLAME:
        L.s3 += L.k2 * (n - L.s3);
        L.s1 += L.k1 * (n - L.s1);
        L.s2 += L.k1 * (L.s1 - L.s2);
        s = 1 + C.FLAME_FLICKER * L.s3;
        y = L.s2 * L.norm * (s < 0 ? 0 : s) * g * C.FLAME_GAIN;
        break;
      case SCRAPE: {
        const was = L.ph;
        const slips = mix(C.SCRAPE_SLIPS_SLOW, C.SCRAPE_SLIPS_FAST, g);
        L.ph = (L.ph + inc(slips * (1 + C.SCRAPE_JITTER * (this.uni() - 0.5)))) >>> 0;
        if (L.ph < was) L.e = 0.5 + 0.5 * this.uni();
        L.s1 += L.k1 * L.s2;
        L.s2 += L.k1 * (n - L.s1 - C.SCRAPE_DAMP * L.s2);
        y = L.s2 * (L.e + C.SCRAPE_RUB) * g * C.SCRAPE_GAIN;
        L.e *= L.edec;
        break;
      }
    }
    return y;
  }

  apply(c: SfxCmd) {
    if (c.op === 'play' && c.fx < ONCE) {
      if (c.l > 0) this.start(c.fx, c.l / 100, c.s / 100, 0);
    } else if (c.op === 'play' && c.fx < N) {
      const L = this.lv[c.fx - ONCE]!;
      L.tgt = Math.trunc((c.l * ONE) / 100);
      L.size = c.s / 100;
      this.size(L, c.fx);
    } else if (c.op === 'tone') {
      if (c.hz < 20) {
        this.tleft = 0;
      } else {
        this.tinc = inc(c.hz);
        this.tleft = c.ms > 0 ? Math.trunc((c.ms * SFX_FS) / 1000) : -1;
      }
    } else if (c.op === 'quiet') {
      for (const L of this.lv) L.tgt = 0;
      this.tleft = 0;
    }
  }

  /** Whether anything still sounds (a tone fading out, a voice, a level above 0). */
  busy(): boolean {
    if (this.tleft !== 0 || this.tamp > 0) return true;
    if (this.v.some((v) => v.fx >= 0)) return true;
    return this.lv.some((L) => L.cur > 0 || L.tgt > 0);
  }

  /** n samples, -1..1: the tone, the voices and the levels mixed, then rounded off softly above full scale. */
  render(out: Float32Array, n = out.length) {
    const slew = 1 / (C.TONE_SLEW * SFX_FS);
    for (let i = 0; i < n; i++) {
      if (this.ctl === 0) {
        this.ctl = CTL;
        for (let k = 0; k < LEVELS; k++) {
          const L = this.lv[k]!;
          L.cur += (L.tgt - L.cur) >> 3; // about 16 ms to glide
          L.thr = Math.trunc((Sfx.rate(k + ONCE) * L.cur) / SFX_FS);
        }
      }
      this.ctl--;
      let y = 0;
      if (this.tleft !== 0) {
        this.tamp += slew;
        if (this.tamp > 1) this.tamp = 1;
        if (this.tleft > 0) this.tleft--;
      } else if (this.tamp > 0) {
        this.tamp -= slew;
        if (this.tamp < 0) this.tamp = 0;
      }
      if (this.tamp > 0) {
        y += sin(this.tph) * this.tamp;
        this.tph = (this.tph + this.tinc) >>> 0;
      }
      for (const v of this.v) {
        if (v.fx < 0) continue;
        if (v.wait > 0) {
          v.wait--;
          continue;
        }
        y += this.voiceOut(v);
      }
      for (let k = 0; k < LEVELS; k++) if (this.lv[k]!.cur > 0) y += this.levelOut(this.lv[k]!, k + ONCE);
      if (y > 1.5) y = 1.5;
      if (y < -1.5) y = -1.5;
      out[i] = y - y * y * y * (4 / 27);
    }
  }
}

/** The body of an s token, after the s: <name>(,l=<0..100>)?(,s=<0..100>)?. Null if it is not one. */
export function parseSfx(body: string): SfxCmd | null {
  const m = /^([a-z]+)(?:,l=(100|[1-9]?[0-9]))?(?:,s=(100|[1-9]?[0-9]))?$/.exec(body);
  const fx = m ? NAMES.indexOf(m[1] as BoardSound) : -1;
  if (!m || fx < 0) return null;
  return { op: 'play', fx, l: m[2] === undefined ? 100 : Number(m[2]), s: m[3] === undefined ? 50 : Number(m[3]) };
}

/** The commands of an fx frame the synthesizer takes: its s and t tokens, in order (the rest is not sound). */
export function sfxCommands(fx: string): SfxCmd[] {
  const out: SfxCmd[] = [];
  for (const tok of fx.split(';')) {
    if (tok[0] === 's') {
      const c = parseSfx(tok.slice(1));
      if (c) out.push(c);
    } else if (tok[0] === 't') {
      const [hz = '0', ms] = tok.slice(1).split(',');
      out.push({ op: 'tone', hz: Number(hz), ms: ms === undefined ? 200 : Number(ms) });
    }
  }
  return out;
}

/** The index of an effect by name, as the firmware's lab_sfx_names. */
export const sfxIndex = at;

/**
 * Plays the synthesizer on the laptop: blocks of samples at the board's rate, each queued right after the last
 * with a short lead, the way the board feeds its I2S buffers. Nothing is rendered while nothing sounds.
 */
export class SfxPlayer {
  readonly sfx = new Sfx();
  private at = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Samples per block (32 ms) and how far ahead of the clock blocks are queued, s. */
  static readonly BLOCK = 512;
  static readonly LEAD = 0.08;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
  ) {}

  send(c: SfxCmd) {
    this.sfx.apply(c);
    this.pump();
    if (!this.timer) this.timer = setInterval(() => this.pump(), (SfxPlayer.BLOCK / SFX_FS) * 500);
  }

  private pump() {
    const now = this.ctx.currentTime;
    if (this.at < now) this.at = now;
    while (this.at < now + SfxPlayer.LEAD) {
      if (!this.sfx.busy()) {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        return;
      }
      const buf = this.ctx.createBuffer(1, SfxPlayer.BLOCK, SFX_FS);
      this.sfx.render(buf.getChannelData(0));
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.out);
      src.start(this.at);
      this.at += SfxPlayer.BLOCK / SFX_FS;
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.sfx.apply({ op: 'quiet' });
  }
}
