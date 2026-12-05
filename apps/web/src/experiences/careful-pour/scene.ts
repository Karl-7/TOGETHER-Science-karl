// Drawing for the Careful pour scene: lab backdrop, bench, glass beaker with layered liquid, jug, stream.
// Pure canvas helpers shared by the full stage and the looping card.
import { CELLS, FOAM_H, cellColor, liquidAt, type PourState } from './model';

type Ctx = CanvasRenderingContext2D;

export interface Geo {
  w: number;
  h: number;
  bx: number;
  bw: number;
  bh: number;
  top: number;
  bottom: number;
  wall: number;
  innerL: number;
  innerR: number;
  innerTop: number;
  innerBottom: number;
  innerH: number;
  benchY: number;
  lipX: number;
  lipY: number;
  jw: number;
  jh: number;
  /** Pixels per "design unit" (used for particle speeds and sizes). */
  u: number;
}

export function makeGeo(w: number, h: number): Geo {
  const benchY = h * 0.78;
  const bh = Math.min(h * 0.5, w * 0.78, 460);
  const bw = Math.min((w - 16) / 2.3, bh * 0.82, 350);
  const bx = (w - bw * 2.24) / 2 + bw * 1.74;
  const wall = Math.max(3, bw * 0.032);
  const top = benchY - bh;
  const innerBottom = benchY - wall * 2.6;
  const innerTop = top + wall * 0.4;
  return {
    w,
    h,
    bx,
    bw,
    bh,
    top,
    bottom: benchY,
    wall,
    innerL: bx - bw / 2 + wall,
    innerR: bx + bw / 2 - wall,
    innerTop,
    innerBottom,
    innerH: innerBottom - innerTop,
    benchY,
    lipX: bx - bw * 0.6,
    lipY: top - bh * 0.12,
    jw: bw * 0.8,
    jh: bw * 0.98,
    u: bw / 280,
  };
}

export const rgb = (c: readonly number[], a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const lighten = (c: readonly number[], t: number): [number, number, number] => [
  Math.round(c[0]! + (255 - c[0]!) * t),
  Math.round(c[1]! + (255 - c[1]!) * t),
  Math.round(c[2]! + (255 - c[2]!) * t),
];
const darken = (c: readonly number[], t: number): [number, number, number] => [
  Math.round(c[0]! * (1 - t)),
  Math.round(c[1]! * (1 - t)),
  Math.round(c[2]! * (1 - t)),
];
export { lighten, darken };

/* ---------- surface waves ---------- */

export const WAVE_N = 36;
export interface Waves {
  h: Float32Array;
  v: Float32Array;
}
export const makeWaves = (): Waves => ({ h: new Float32Array(WAVE_N), v: new Float32Array(WAVE_N) });

export function stepWaves(w: Waves, dt: number, calm = 1) {
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const d = dt / steps;
  for (let s = 0; s < steps; s++) {
    for (let j = 0; j < WAVE_N; j++) {
      const l = w.h[j === 0 ? 1 : j - 1];
      const r = w.h[j === WAVE_N - 1 ? WAVE_N - 2 : j + 1];
      w.v[j]! += ((l! + r! - 2 * w.h[j]!) * 900 - w.v[j]! * (2.2 * calm)) * d;
    }
    for (let j = 0; j < WAVE_N; j++) w.h[j]! += w.v[j]! * d;
  }
}
/** Kick the surface at fraction x (0..1 across the beaker). */
export function kickWaves(w: Waves, x: number, impulse: number) {
  const c = x * (WAVE_N - 1);
  for (let j = 0; j < WAVE_N; j++) {
    const d = (j - c) / 2.4;
    w.v[j]! += impulse * Math.exp(-d * d);
  }
}
export const waveAt = (w: Waves, x: number) => {
  const c = Math.max(0, Math.min(1, x)) * (WAVE_N - 1);
  const a = Math.floor(c);
  const b = Math.min(WAVE_N - 1, a + 1);
  return w.h[a]! + (w.h[b]! - w.h[a]!) * (c - a);
};

/* ---------- backdrop and bench ---------- */

export function drawBackdrop(ctx: Ctx, g: Geo, time: number) {
  const { w, h, benchY } = g;
  const wall = ctx.createLinearGradient(0, 0, 0, benchY);
  wall.addColorStop(0, '#d9efff');
  wall.addColorStop(1, '#fff3df');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, w, benchY);
  // soft window light
  const glow = ctx.createRadialGradient(w * 0.2, h * 0.12, 0, w * 0.2, h * 0.12, Math.max(w, h) * 0.6);
  glow.addColorStop(0, 'rgba(255,255,255,.75)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, benchY);
  // pale flasks on a shelf far behind
  const shelfY = benchY - g.bh * 0.98;
  ctx.fillStyle = 'rgba(190,150,100,.22)';
  ctx.fillRect(0, shelfY, w, Math.max(3, g.u * 5));
  const flask = (x: number, s: number, col: string) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x - s * 0.12, shelfY);
    ctx.lineTo(x - s * 0.12, shelfY - s * 0.4);
    ctx.lineTo(x - s * 0.5, shelfY - s * 0.02);
    ctx.lineTo(x + s * 0.5, shelfY - s * 0.02);
    ctx.lineTo(x + s * 0.12, shelfY - s * 0.4);
    ctx.lineTo(x + s * 0.12, shelfY);
    ctx.closePath();
    ctx.fill();
  };
  if (shelfY > 40) {
    flask(w * 0.12, g.bw * 0.34, 'rgba(120,190,240,.22)');
    flask(w * 0.84, g.bw * 0.28, 'rgba(240,170,90,.22)');
    flask(w * 0.93, g.bw * 0.22, 'rgba(120,200,120,.2)');
  }
  // drifting dust motes
  for (let i = 0; i < 8; i++) {
    const x = ((i * 0.137 + time * 0.004 * (1 + (i % 3))) % 1) * w;
    const y = (0.1 + ((i * 0.31) % 0.6)) * benchY;
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath();
    ctx.arc(x, y + Math.sin(time * 0.6 + i) * 6, 1.5 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }
  // bench
  const topH = (h - benchY) * 0.42;
  const bt = ctx.createLinearGradient(0, benchY, 0, benchY + topH);
  bt.addColorStop(0, '#f6dcae');
  bt.addColorStop(1, '#ecc78e');
  ctx.fillStyle = bt;
  ctx.fillRect(0, benchY, w, topH);
  ctx.fillStyle = '#c98b4a';
  ctx.fillRect(0, benchY + topH, w, h - benchY - topH);
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fillRect(0, benchY, w, 2);
  ctx.fillStyle = 'rgba(120,70,20,.18)';
  ctx.fillRect(0, benchY + topH, w, 3);
}

export function drawShadow(ctx: Ctx, g: Geo) {
  const grad = ctx.createRadialGradient(g.bx + g.bw * 0.08, g.benchY + 3, 0, g.bx + g.bw * 0.08, g.benchY + 3, g.bw * 0.7);
  grad.addColorStop(0, 'rgba(90,50,10,.32)');
  grad.addColorStop(1, 'rgba(90,50,10,0)');
  ctx.save();
  ctx.translate(0, g.benchY + 3);
  ctx.scale(1, 0.16);
  ctx.translate(0, -(g.benchY + 3));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(g.bx + g.bw * 0.08, g.benchY + 3, g.bw * 0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* ---------- beaker ---------- */

function innerPath(ctx: Ctx, g: Geo) {
  const rb = g.bw * 0.07;
  ctx.beginPath();
  ctx.moveTo(g.innerL, g.innerTop);
  ctx.lineTo(g.innerL, g.innerBottom - rb);
  ctx.quadraticCurveTo(g.innerL, g.innerBottom, g.innerL + rb, g.innerBottom);
  ctx.lineTo(g.innerR - rb, g.innerBottom);
  ctx.quadraticCurveTo(g.innerR, g.innerBottom, g.innerR, g.innerBottom - rb);
  ctx.lineTo(g.innerR, g.innerTop);
  ctx.closePath();
}

/** y of the (calm) liquid surface. */
export const surfaceY = (g: Geo, s: PourState) => g.innerBottom - s.volume * g.innerH;

/** Beaker back wall and the layered liquid, with waves on the surface rippling down. */
export function drawLiquid(ctx: Ctx, g: Geo, s: PourState, waves: Waves, sheen = -1) {
  ctx.save();
  innerPath(ctx, g);
  ctx.fillStyle = 'rgba(240,249,255,.62)';
  ctx.fill();
  ctx.clip();

  const iw = g.innerR - g.innerL;
  const xs: number[] = [];
  for (let j = 0; j < WAVE_N; j++) xs.push(g.innerL + (iw * j) / (WAVE_N - 1));
  let prev = new Float32Array(WAVE_N).fill(g.innerBottom + 2);
  let y = g.innerBottom;
  let top = -1;
  for (let i = CELLS - 1; i >= 0; i--) {
    if (s.fill[i]! > 1e-9) {
      top = i;
      break;
    }
  }
  for (let i = 0; i <= top; i++) {
    const f = s.fill[i];
    if (f! <= 1e-9) continue;
    y -= f! * g.innerH;
    const depth = top - i;
    const fall = depth > 14 ? 0 : Math.exp(-depth * 0.22);
    const edge = new Float32Array(WAVE_N);
    for (let j = 0; j < WAVE_N; j++) edge[j] = Math.min(prev[j]! - 0.6, y - waves.h[j]! * fall);
    const c = cellColor(s, i);
    ctx.fillStyle = rgb(c, 0.97);
    ctx.beginPath();
    ctx.moveTo(xs[0]!, edge[0]!);
    for (let j = 1; j < WAVE_N; j++) ctx.lineTo(xs[j]!, edge[j]!);
    for (let j = WAVE_N - 1; j >= 0; j--) ctx.lineTo(xs[j]!, prev[j]! + 0.8);
    ctx.closePath();
    ctx.fill();
    prev = edge;
  }
  // gloss line on the surface
  if (top >= 0) {
    ctx.beginPath();
    for (let j = 0; j < WAVE_N; j++) (j ? ctx.lineTo : ctx.moveTo).call(ctx, xs[j]!, prev[j]!);
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = Math.max(1.5, g.u * 2.5);
    ctx.stroke();
  }
  // cylinder shading
  const sh = ctx.createLinearGradient(g.innerL, 0, g.innerR, 0);
  sh.addColorStop(0, 'rgba(255,255,255,.34)');
  sh.addColorStop(0.16, 'rgba(255,255,255,.06)');
  sh.addColorStop(0.7, 'rgba(0,0,40,0)');
  sh.addColorStop(1, 'rgba(0,0,50,.16)');
  ctx.fillStyle = sh;
  ctx.fillRect(g.innerL, g.innerTop, iw, g.innerH);
  // celebratory shine climbing the column
  if (sheen >= 0 && sheen <= 1) {
    const sy = g.innerBottom - sheen * g.innerH * 1.3;
    const band = ctx.createLinearGradient(0, sy + g.bh * 0.14, 0, sy - g.bh * 0.14);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, 'rgba(255,255,255,.55)');
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.fillRect(g.innerL, g.innerTop, iw, g.innerH);
  }
  ctx.restore();
}

/** Glass front: walls, rim, marks and highlights. */
export function drawGlass(ctx: Ctx, g: Geo) {
  const { bx, bw, top, bottom, wall } = g;
  const l = bx - bw / 2;
  const r = bx + bw / 2;
  const rb = bw * 0.09;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(l, top);
  ctx.lineTo(l, bottom - rb);
  ctx.quadraticCurveTo(l, bottom, l + rb, bottom);
  ctx.lineTo(r - rb, bottom);
  ctx.quadraticCurveTo(r, bottom, r, bottom - rb);
  ctx.lineTo(r, top);
  ctx.strokeStyle = 'rgba(150,208,232,.62)';
  ctx.lineWidth = wall * 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(70,130,170,.5)';
  ctx.lineWidth = Math.max(1.2, g.u * 1.6);
  ctx.stroke();
  // thick glass base
  ctx.fillStyle = 'rgba(190,230,246,.75)';
  ctx.fillRect(l + wall, bottom - wall * 2.7, bw - wall * 2, wall * 1.7);
  // rim lip
  ctx.strokeStyle = 'rgba(70,130,170,.55)';
  ctx.lineWidth = Math.max(2, g.u * 3);
  ctx.beginPath();
  ctx.moveTo(l - wall * 1.4, top);
  ctx.lineTo(l + wall * 1.2, top);
  ctx.moveTo(r + wall * 1.4, top);
  ctx.lineTo(r - wall * 1.2, top);
  ctx.stroke();
  // volume marks, no numbers
  ctx.strokeStyle = 'rgba(40,90,130,.5)';
  ctx.lineWidth = Math.max(1.4, g.u * 2);
  for (let i = 1; i <= 5; i++) {
    const y = g.innerBottom - (g.innerH * i) / 6;
    const long = i % 2 === 1;
    ctx.beginPath();
    ctx.moveTo(r - wall, y);
    ctx.lineTo(r - wall - bw * (long ? 0.13 : 0.08), y);
    ctx.stroke();
  }
  // highlights
  ctx.strokeStyle = 'rgba(255,255,255,.8)';
  ctx.lineWidth = Math.max(3, bw * 0.035);
  ctx.beginPath();
  ctx.moveTo(l + bw * 0.1, top + bh(g, 0.1));
  ctx.lineTo(l + bw * 0.1, top + bh(g, 0.62));
  ctx.stroke();
  ctx.lineWidth = Math.max(2, bw * 0.016);
  ctx.beginPath();
  ctx.moveTo(l + bw * 0.1, top + bh(g, 0.7));
  ctx.lineTo(l + bw * 0.1, top + bh(g, 0.76));
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.4)';
  ctx.lineWidth = Math.max(2, bw * 0.02);
  ctx.beginPath();
  ctx.moveTo(r - bw * 0.075, top + bh(g, 0.12));
  ctx.lineTo(r - bw * 0.075, top + bh(g, 0.45));
  ctx.stroke();
  ctx.restore();
}
const bh = (g: Geo, f: number) => g.bh * f;

/* ---------- foam ---------- */

const FOAM_N = 110;
const foamSeed = Array.from({ length: FOAM_N }, (_, i) => {
  const a = Math.sin(i * 12.9898) * 43758.5453;
  const b = Math.sin(i * 78.233) * 12345.6789;
  const c = Math.sin(i * 39.346) * 9876.54321;
  return { x: a - Math.floor(a), y: b - Math.floor(b), r: c - Math.floor(c) };
});

export function drawFoam(ctx: Ctx, g: Geo, s: PourState, top: readonly number[], time: number) {
  if (s.foam < 0.03) return;
  const n = Math.min(FOAM_N, Math.floor(s.foam * 95));
  const foamH = s.foam * FOAM_H * g.innerH;
  const baseY = surfaceY(g, s);
  const iw = g.innerR - g.innerL;
  const tint = lighten(top, 0.55);
  for (let i = 0; i < n; i++) {
    const p = foamSeed[i] as { x: number; y: number; r: number };
    const edge = 1 - Math.pow(2 * p.x - 1, 2) * 0.55;
    const r = g.bw * (0.022 + p.r * 0.04);
    const x = g.innerL + r + p.x * (iw - 2 * r);
    const y = baseY - p.y * foamH * edge + Math.sin(time * 2 + i) * 0.8;
    ctx.beginPath();
    ctx.arc(x, Math.max(g.top - g.bw * 0.08, y), r, 0, Math.PI * 2);
    ctx.fillStyle = rgb(tint, 0.92);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.fill();
  }
}

/* ---------- jug and stream ---------- */

function jugPath(ctx: Ctx, jw: number, jh: number) {
  const r = jw * 0.16;
  const rx = -jw * 0.1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-jw, 0);
  ctx.lineTo(-jw, jh - r);
  ctx.quadraticCurveTo(-jw, jh, -jw + r, jh);
  ctx.lineTo(rx - r, jh);
  ctx.quadraticCurveTo(rx, jh, rx, jh - r);
  ctx.lineTo(rx, jh * 0.2);
  ctx.quadraticCurveTo(rx + jw * 0.01, jh * 0.08, 0, 0);
  ctx.closePath();
}

export interface JugLook {
  angle: number;
  /** Colour of the liquid inside. */
  color: readonly number[];
  /** 0..1 how full. */
  fill: number;
  /** 0..1 tip amount, for moving the liquid toward the lip. */
  tip: number;
  /** Show the grab handle with a pulse (time in seconds). */
  handle?: number;
}

export function drawJug(ctx: Ctx, g: Geo, look: JugLook) {
  const { jw, jh } = g;
  ctx.save();
  // soft shadow on the bench stays under the upright jug
  ctx.translate(g.lipX, g.lipY);
  ctx.rotate(look.angle);
  // handle
  ctx.strokeStyle = 'rgba(100,170,210,.9)';
  ctx.lineWidth = jw * 0.075;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-jw, jh * 0.2);
  ctx.bezierCurveTo(-jw * 1.42, jh * 0.18, -jw * 1.42, jh * 0.7, -jw, jh * 0.68);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.5)';
  ctx.lineWidth = jw * 0.02;
  ctx.beginPath();
  ctx.moveTo(-jw * 1.03, jh * 0.24);
  ctx.bezierCurveTo(-jw * 1.34, jh * 0.22, -jw * 1.34, jh * 0.64, -jw * 1.03, jh * 0.64);
  ctx.stroke();
  // glass body
  jugPath(ctx, jw, jh);
  ctx.fillStyle = 'rgba(236,247,255,.8)';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.rotate(-look.angle);
  const base = jh * (0.14 + 0.74 * (1 - look.fill));
  const lvl = base * (1 - 0.88 * Math.pow(look.tip, 0.7)) + jh * 0.02;
  ctx.fillStyle = rgb(look.color, 0.97);
  ctx.fillRect(-jw * 3, lvl, jw * 4, jh * 4);
  ctx.fillStyle = 'rgba(255,255,255,.6)';
  ctx.fillRect(-jw * 3, lvl, jw * 4, Math.max(1.5, jw * 0.012));
  ctx.rotate(look.angle);
  const sh = ctx.createLinearGradient(-jw, 0, -jw * 0.1, 0);
  sh.addColorStop(0, 'rgba(255,255,255,.4)');
  sh.addColorStop(0.2, 'rgba(255,255,255,.05)');
  sh.addColorStop(1, 'rgba(0,0,50,.14)');
  ctx.fillStyle = sh;
  ctx.fillRect(-jw, 0, jw, jh);
  ctx.restore();
  jugPath(ctx, jw, jh);
  ctx.lineWidth = Math.max(2, jw * 0.035);
  ctx.strokeStyle = 'rgba(80,150,190,.8)';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = Math.max(2, jw * 0.04);
  ctx.beginPath();
  ctx.moveTo(-jw * 0.9, jh * 0.12);
  ctx.lineTo(-jw * 0.9, jh * 0.55);
  ctx.stroke();
  if (look.handle !== undefined) {
    // grab handle: an orange knob with a curved arrow, so it is clear the jug can be dragged
    const pulse = 1 + 0.08 * Math.sin(look.handle * 4);
    const r = jw * 0.17 * pulse;
    const hx = -jw * 0.5;
    const hy = jh * 0.66;
    ctx.fillStyle = 'rgba(232,89,12,.96)';
    ctx.shadowColor = 'rgba(120,40,0,.35)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(2.5, r * 0.18);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(hx, hy, r * 0.5, Math.PI * 1.1, Math.PI * 2.0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(hx + r * 0.5 + r * 0.22, hy - r * 0.18);
    ctx.lineTo(hx + r * 0.5, hy + r * 0.08);
    ctx.lineTo(hx + r * 0.5 - r * 0.28, hy - r * 0.16);
    ctx.stroke();
  }
  ctx.restore();
}

/** Local-space point of the jug's lip after rotation (it is the pivot, so it does not move). */
export const lipPoint = (g: Geo) => ({ x: g.lipX, y: g.lipY });

/** Where the stream lands, as a function of how hard it is poured. */
export const landingX = (g: Geo, rate: number) => g.bx - g.bw * 0.14 + (rate - 0.5) * g.bw * 0.1;

export function drawStream(
  ctx: Ctx,
  g: Geo,
  color: readonly number[],
  thick: number,
  endY: number,
  endX: number,
  time: number,
  turb: number,
) {
  const N = 22;
  const x0 = g.lipX;
  const y0 = g.lipY;
  const H = Math.max(1, endY - y0);
  const pts: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const wob = Math.sin(time * 16 + t * 8) * thick * 0.12 * (0.25 + turb);
    pts.push([x0 + (endX - x0) * (1 - (1 - t) * (1 - t)) + wob, y0 + H * t * t]);
  }
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < N; i++) {
    const t = i / N;
    ctx.beginPath();
    ctx.moveTo(pts[i]![0], pts[i]![1]);
    ctx.lineTo(pts[i + 1]![0], pts[i + 1]![1]);
    ctx.lineWidth = thick * (1 - 0.4 * t);
    ctx.strokeStyle = rgb(color, 0.96);
    ctx.stroke();
  }
  ctx.strokeStyle = rgb(lighten(color, 0.6), 0.65);
  for (let i = 0; i < N; i++) {
    const t = i / N;
    ctx.beginPath();
    ctx.moveTo(pts[i]![0] - thick * 0.18, pts[i]![1]);
    ctx.lineTo(pts[i + 1]![0] - thick * 0.18, pts[i + 1]![1]);
    ctx.lineWidth = Math.max(1, thick * 0.24 * (1 - 0.4 * t));
    ctx.stroke();
  }
  ctx.restore();
}

export const liquidColor = (stage: number) => liquidAt(stage).color;
