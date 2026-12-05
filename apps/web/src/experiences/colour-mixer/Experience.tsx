// "Mix the light": three theatre spotlights add together on a dark stage, with a white ball casting coloured
// shadows. Every lamp's light is painted once into its own layer; each frame only blends the layers by level.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useInput } from '../_sound/inputs';
import { useBoard } from '../_handson/board/useBoard';
import {
  CHANNELS,
  CHANNEL_BEEP_HZ,
  applyKnob,
  colourName,
  dialAngle,
  dominantWavelength,
  levelFromPointer,
  mixLights,
  mixScreen,
  nextChannel,
  pickerLights,
  selectChannel,
  stageGeom,
  toBytes,
  toCss,
  toHex,
  type KnobState,
  type Rgb,
  type StageGeom,
} from './model';
import './colour-mixer.css';

type Ctx = CanvasRenderingContext2D;

const LAMPS: Rgb[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const DIAL_COLOURS = ['#ff4d5e', '#3ddc84', '#4d8bff'];
const PHONE = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600;

const MOTES = Array.from({ length: 28 }, (_, i) => {
  const a = Math.sin(i * 91.7) * 1e4;
  const b = Math.sin(i * 33.1) * 1e4;
  return { x: a - Math.floor(a), y: b - Math.floor(b), s: 0.5 + (i % 5) * 0.22, p: i, lamp: i % 3 };
});

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

interface Scene {
  key: string;
  bg: HTMLCanvasElement;
  layers: HTMLCanvasElement[];
  fg: HTMLCanvasElement;
  g: StageGeom;
}

function offscreen(w: number, h: number, k: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const cc = c.getContext('2d')!;
  cc.scale(k, k);
  return [c, cc];
}

/** Ball centre (the ball stands on the floor at g.ball.y). */
const ballCentre = (g: StageGeom): [number, number] => [g.ball.x, g.ball.y - g.ball.r];

function paintBackground(ctx: Ctx, w: number, h: number, g: StageGeom) {
  // back wall: dark velvet with soft folds
  const wall = ctx.createLinearGradient(0, 0, 0, g.horizon);
  wall.addColorStop(0, '#08090c');
  wall.addColorStop(1, '#14151a');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, w, g.horizon);
  const fold = Math.max(22, w / 38);
  for (let x = 0; x < w; x += fold) {
    const fg = ctx.createLinearGradient(x, 0, x + fold, 0);
    fg.addColorStop(0, 'rgba(0,0,0,0.22)');
    fg.addColorStop(0.5, 'rgba(255,255,255,0.025)');
    fg.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = fg;
    ctx.fillRect(x, 0, fold, g.horizon);
  }
  // floor
  const floor = ctx.createLinearGradient(0, g.horizon, 0, h);
  floor.addColorStop(0, '#0e0f12');
  floor.addColorStop(1, '#060608');
  ctx.fillStyle = floor;
  ctx.fillRect(0, g.horizon, w, h - g.horizon);
  // skirting where wall meets floor
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fillRect(0, g.horizon - 1, w, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, g.horizon, w, 3);
  // the ball, unlit: a faint ambient rim only
  const [bx, by] = ballCentre(g);
  const r = g.ball.r;
  const amb = ctx.createRadialGradient(bx - r * 0.3, by - r * 0.4, r * 0.1, bx, by, r);
  amb.addColorStop(0, '#1d1e22');
  amb.addColorStop(1, '#0b0b0d');
  ctx.fillStyle = amb;
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, 7);
  ctx.fill();
}

/** One lamp's light at full strength: haze cone, floor pool, the ball's lit side, and the ball's shadow cut out. */
function paintLamp(ctx: Ctx, i: number, w: number, h: number, g: StageGeom, lensW: number) {
  const c = LAMPS[i]!;
  const [px, py] = g.pools[i]!;
  const [lx, ly] = g.lamps[i]!;
  const R = g.R;
  const sq = g.squash;
  // pool on the floor: a profile spot, bright and even with a soft rim
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(1, sq);
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.45);
  pool.addColorStop(0, toCss(c, 1));
  pool.addColorStop(0.55, toCss(c, 0.95));
  pool.addColorStop(0.66, toCss(c, 0.72));
  pool.addColorStop(0.75, toCss(c, 0.1));
  pool.addColorStop(1, toCss(c, 0));
  ctx.fillStyle = pool;
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.45, 0, 7);
  ctx.fill();
  ctx.restore();

  // shadow of the ball, cast away from the lamp along the floor
  const b = g.ball;
  const fx = b.x - lx;
  const fy = (b.y - (g.horizon + 6)) / sq;
  const fl = Math.hypot(fx, fy) || 1;
  const ang = Math.atan2(fy / fl, fx / fl);
  const len = b.r * 2.8;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.translate(b.x, b.y);
  ctx.scale(1, sq);
  ctx.rotate(ang);
  ctx.translate(len * 0.5 - b.r * 0.2, 0);
  ctx.scale(len * 0.5 + b.r * 0.35, b.r * 1.05);
  const sh = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  sh.addColorStop(0, 'rgba(0,0,0,0.97)');
  sh.addColorStop(0.62, 'rgba(0,0,0,0.9)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, 7);
  ctx.fill();
  ctx.restore();

  // the ball hides the floor behind it, then shows its own lit side
  const [bx, by] = ballCentre(g);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(bx, by, b.r, 0, 7);
  ctx.fill();
  ctx.restore();
  const dx = lx - bx;
  const dy = ly - by;
  const dl = Math.hypot(dx, dy) || 1;
  const ux = dx / dl;
  const uy = dy / dl;
  ctx.save();
  ctx.beginPath();
  ctx.arc(bx, by, b.r, 0, 7);
  ctx.clip();
  const hx = bx + ux * b.r * 0.45;
  const hy = by + uy * b.r * 0.45;
  const lit = ctx.createRadialGradient(hx, hy, 0, hx, hy, b.r * 1.55);
  lit.addColorStop(0, toCss(c, 0.98));
  lit.addColorStop(0.45, toCss(c, 0.62));
  lit.addColorStop(1, toCss(c, 0));
  ctx.fillStyle = lit;
  ctx.fillRect(bx - b.r, by - b.r, b.r * 2, b.r * 2);
  const spx = bx + ux * b.r * 0.6;
  const spy = by + uy * b.r * 0.6;
  const spec = ctx.createRadialGradient(spx, spy, 0, spx, spy, b.r * 0.2);
  spec.addColorStop(0, `rgba(${c[0] * 255 + 120},${c[1] * 255 + 120},${c[2] * 255 + 120},0.9)`);
  spec.addColorStop(1, toCss(c, 0));
  ctx.fillStyle = spec;
  ctx.fillRect(spx - b.r * 0.2, spy - b.r * 0.2, b.r * 0.4, b.r * 0.4);
  ctx.restore();

  // haze: the beam visible in the air, from the lens to the edges of the pool
  const half = lensW * 0.32;
  const cone = ctx.createLinearGradient(lx, ly, px, py);
  cone.addColorStop(0, toCss(c, 0.3));
  cone.addColorStop(0.35, toCss(c, 0.11));
  cone.addColorStop(1, toCss(c, 0.035));
  ctx.fillStyle = cone;
  ctx.beginPath();
  ctx.moveTo(lx - half, ly);
  ctx.lineTo(lx + half, ly);
  ctx.lineTo(px + R * 0.95, py);
  ctx.lineTo(px - R * 0.95, py);
  ctx.closePath();
  ctx.fill();
  // a brighter core down the middle of the beam
  const core = ctx.createLinearGradient(lx, ly, px, py);
  core.addColorStop(0, toCss(c, 0.16));
  core.addColorStop(1, toCss(c, 0));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.moveTo(lx - half * 0.5, ly);
  ctx.lineTo(lx + half * 0.5, ly);
  ctx.lineTo(px + R * 0.4, py);
  ctx.lineTo(px - R * 0.4, py);
  ctx.closePath();
  ctx.fill();
  void w;
  void h;
}

/** Things in front of the light: floor boards and contact shadow (darken), truss and lamp housings. */
function paintForeground(ctx: Ctx, w: number, h: number, g: StageGeom, lensW: number) {
  // floor boards in perspective
  const vx = w / 2;
  const vy = g.horizon - (h - g.horizon) * 2.2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, g.horizon, w, h - g.horizon);
  ctx.clip();
  ctx.strokeStyle = 'rgba(0,0,0,0.38)';
  ctx.lineWidth = 1;
  const boards = 26;
  for (let i = -boards; i <= boards; i++) {
    const xb = vx + (i / boards) * w * 1.6;
    const t0 = (g.horizon - vy) / (h - vy);
    ctx.beginPath();
    ctx.moveTo(vx + (xb - vx) * t0, g.horizon);
    ctx.lineTo(xb, h);
    ctx.stroke();
  }
  // board ends, closer together toward the back
  for (let k = 1; k < 14; k++) {
    const t = k / 14;
    const y = g.horizon + (h - g.horizon) * t * t;
    for (let i = -boards; i < boards; i++) {
      if (hash(i * 7 + k * 13) > 0.3) continue;
      const tt = (y - vy) / (h - vy);
      const x0 = vx + (i / boards) * w * 1.6 * tt;
      const x1 = vx + ((i + 1) / boards) * w * 1.6 * tt;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
    }
  }
  // grain: faint streaks
  for (let n = 0; n < 220; n++) {
    const y = g.horizon + (h - g.horizon) * Math.pow(hash(n * 3.7), 1.4);
    const x = hash(n * 9.1) * w;
    ctx.fillStyle = `rgba(0,0,0,${0.08 + hash(n) * 0.12})`;
    ctx.fillRect(x, y, 10 + hash(n * 2.3) * 40, 1);
  }
  // fall-off toward the front and sides
  const v = ctx.createRadialGradient(w / 2, g.horizon + (h - g.horizon) * 0.4, (h - g.horizon) * 0.3, w / 2, g.horizon, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = v;
  ctx.fillRect(0, g.horizon, w, h - g.horizon);
  // contact shadow where the ball touches the floor
  const b = g.ball;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(1, g.squash * 0.7);
  const cs = ctx.createRadialGradient(0, 0, 0, 0, 0, b.r * 1.1);
  cs.addColorStop(0, 'rgba(0,0,0,0.85)');
  cs.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = cs;
  ctx.beginPath();
  ctx.arc(0, 0, b.r * 1.1, 0, 7);
  ctx.fill();
  ctx.restore();
  ctx.restore();
  // keep the ball itself clear of the floor detail
  const [bx, by] = ballCentre(g);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(bx, by, b.r, 0, 7);
  ctx.fill();
  ctx.restore();
  // matte edge on the ball, so it reads as a solid in any light
  const rim = ctx.createRadialGradient(bx, by, b.r * 0.7, bx, by, b.r);
  rim.addColorStop(0, 'rgba(0,0,0,0)');
  rim.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(bx, by, b.r, 0, 7);
  ctx.fill();

  // truss across the top
  const ty = Math.min(...g.lamps.map((l) => l[1])) - 16;
  const tube = (y: number) => {
    const tg = ctx.createLinearGradient(0, y - 3, 0, y + 3);
    tg.addColorStop(0, '#5c626b');
    tg.addColorStop(0.4, '#c7ccd3');
    tg.addColorStop(1, '#2a2e34');
    ctx.fillStyle = tg;
    ctx.fillRect(0, y - 3, w, 6);
  };
  ctx.strokeStyle = '#6b717a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 0; x < w; x += 22) {
    ctx.moveTo(x, ty - 8);
    ctx.lineTo(x + 11, ty + 8);
    ctx.lineTo(x + 22, ty - 8);
  }
  ctx.stroke();
  tube(ty - 8);
  tube(ty + 8);

  // lamp housings: a yoke from the truss and a black can tilted toward its pool
  g.lamps.forEach(([lx, ly], i) => {
    const [px, py] = g.pools[i]!;
    const ang = Math.atan2(py - ly, px - lx) - Math.PI / 2;
    const cw = lensW;
    const chh = lensW * 1.05;
    ctx.save();
    ctx.translate(lx, ly);
    // clamp
    ctx.fillStyle = '#1b1d21';
    ctx.fillRect(-4, ty - ly - 6, 8, ly - ty + 2);
    ctx.rotate(ang);
    // yoke
    ctx.strokeStyle = '#2b2e34';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-cw * 0.62, -chh * 0.2);
    ctx.lineTo(-cw * 0.62, -chh * 0.75);
    ctx.lineTo(cw * 0.62, -chh * 0.75);
    ctx.lineTo(cw * 0.62, -chh * 0.2);
    ctx.stroke();
    // can
    const can = ctx.createLinearGradient(-cw / 2, 0, cw / 2, 0);
    can.addColorStop(0, '#0d0e10');
    can.addColorStop(0.35, '#3a3d43');
    can.addColorStop(0.55, '#24262b');
    can.addColorStop(1, '#0a0b0d');
    ctx.fillStyle = can;
    ctx.beginPath();
    ctx.moveTo(-cw * 0.42, -chh);
    ctx.lineTo(cw * 0.42, -chh);
    ctx.lineTo(cw * 0.5, 0);
    ctx.lineTo(-cw * 0.5, 0);
    ctx.closePath();
    ctx.fill();
    // cooling fins
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    for (let k = 1; k < 5; k++) {
      const y = -chh + (chh * k) / 5;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.44, y);
      ctx.lineTo(cw * 0.44, y);
      ctx.stroke();
    }
    // lens rim
    ctx.fillStyle = '#4a4e55';
    ctx.beginPath();
    ctx.ellipse(0, 0, cw * 0.5, cw * 0.14, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = '#121316';
    ctx.beginPath();
    ctx.ellipse(0, 0, cw * 0.4, cw * 0.1, 0, 0, 7);
    ctx.fill();
    ctx.restore();
  });
}

let sceneCache: Scene | null = null;

export default function Experience({ running }: ExperienceProps) {
  const knob = useInput('knob');
  const button = useInput('button');
  const board = useBoard();
  const pendingBeep = useRef<{ f: number; ms: number } | null>(null);

  const [levels, setLevels] = useState<Rgb>([0.85, 0.65, 0.4]);
  const [sel, setSel] = useState(0);

  const levelsRef = useRef(levels);
  levelsRef.current = levels;
  const knobState = useRef<KnobState>({ selected: 0, anchor: null });
  const lastKnob = useRef(knob.normalized);
  const lastBtn = useRef(button.normalized > 0.5);
  const shown = useRef<Rgb>([...levels] as Rgb);
  const topBox = useRef<HTMLDivElement>(null);
  const dialBox = useRef<HTMLDivElement>(null);
  const band = useRef({ key: '', top: 0, bottom: 0 });

  const select = useCallback((i: number) => {
    knobState.current = selectChannel(knobState.current, i, lastKnob.current);
    setSel(i);
  }, []);

  // the kit knob drives the selected light
  useEffect(() => {
    const k = knob.normalized;
    if (Math.abs(k - lastKnob.current) < 1e-4) return;
    lastKnob.current = k;
    const r = applyKnob(knobState.current, levelsRef.current, k);
    knobState.current = r.state;
    if (r.levels !== levelsRef.current) setLevels(r.levels);
  }, [knob.normalized]);

  // the kit button picks the next light
  useEffect(() => {
    const down = button.normalized > 0.5;
    if (down && !lastBtn.current) {
      knobState.current = nextChannel(knobState.current, lastKnob.current);
      setSel(knobState.current.selected);
    }
    lastBtn.current = down;
  }, [button.normalized]);

  // the board shows the mix on all nine lights, the picked lamp on the knob ring, and beeps the lamp's pitch when picked
  const boardRef = useRef(board);
  boardRef.current = board;
  const selRef = useRef(sel);
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current && sel !== selRef.current) pendingBeep.current = { f: CHANNEL_BEEP_HZ[sel]!, ms: 90 };
    mounted.current = true;
    selRef.current = sel;
  }, [sel]);
  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

  const setLevel = (i: number, v: number) =>
    setLevels((l) => {
      const n: Rgb = [...l] as Rgb;
      n[i] = Math.min(1, Math.max(0, v));
      return n;
    });

  const draw = (f: CanvasFrame) => {
    const { ctx, width: w, height: h, time, dt } = f;
    const lv = levelsRef.current;
    if (running) {
      const p = pickerLights(lv, selRef.current);
      boardRef.current.show({
        lights: mixLights(lv),
        ring: p.ring,
        buttons: [p.next, null],
        beep: pendingBeep.current ?? undefined,
        screen: mixScreen(lv, selRef.current),
      });
      pendingBeep.current = null;
    }
    // lamps ease to their level like real dimmers
    const sh = shown.current;
    const k = dt > 0 && !f.reduced ? 1 - Math.exp(-dt * 14) : 1;
    for (let i = 0; i < 3; i++) sh[i] = sh[i]! + (lv[i]! - sh[i]!) * k;

    const narrow = w < 600;
    const lensW = narrow ? 30 : 40;
    // The scene sits in the band between the readout and the dials. On short screens (a phone turned sideways)
    // the dials shrink, so the band is measured from them instead of the usual fixed margins.
    const sizeKey = `${w}x${h}`;
    if (band.current.key !== sizeKey) {
      let top = narrow ? 84 : 92;
      let bottom = h - (narrow ? 166 : 186);
      const cv = ctx.canvas.getBoundingClientRect();
      const tb = topBox.current?.getBoundingClientRect();
      const db = dialBox.current?.getBoundingClientRect();
      if (h < 480 && tb && db && db.height > 0) {
        top = Math.round(tb.bottom - cv.top + 22);
        bottom = Math.round(db.top - cv.top - 10);
        if (bottom - top < 100) bottom = Math.min(h - 8, top + 100);
      }
      band.current = { key: sizeKey, top, bottom };
    }
    const { top, bottom } = band.current;
    const key = `${w}x${h}@${f.dpr}|${top}|${bottom}`;
    if (!sceneCache || sceneCache.key !== key) {
      const g = stageGeom(w, top, bottom);
      const kq = Math.min(f.dpr, PHONE ? 1.25 : 1.5);
      const [bg, bgc] = offscreen(w, h, kq);
      paintBackground(bgc, w, h, g);
      const layers = LAMPS.map((_, i) => {
        const [c, cc] = offscreen(w, h, kq);
        paintLamp(cc, i, w, h, g, lensW);
        return c;
      });
      const [fg, fgc] = offscreen(w, h, kq);
      paintForeground(fgc, w, h, g, lensW);
      sceneCache = { key, bg, layers, fg, g };
    }
    const S = sceneCache;
    const g = S.g;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(S.bg, 0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      if (sh[i]! < 0.004) continue;
      ctx.globalAlpha = Math.min(1, sh[i]!);
      ctx.drawImage(S.layers[i]!, 0, 0, w, h);
    }
    // dust drifting through the beams
    const motes = f.reduced ? 0 : MOTES.length;
    for (let m = 0; m < motes; m++) {
      const d = MOTES[m]!;
      const I = sh[d.lamp]!;
      if (I < 0.05) continue;
      const [lx, ly] = g.lamps[d.lamp]!;
      const [px, py] = g.pools[d.lamp]!;
      const t = (d.y + time * 0.012 * d.s) % 1;
      const x = lx + (px - lx) * t + (d.x - 0.5) * g.R * 1.2 * t + Math.sin(time * 0.3 * d.s + d.p) * 6;
      const y = ly + (py - ly) * t;
      ctx.globalAlpha = I * (0.25 + 0.25 * Math.sin(time * 0.8 + d.p)) * (1 - t * 0.6);
      ctx.fillStyle = toCss(LAMPS[d.lamp]!.map((v) => 0.55 + v * 0.45) as Rgb);
      ctx.fillRect(x, y, d.s * 1.6, d.s * 1.6);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(S.fg, 0, 0, w, h);
    // lens glow
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const I = sh[i]!;
      if (I < 0.01) continue;
      const [lx, ly] = g.lamps[i]!;
      const [px, py] = g.pools[i]!;
      const ang = Math.atan2(py - ly, px - lx) - Math.PI / 2;
      const rg = ctx.createRadialGradient(lx, ly, 0, lx, ly, lensW * 1.3);
      rg.addColorStop(0, toCss(LAMPS[i]!.map((v) => 0.6 + v * 0.4) as Rgb, 0.9 * I));
      rg.addColorStop(0.25, toCss(LAMPS[i]!, 0.55 * I));
      rg.addColorStop(1, toCss(LAMPS[i]!, 0));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(lx, ly, lensW * 1.3, 0, 7);
      ctx.fill();
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.fillStyle = toCss(LAMPS[i]!.map((v) => 0.5 + v * 0.5) as Rgb, Math.min(1, 0.3 + I));
      ctx.beginPath();
      ctx.ellipse(0, 0, lensW * 0.4, lensW * 0.1, 0, 0, 7);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const { ref, invalidate } = useCanvas2D(draw, { running, maxDpr: PHONE ? 1.25 : 2 });
  // repaint when levels change while paused
  useEffect(() => invalidate(), [levels, invalidate]);

  const hex = toHex(levels);
  const wl = dominantWavelength(levels);
  const name = colourName(levels);
  const hasNm = wl.kind === 'spectral' || wl.kind === 'purple';
  const wlValue = hasNm ? Math.round(wl.nm) : wl.kind === 'white' ? 'White' : 'No light';

  return (
    <div className="cm-stage">
      <canvas ref={ref} className="cm-canvas" role="img" aria-label={`Red, green and blue spotlights on a stage, mixing to ${name}`} />
      <div className="cm-top" ref={topBox}>
        <span className="cm-disc" style={{ background: toCss(levels) }} aria-hidden="true" />
        <div className="cm-read">
          <span className="cm-k">Mix</span>
          <span className="cm-v">{hex}</span>
        </div>
        <div className="cm-read">
          <span className="cm-k">{wl.kind === 'purple' ? 'Complement' : 'Wavelength'}</span>
          <span className="cm-v">
            {wlValue}
            {hasNm && <small>nm</small>}
          </span>
        </div>
      </div>
      <div className="cm-dials" ref={dialBox} role="group" aria-label="Spotlight dimmers">
        {CHANNELS.map((ch, i) => (
          <Dial
            key={ch}
            name={ch}
            colour={DIAL_COLOURS[i]!}
            level={levels[i]!}
            selected={sel === i}
            disabled={!running}
            mixName={name}
            onSelect={() => select(i)}
            onChange={(v) => setLevel(i, v)}
          />
        ))}
      </div>
    </div>
  );
}

interface DialProps {
  name: string;
  colour: string;
  level: number;
  selected: boolean;
  disabled: boolean;
  mixName: string;
  onSelect(): void;
  onChange(v: number): void;
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
}
function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}
const TICKS = Array.from({ length: 11 }, (_, i) => -135 + i * 27);

function Dial({ name, colour, level, selected, disabled, mixName, onSelect, onChange }: DialProps) {
  const ref = useRef<HTMLDivElement>(null);
  const levelRef = useRef(level);
  levelRef.current = level;
  const drag = useRef(-1);

  const fromEvent = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    onChange(levelFromPointer(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), levelRef.current));
  };
  const ang = dialAngle(level);
  const [px0, py0] = polar(50, 50, 14, ang);
  const [px1, py1] = polar(50, 50, 27, ang);
  const byte = Math.round(level * 255);
  return (
    <div className={`cm-dial ${selected ? 'sel' : ''}`} style={{ ['--c' as string]: colour }}>
      <div
        ref={ref}
        className="cm-knob"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${name} light`}
        aria-valuemin={0}
        aria-valuemax={255}
        aria-valuenow={byte}
        aria-valuetext={`${byte} of 255, mix ${mixName}`}
        onPointerDown={(e) => {
          if (disabled) return;
          drag.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          onSelect();
          fromEvent(e);
        }}
        onPointerMove={(e) => {
          if (e.pointerId === drag.current) fromEvent(e);
        }}
        onPointerUp={() => (drag.current = -1)}
        onPointerCancel={() => (drag.current = -1)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.2 : 0.05;
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(level + step);
          else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(level - step);
          else if (e.key === 'Home') onChange(0);
          else if (e.key === 'End') onChange(1);
          else return;
          e.preventDefault();
          onSelect();
        }}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <radialGradient id={`cm-cap-${name}`} cx="40%" cy="32%" r="75%">
              <stop offset="0" stopColor="#5b6068" />
              <stop offset="0.55" stopColor="#2a2d33" />
              <stop offset="1" stopColor="#121417" />
            </radialGradient>
          </defs>
          {TICKS.map((a) => {
            const [x0, y0] = polar(50, 50, 44, a);
            const [x1, y1] = polar(50, 50, 47.5, a);
            return <line key={a} x1={x0} y1={y0} x2={x1} y2={y1} className="cm-tick" />;
          })}
          <path d={arc(50, 50, 40, -135, 135)} className="cm-track" />
          {level > 0.005 && <path d={arc(50, 50, 40, -135, ang)} className="cm-fill" />}
          <circle cx="50" cy="50" r="32" className="cm-skirt" />
          <circle cx="50" cy="50" r="29" fill={`url(#cm-cap-${name})`} className="cm-cap" />
          <line x1={px0} y1={py0} x2={px1} y2={py1} className="cm-pointer" />
        </svg>
      </div>
      <span className="cm-name">
        {name} <b>{byte}</b>
      </span>
    </div>
  );
}
