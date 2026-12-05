// "See your voice": an oscilloscope, a spectrum and a bank of tuned reeds respond to pitch and loudness.
import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useInput } from '../_sound/inputs';
import { useBoard } from '../_handson/board/useBoard';
import {
  DB_FLOOR,
  MS_PER_DIV,
  REEDS,
  SPEC_MAX,
  SPEC_MIN,
  amplitudeFor,
  clamp01,
  cueDone,
  cueLabel,
  dbFrom,
  hzFrom,
  isClap,
  layoutFor,
  noteName,
  reedResponse,
  specHz,
  specX,
  spectrumDb,
  waveAt,
  type Layout,
  type Rect,
  soundScreen,
  soundTone,
  spectrumLights,
} from './model';
import './see-sound.css';

type Ctx = CanvasRenderingContext2D;

// Phones: a slightly lower pixel density keeps the trace smooth on cheap GPUs.
const PHONE = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600;
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const SPEC_TICKS = [63, 125, 250, 500, 1000, 2000, 4000];
const GHOSTS = 3;

/** Deterministic 0..1 noise. */
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function roundRect(ctx: Ctx, r: Rect, rad: number) {
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, rad);
}

/** A recessed instrument screen: bezel, glass and a soft inner vignette. */
function paintScreen(ctx: Ctx, r: Rect, tint: [number, number, number]) {
  const [tr, tg, tb] = tint;
  // bezel
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  roundRect(ctx, { x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }, 12);
  ctx.fillStyle = '#05070a';
  ctx.fill();
  ctx.restore();
  const bz = ctx.createLinearGradient(0, r.y - 3, 0, r.y + r.h + 3);
  bz.addColorStop(0, 'rgba(255,255,255,0.10)');
  bz.addColorStop(0.5, 'rgba(255,255,255,0.02)');
  bz.addColorStop(1, 'rgba(255,255,255,0.07)');
  ctx.strokeStyle = bz;
  ctx.lineWidth = 1;
  roundRect(ctx, { x: r.x - 2.5, y: r.y - 2.5, w: r.w + 5, h: r.h + 5 }, 11);
  ctx.stroke();
  // glass
  const g = ctx.createRadialGradient(r.x + r.w / 2, r.y + r.h / 2, 0, r.x + r.w / 2, r.y + r.h / 2, Math.hypot(r.w, r.h) * 0.6);
  g.addColorStop(0, `rgb(${tr * 0.09 + 6},${tg * 0.09 + 8},${tb * 0.09 + 8})`);
  g.addColorStop(1, '#020405');
  roundRect(ctx, r, 9);
  ctx.fillStyle = g;
  ctx.fill();
}

function paintGrid(ctx: Ctx, r: Rect, nx: number, ny: number, tint: [number, number, number]) {
  const [tr, tg, tb] = tint;
  const col = (a: number) => `rgba(${tr},${tg},${tb},${a})`;
  ctx.save();
  roundRect(ctx, r, 9);
  ctx.clip();
  ctx.lineWidth = 1;
  ctx.strokeStyle = col(0.09);
  ctx.beginPath();
  for (let i = 1; i < nx; i++) {
    const x = Math.round(r.x + (r.w * i) / nx) + 0.5;
    ctx.moveTo(x, r.y);
    ctx.lineTo(x, r.y + r.h);
  }
  for (let j = 1; j < ny; j++) {
    const y = Math.round(r.y + (r.h * j) / ny) + 0.5;
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
  }
  ctx.stroke();
  // centre axes with minor ticks
  const cx = Math.round(r.x + r.w / 2) + 0.5;
  const cy = Math.round(r.y + r.h / 2) + 0.5;
  ctx.strokeStyle = col(0.2);
  ctx.beginPath();
  ctx.moveTo(r.x, cy);
  ctx.lineTo(r.x + r.w, cy);
  ctx.moveTo(cx, r.y);
  ctx.lineTo(cx, r.y + r.h);
  for (let i = 0; i <= nx * 5; i++) {
    const x = Math.round(r.x + (r.w * i) / (nx * 5)) + 0.5;
    ctx.moveTo(x, cy - 3);
    ctx.lineTo(x, cy + 3);
  }
  for (let j = 0; j <= ny * 5; j++) {
    const y = Math.round(r.y + (r.h * j) / (ny * 5)) + 0.5;
    ctx.moveTo(cx - 3, y);
    ctx.lineTo(cx + 3, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Inner glass vignette and a faint reflection. */
function paintGlass(ctx: Ctx, r: Rect) {
  ctx.save();
  roundRect(ctx, r, 9);
  ctx.clip();
  const v = ctx.createRadialGradient(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * 0.35, r.x + r.w / 2, r.y + r.h / 2, Math.hypot(r.w, r.h) * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const sh = ctx.createLinearGradient(r.x, r.y, r.x + r.w * 0.6, r.y + r.h);
  sh.addColorStop(0, 'rgba(255,255,255,0.045)');
  sh.addColorStop(0.45, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = sh;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

/** Brushed graphite panel. */
function paintPanel(ctx: Ctx, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1b1f25');
  g.addColorStop(1, '#0d0f13');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  for (let y = 0; y < h; y += 2) {
    const a = 0.012 + hash(y) * 0.02;
    ctx.fillStyle = hash(y * 3.1) > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`;
    ctx.fillRect(0, y, w, 1);
  }
  const top = ctx.createLinearGradient(0, 0, 0, 40);
  top.addColorStop(0, 'rgba(255,255,255,0.05)');
  top.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, w, 40);
}

const SCOPE_TINT: [number, number, number] = [110, 255, 180];
const SPEC_TINT: [number, number, number] = [110, 210, 255];

function paintStatic(ctx: Ctx, w: number, h: number, L: Layout) {
  paintPanel(ctx, w, h);
  paintScreen(ctx, L.scope, SCOPE_TINT);
  paintGrid(ctx, L.scope, L.divX, L.divY, SCOPE_TINT);
  paintGlass(ctx, L.scope);
  paintScreen(ctx, L.spec, SPEC_TINT);
  paintGlass(ctx, L.spec);
  // spectrum grid: octave lines and dB lines, with labels
  const s = L.spec;
  const plot = specPlot(s);
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(110,210,255,0.10)';
  ctx.beginPath();
  for (const f of SPEC_TICKS) {
    const x = Math.round(plot.x + specX(f) * plot.w) + 0.5;
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.h);
  }
  for (let db = 0; db >= DB_FLOOR; db -= 20) {
    const y = Math.round(plot.y + (db / DB_FLOOR) * plot.h) + 0.5;
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
  }
  ctx.stroke();
  const fs = s.w < 420 ? 10 : 11;
  ctx.font = `500 ${fs}px ${MONO}`;
  ctx.fillStyle = 'rgba(160,220,255,0.55)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const f of SPEC_TICKS) {
    if (s.w < 330 && (f === 63 || f === 4000)) continue;
    ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), plot.x + specX(f) * plot.w, plot.y + plot.h + 4);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  // A short plot keeps only its end labels so they never pile up.
  const dbStep = plot.h < 48 ? DB_FLOOR : -20;
  for (let db = 0; db >= DB_FLOOR; db += dbStep) ctx.fillText(String(db), plot.x - 6, plot.y + (db / DB_FLOOR) * plot.h);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('dB', s.x + 8, s.y + 6);
  ctx.textAlign = 'right';
  ctx.fillText('Hz', s.x + s.w - 8, s.y + 6);
  ctx.restore();
  // scope labels
  const sc = L.scope;
  ctx.font = `500 ${sc.w < 420 ? 10 : 12}px ${MONO}`;
  ctx.fillStyle = 'rgba(150,255,200,0.55)';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(`CH1  ${MS_PER_DIV} ms/div`, sc.x + 10, sc.y + 8);
  ctx.textAlign = 'right';
  ctx.fillText('TRIG ↑', sc.x + sc.w - 10, sc.y + 8);
  paintReedPlate(ctx, L.reeds);
}

function specPlot(s: Rect): Rect {
  const left = s.w < 420 ? 30 : 36;
  return { x: s.x + left, y: s.y + 24, w: s.w - left - 26, h: s.h - 24 - 22 };
}

interface ReedGeom {
  xs: number[];
  base: number;
  top: number;
  spacing: number;
  stripW: number;
}

function reedGeom(r: Rect): ReedGeom {
  const n = REEDS.length;
  const spacing = (r.w - 24) / n;
  const xs = REEDS.map((_, i) => r.x + 12 + spacing * (i + 0.5));
  return { xs, base: r.y + r.h - 34, top: r.y + 26, spacing, stripW: Math.max(3, Math.min(7, spacing * 0.16)) };
}

function paintReedPlate(ctx: Ctx, r: Rect) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  roundRect(ctx, r, 10);
  ctx.fillStyle = '#23272e';
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, r, 10);
  ctx.clip();
  const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  g.addColorStop(0, '#2c3139');
  g.addColorStop(1, '#171a1f');
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  for (let x = r.x; x < r.x + r.w; x += 2) {
    ctx.fillStyle = `rgba(255,255,255,${0.008 + hash(x * 0.7) * 0.018})`;
    ctx.fillRect(x, r.y, 1, r.h);
  }
  const G = reedGeom(r);
  // clamp bar
  const bar = ctx.createLinearGradient(0, G.base - 6, 0, G.base + 14);
  bar.addColorStop(0, '#8b929c');
  bar.addColorStop(0.35, '#d5dae0');
  bar.addColorStop(1, '#4a5058');
  ctx.fillStyle = bar;
  ctx.fillRect(r.x + 8, G.base - 4, r.w - 16, 16);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(r.x + 8, G.base + 12, r.w - 16, 2);
  for (const x of G.xs) {
    const sg = ctx.createRadialGradient(x - 1, G.base + 3, 0, x, G.base + 4, 4);
    sg.addColorStop(0, '#f2f4f6');
    sg.addColorStop(1, '#5d636b');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(x, G.base + 4, 3.2, 0, 7);
    ctx.fill();
  }
  ctx.font = `500 ${r.w < 420 ? 9 : 11}px ${MONO}`;
  ctx.fillStyle = 'rgba(220,226,234,0.6)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  REEDS.forEach((f, i) => ctx.fillText(String(Math.round(f)), G.xs[i]!, G.base + 18));
  ctx.textAlign = 'left';
  ctx.fillText('Tuned reeds, Hz', r.x + 10, r.y + 7);
  ctx.restore();
}

let staticCache: { key: string; canvas: HTMLCanvasElement; steel: CanvasGradient[] } | null = null;

export default function Experience({ running }: ExperienceProps) {
  const sound = useInput('sound');
  const pitchProp = useInput('pitch');
  // On the board the knob is the pitch, the tilt the loudness and button 1 a clap; the speaker plays what is drawn.
  const knobProp = useInput('knob');
  const tiltProp = useInput('tilt');
  const buttonProp = useInput('button');
  const board = useBoard();
  const boardRef = useRef(board);
  boardRef.current = board;
  const kitRef = useRef({ knob: knobProp.read, tilt: tiltProp.read, button: buttonProp.read });
  kitRef.current = { knob: knobProp.read, tilt: tiltProp.read, button: buttonProp.read };
  const btnWas = useRef(false);
  const [cueShown, setCueShown] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);
  const freqEl = useRef<HTMLSpanElement>(null);
  const noteEl = useRef<HTMLSpanElement>(null);
  const dbEl = useRef<HTMLSpanElement>(null);
  const stripEl = useRef<HTMLDivElement>(null);

  const live = useRef({ touch: false, tLoud: 0, tPitch: 0.4 });
  const soundRead = sound.read;
  const pitchRead = pitchProp.read;

  const sim = useRef({
    sl: 0,
    amp: 0,
    sp: 0.4,
    prevLoud: 0,
    sinceClap: 9,
    burst: 0,
    reeds: REEDS.map(() => 0),
    ghosts: [] as Float32Array[],
    pts: new Float32Array(0),
    cueDone: false,
    slow: 0,
    lite: 0,
    readT: 0,
  });

  const clapBeep = useRef(false);
  const clap = () => {
    sim.current.burst = 1;
    clapBeep.current = true;
  };

  const draw = (f: CanvasFrame) => {
    const { ctx, width: w, height: h, time } = f;
    const dt = f.dt;
    const s = sim.current;
    const Lv = live.current;
    const kn = kitRef.current.knob();
    const onBoard = !Lv.touch && kn.source === 'kit';
    const loudIn = Lv.touch ? Lv.tLoud : onBoard ? kitRef.current.tilt().normalized : soundRead().normalized;
    const pitchIn = Lv.touch ? Lv.tPitch : onBoard ? kn.normalized : pitchRead().normalized;
    if (onBoard) {
      const down = kitRef.current.button().normalized > 0.5;
      if (down && !btnWas.current) clap();
      btnWas.current = down;
    }

    // smoothing: quick attack, gentle release
    s.sl += (loudIn - s.sl) * (1 - Math.exp(-dt * (loudIn > s.sl ? 28 : 5)));
    s.sp += (pitchIn - s.sp) * (1 - Math.exp(-dt * 8));
    s.sinceClap += dt;
    if (isClap(s.prevLoud, loudIn, s.sinceClap)) {
      s.sinceClap = 0;
      clap();
    }
    s.prevLoud = loudIn;
    s.burst = Math.max(0, s.burst - dt / 0.9);
    const ampTarget = amplitudeFor(s.sl);
    s.amp += (ampTarget - s.amp) * (1 - Math.exp(-dt * (ampTarget > s.amp ? 14 : 6)));
    const amp = s.amp;
    const hz = hzFrom(s.sp);
    const level = Math.max(s.sl, s.burst * 0.8);

    if (!s.cueDone && cueDone(false, Lv.touch, loudIn)) {
      s.cueDone = true;
      setCueShown(false);
    }

    // adaptive quality: a frame time above 24 ms for 0.6 s drops a level (persistence, then the outer glow)
    if (dt > 0.024 && dt < 0.5) s.slow += dt;
    else s.slow = Math.max(0, s.slow - dt);
    if (s.slow > 0.6 && s.lite < 2) {
      s.lite++;
      s.slow = 0;
    }
    const lite = s.lite;

    const L = layoutFor(w, h, w <= 600 ? 60 : 68);
    const key = `${w}x${h}@${f.dpr}`;
    if (!staticCache || staticCache.key !== key) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * f.dpr));
      c.height = Math.max(1, Math.round(h * f.dpr));
      const cc = c.getContext('2d')!;
      cc.scale(f.dpr, f.dpr);
      paintStatic(cc, w, h, L);
      const G = reedGeom(L.reeds);
      const steel = G.xs.map((x) => {
        const rg = ctx.createLinearGradient(x - G.stripW / 2, 0, x + G.stripW / 2, 0);
        rg.addColorStop(0, 'rgb(120,128,138)');
        rg.addColorStop(0.45, 'rgb(236,240,244)');
        rg.addColorStop(1, 'rgb(90,96,104)');
        return rg;
      });
      staticCache = { key, canvas: c, steel };
      s.ghosts = [];
    }
    ctx.drawImage(staticCache.canvas, 0, 0, w, h);

    // ---- oscilloscope ------------------------------------------------------------------------------------
    const sc = L.scope;
    const n = Math.max(80, Math.min(400, Math.round(sc.w / (lite ? 5 : 3.5))));
    if (s.pts.length !== n) {
      s.pts = new Float32Array(n);
      s.ghosts = [];
    }
    const span = (L.divX * MS_PER_DIV) / 1000;
    const cy = sc.y + sc.h / 2;
    const half = (sc.h / 2) * 0.86;
    const frameSeed = Math.floor(time * 30);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * span;
      let v = waveAt(t, hz, amp);
      if (s.burst > 0.01) {
        // a clap: a sharp broadband ring that dies away within a few milliseconds
        const env = s.burst * s.burst * Math.exp(-t / 0.0045);
        v += env * (0.55 * Math.sin(2 * Math.PI * 1320 * t) + 0.3 * Math.sin(2 * Math.PI * 2170 * t + 1) + 0.35 * (hash(i + frameSeed * 7.3) - 0.5));
      }
      v += (hash(i * 1.7 + frameSeed) - 0.5) * 0.012;
      s.pts[i] = cy - Math.max(-1.1, Math.min(1.1, v)) * half;
    }
    const strokeTrace = (pts: Float32Array) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = sc.x + (i / (pts.length - 1)) * sc.w;
        if (i) ctx.lineTo(x, pts[i]!);
        else ctx.moveTo(x, pts[i]!);
      }
    };
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (!lite && !f.reduced) {
      s.ghosts.forEach((g, k) => {
        strokeTrace(g);
        ctx.lineWidth = 2;
        ctx.strokeStyle = `rgba(90,255,170,${0.16 / (k + 1)})`;
        ctx.stroke();
      });
    }
    strokeTrace(s.pts);
    if (lite < 2) {
      ctx.lineWidth = 11;
      ctx.strokeStyle = 'rgba(40,255,140,0.07)';
      ctx.stroke();
    }
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(70,255,160,0.28)';
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(215,255,230,0.95)';
    ctx.stroke();
    ctx.restore();
    if (!lite) {
      const old = s.ghosts.length >= GHOSTS ? s.ghosts.pop()! : new Float32Array(n);
      old.set(s.pts);
      s.ghosts.unshift(old);
    }

    // ---- spectrum ----------------------------------------------------------------------------------------
    const plot = specPlot(L.spec);
    const m = Math.max(60, Math.min(160, Math.round(plot.w / 4)));
    const noiseSeed = f.reduced ? 0 : Math.floor(time * 12);
    const yOf = (db: number) => plot.y + (Math.min(0, db) / DB_FLOOR) * plot.h;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(plot.x, plot.y + plot.h);
    for (let i = 0; i <= m; i++) {
      const xf = i / m;
      const fr = specHz(xf);
      let db = spectrumDb(fr, hz, level);
      if (s.burst > 0.01) db = Math.max(db, dbFrom(s.burst * 0.5) - 10 * Math.abs(Math.log2(fr / 1800)));
      db = Math.max(db, DB_FLOOR + 4 + 5 * hash(i * 3.3 + noiseSeed));
      ctx.lineTo(plot.x + xf * plot.w, yOf(db));
    }
    ctx.lineTo(plot.x + plot.w, plot.y + plot.h);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, plot.y, 0, plot.y + plot.h);
    fill.addColorStop(0, 'rgba(110,210,255,0.5)');
    fill.addColorStop(1, 'rgba(110,210,255,0.03)');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(190,235,255,0.9)';
    ctx.stroke();
    // marker at the fundamental
    if (level > 0.01 && hz >= SPEC_MIN && hz <= SPEC_MAX) {
      const x = plot.x + specX(hz) * plot.w;
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(255,214,120,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, plot.y);
      ctx.lineTo(x, plot.y + plot.h);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // ---- reeds -------------------------------------------------------------------------------------------
    const G = reedGeom(L.reeds);
    const steel = staticCache.steel;
    const maxA = G.spacing * 0.36;
    const len = G.base - G.top;
    const flag = Math.max(10, len * 0.16);
    REEDS.forEach((f0, i) => {
      const target = amp * reedResponse(hz, f0) + s.burst * 0.35;
      const e = s.reeds[i]!;
      s.reeds[i] = e + (target - e) * (1 - Math.exp(-dt * (target > e ? 9 : 2.2)));
      const A = Math.min(1, s.reeds[i]!) * maxA;
      const x = G.xs[i]!;
      const sw = G.stripW;
      // the vibrating reed smears into a wedge; brightness is shared across the swept width
      if (A > 0.6) {
        ctx.fillStyle = `rgba(200,208,218,${(0.5 * sw) / (sw + A)})`;
        ctx.beginPath();
        ctx.moveTo(x - sw / 2, G.base);
        ctx.lineTo(x - sw / 2 - A, G.top);
        ctx.lineTo(x + sw / 2 + A, G.top);
        ctx.lineTo(x + sw / 2, G.base);
        ctx.closePath();
        ctx.fill();
      }
      const still = 1 - Math.min(1, A / (maxA * 0.35));
      if (still > 0.02) {
        ctx.globalAlpha = still;
        ctx.fillStyle = steel[i]!;
        ctx.fillRect(x - sw / 2, G.top, sw, len);
        ctx.globalAlpha = 1;
      }
      // white enamel tip
      const fw = sw * 2.2 + A * 2;
      const a = Math.max(0.3, (sw * 2.2) / fw);
      if (A > 0.6) {
        // a vibrating tip lingers at the ends of its swing, so the blur is brightest at its edges
        const tg = ctx.createLinearGradient(x - fw / 2, 0, x + fw / 2, 0);
        const edge = `rgba(250,250,246,${Math.min(1, a * 1.7)})`;
        const mid = `rgba(250,250,246,${a * 0.6})`;
        tg.addColorStop(0, edge);
        tg.addColorStop(0.2, mid);
        tg.addColorStop(0.8, mid);
        tg.addColorStop(1, edge);
        ctx.fillStyle = tg;
      } else ctx.fillStyle = `rgba(250,250,246,${a})`;
      ctx.beginPath();
      ctx.roundRect(x - fw / 2, G.top - 2, fw, flag, Math.min(3, fw / 2));
      ctx.fill();
      if (A > maxA * 0.55) {
        ctx.globalCompositeOperation = 'lighter';
        const glow = ctx.createRadialGradient(x, G.top + flag / 2, 0, x, G.top + flag / 2, fw);
        glow.addColorStop(0, 'rgba(255,220,150,0.18)');
        glow.addColorStop(1, 'rgba(255,220,150,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(x - fw, G.top + flag / 2 - fw, fw * 2, fw * 2);
        ctx.globalCompositeOperation = 'source-over';
      }
    });

    // ---- the board: lights, speaker and screen show and play the same tone ---------------------------------------
    if (running) {
      boardRef.current.show({
        lights: spectrumLights(hz, level),
        tone: soundTone(hz, s.amp),
        beep: clapBeep.current ? { f: 1320, ms: 30 } : undefined,
        screen: soundScreen(hz, s.amp),
      });
      clapBeep.current = false;
    }

    // ---- readouts (DOM, a few times a second) -----------------------------------------------------------
    s.readT -= dt;
    if (s.readT <= 0 || dt === 0) {
      s.readT = 0.12;
      const quiet = level < 0.02;
      if (freqEl.current) freqEl.current.textContent = String(Math.round(hz));
      if (noteEl.current) noteEl.current.textContent = noteName(hz);
      if (dbEl.current) dbEl.current.textContent = level < 0.001 ? '−60' : dbFrom(level).toFixed(0).replace('-', '−');
      if (stripEl.current) stripEl.current.dataset.quiet = String(quiet);
    }
  };

  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

  const { ref } = useCanvas2D(draw, { running, maxDpr: PHONE ? 1.5 : 2 });

  // touch: drag up for louder, right for higher; a quick tap is a clap
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let id = -1;
    let t0 = 0;
    let x0 = 0;
    let y0 = 0;
    let moved = 0;
    const apply = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const px = clamp01((e.clientX - r.left - 12) / (r.width - 24));
      const lo = clamp01((r.bottom - e.clientY) / (r.height * 0.8));
      live.current.tLoud = lo;
      live.current.tPitch = px;
      sound.setTouch(lo);
      pitchProp.setTouch(px);
    };
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      id = e.pointerId;
      el.setPointerCapture?.(id);
      t0 = performance.now();
      x0 = e.clientX;
      y0 = e.clientY;
      moved = 0;
      live.current.touch = true;
      apply(e);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      moved = Math.max(moved, Math.hypot(e.clientX - x0, e.clientY - y0));
      apply(e);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      live.current.touch = false;
      live.current.tLoud = 0;
      sound.setTouch(0);
      if (performance.now() - t0 < 220 && moved < 12) clap();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = cueLabel(sound.source);
  return (
    <div className="ss-stage" ref={boxRef}>
      <canvas ref={ref} className="ss-canvas" role="img" aria-label="Oscilloscope trace, sound spectrum and a row of tuned reeds that follow the pitch and loudness of a sound" />
      <div className="ss-strip" ref={stripEl} data-quiet="true">
        <div className="ss-read">
          <span className="ss-k">Frequency</span>
          <span className="ss-v">
            <span ref={freqEl}>{Math.round(hzFrom(0.4))}</span>
            <small>Hz</small>
          </span>
        </div>
        <div className="ss-read">
          <span className="ss-k">Note</span>
          <span className="ss-v" ref={noteEl}>
            {noteName(hzFrom(0.4))}
          </span>
        </div>
        <div className="ss-read">
          <span className="ss-k">Level</span>
          <span className="ss-v">
            <span ref={dbEl}>−60</span>
            <small>dB</small>
          </span>
        </div>
      </div>
      <div className={`ss-cue ${cueShown && running ? 'on' : ''}`} aria-hidden={!(cueShown && running)}>
        <svg className="ss-hand" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V3.8a1.5 1.5 0 0 1 3 0v6.7M14 10.5V5.2a1.5 1.5 0 0 1 3 0V11M17 11V8.5a1.5 1.5 0 0 1 3 0v6c0 4.2-2.6 7-6.5 7h-.6c-2.6 0-4.1-1.3-5.4-3l-2.9-3.8a1.5 1.5 0 0 1 2.3-1.9L8 12" />
        </svg>
        <span className="ss-cue-text">{label}</span>
      </div>
    </div>
  );
}
