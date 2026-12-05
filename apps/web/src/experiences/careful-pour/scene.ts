// Drawing for the careful pour bench: a borosilicate beaker on a lab bench, a pouring beaker above it, the stream,
// the layered column, droplets and bubbles. Static glass and bench are painted once into layers and reused.
import { JUG_HEIGHT_PER_WIDTH, CAPACITY, CELL, CELLS, LIQUIDS, fillOf, mixColor, topCell, type Liquid, type PourState } from './model';

export type RGB = readonly [number, number, number] | readonly number[];
export const rgba = (c: RGB, a = 1) => `rgba(${Math.round(c[0]!)},${Math.round(c[1]!)},${Math.round(c[2]!)},${a.toFixed(3)})`;
export const lighten = (c: RGB, k: number): [number, number, number] => [
  c[0]! + (255 - c[0]!) * k,
  c[1]! + (255 - c[1]!) * k,
  c[2]! + (255 - c[2]!) * k,
];
export const darken = (c: RGB, k: number): [number, number, number] => [c[0]! * (1 - k), c[1]! * (1 - k), c[2]! * (1 - k)];

export interface Geo {
  w: number;
  h: number;
  u: number;
  benchY: number;
  cx: number;
  bw: number;
  t: number;
  iL: number;
  iR: number;
  iw: number;
  rimY: number;
  botY: number;
  fullH: number;
  ry: number;
  lipX: number;
  lipY: number;
  jw: number;
  jh: number;
}

/** Lay the bench out for a stage of w x h, leaving `bar` px at the bottom for controls. */
export function makeGeo(w: number, h: number, bar = 0, top = 0): Geo {
  const portrait = h > w * 1.1;
  const benchY = h - Math.max(bar, h * 0.1);
  const avail = benchY - top;
  const bh = Math.max(80, Math.min(avail * (portrait ? 0.6 : 0.66), (portrait ? w * 0.6 : w * 0.34) * 1.25));
  const bw = bh * 0.8;
  const cx = portrait ? w * 0.42 : w * 0.46;
  const t = Math.max(2, bw * 0.02);
  const botY = benchY - bh * 0.055;
  const rimY = benchY - bh;
  const iL = cx - bw / 2 + t;
  const iR = cx + bw / 2 - t;
  const jw = bw * (portrait ? 0.4 : 0.44);
  const jh = jw * JUG_HEIGHT_PER_WIDTH;
  return {
    w,
    h,
    u: bw / 400,
    benchY,
    cx,
    bw,
    t,
    iL,
    iR,
    iw: iR - iL,
    rimY,
    botY,
    fullH: (botY - rimY) * 0.84,
    ry: bw * 0.075,
    lipX: iR - (iR - iL) * 0.2,
    lipY: rimY - jh * 0.72,
    jw,
    jh,
  };
}

export const levelY = (g: Geo, ml: number) => g.botY - (ml / CAPACITY) * g.fullH;

/* ------------------------------------------------------------------ static layers */

function layer(cache: { c: HTMLCanvasElement | null; key: string }, key: string, w: number, h: number, dpr: number) {
  if (cache.c && cache.key === key) return null;
  const c = cache.c ?? document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  cache.c = c;
  cache.key = key;
  const lc = c.getContext('2d');
  lc?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return lc;
}

export interface Layers {
  back: { c: HTMLCanvasElement | null; key: string };
  front: { c: HTMLCanvasElement | null; key: string };
}
export const makeLayers = (): Layers => ({ back: { c: null, key: '' }, front: { c: null, key: '' } });

/** Wall, bench, the beaker's shadow and the far side of the glass. */
export function paintBack(ctx: CanvasRenderingContext2D, g: Geo) {
  const { w, h, benchY, cx, bw, ry, rimY, botY, iL, iR } = g;
  const wall = ctx.createLinearGradient(0, 0, 0, benchY);
  wall.addColorStop(0, '#eeede9');
  wall.addColorStop(1, '#e2e0da');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, w, benchY);
  // Soft light pool on the wall behind the beaker.
  const pool = ctx.createRadialGradient(cx, benchY - bw * 0.5, 0, cx, benchY - bw * 0.5, bw * 1.4);
  pool.addColorStop(0, 'rgba(255,255,255,0.55)');
  pool.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, w, benchY);
  // Bench: matte resin top with a lit front edge.
  const bench = ctx.createLinearGradient(0, benchY, 0, h);
  bench.addColorStop(0, '#d6d3cc');
  bench.addColorStop(0.08, '#cfccc4');
  bench.addColorStop(1, '#bdb9b0');
  ctx.fillStyle = bench;
  ctx.fillRect(0, benchY, w, h - benchY);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillRect(0, benchY, w, 1);
  ctx.fillStyle = 'rgba(60,50,40,0.08)';
  ctx.fillRect(0, benchY - 1, w, 1);
  // Contact shadow.
  ctx.save();
  ctx.translate(cx + bw * 0.04, benchY + 2);
  ctx.scale(1, 0.16);
  const sh = ctx.createRadialGradient(0, 0, 0, 0, 0, bw * 0.72);
  sh.addColorStop(0, 'rgba(40,36,30,0.30)');
  sh.addColorStop(0.6, 'rgba(40,36,30,0.12)');
  sh.addColorStop(1, 'rgba(40,36,30,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(0, 0, bw * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Far wall of the glass, faintly tinted.
  ctx.fillStyle = 'rgba(214,232,236,0.28)';
  ctx.beginPath();
  ctx.moveTo(iL, rimY);
  ctx.lineTo(iL, botY);
  ctx.ellipse(cx, botY, (iR - iL) / 2, ry, 0, Math.PI, 0, true);
  ctx.lineTo(iR, rimY);
  ctx.ellipse(cx, rimY, (iR - iL) / 2, ry, 0, 0, Math.PI, true);
  ctx.fill();
  ctx.strokeStyle = 'rgba(110,135,145,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(cx, rimY, (iR - iL) / 2, ry, 0, Math.PI, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, botY, (iR - iL) / 2, ry, 0, Math.PI, 0);
  ctx.stroke();
}

/** Near side of the glass: walls, thick base, rolled rim with spout, refraction highlights and printed scale. */
export function paintFront(ctx: CanvasRenderingContext2D, g: Geo) {
  const { cx, bw, t, ry, rimY, botY, benchY, iL, iR, iw } = g;
  const L = cx - bw / 2;
  const R = cx + bw / 2;
  // Thick base: a slab of glass that bends the light.
  const base = ctx.createLinearGradient(0, botY, 0, benchY);
  base.addColorStop(0, 'rgba(190,215,222,0.45)');
  base.addColorStop(0.5, 'rgba(235,245,247,0.55)');
  base.addColorStop(1, 'rgba(150,180,188,0.5)');
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.moveTo(L, botY);
  ctx.ellipse(cx, botY, bw / 2, ry * 1.05, 0, Math.PI, 0, true);
  ctx.lineTo(R, benchY - ry * 0.6);
  ctx.ellipse(cx, benchY - ry * 0.6, bw / 2, ry * 0.9, 0, 0, Math.PI);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(cx, botY + 1, iw / 2, ry, 0, 0.15, Math.PI - 0.15);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(90,115,125,0.4)';
  ctx.beginPath();
  ctx.ellipse(cx, benchY - ry * 0.6, bw / 2, ry * 0.9, 0, 0, Math.PI);
  ctx.stroke();

  // Walls seen edge on look darker: a thin band of tinted glass either side.
  for (const [x0, dir] of [
    [L, 1],
    [R, -1],
  ] as const) {
    const gr = ctx.createLinearGradient(x0, 0, x0 + dir * t * 2.2, 0);
    gr.addColorStop(0, 'rgba(80,110,120,0.55)');
    gr.addColorStop(0.45, 'rgba(160,190,198,0.35)');
    gr.addColorStop(1, 'rgba(160,190,198,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(Math.min(x0, x0 + dir * t * 2.2), rimY, t * 2.2, botY - rimY + ry * 0.6);
  }
  // Refraction highlights: a broad soft streak left of centre and a crisp line near the right wall.
  const hx = iL + iw * 0.07;
  const hl = ctx.createLinearGradient(hx, 0, hx + iw * 0.09, 0);
  hl.addColorStop(0, 'rgba(255,255,255,0)');
  hl.addColorStop(0.35, 'rgba(255,255,255,0.42)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(hx, rimY + ry * 1.6, iw * 0.09, botY - rimY - ry * 2.2);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillRect(iR - iw * 0.045, rimY + ry * 2, Math.max(1, t * 0.5), botY - rimY - ry * 3);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(iR - iw * 0.11, rimY + ry * 2.4, iw * 0.025, botY - rimY - ry * 3.6);

  // Outline.
  ctx.strokeStyle = 'rgba(70,95,105,0.6)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(L, rimY);
  ctx.lineTo(L, benchY - ry * 0.6);
  ctx.moveTo(R, rimY);
  ctx.lineTo(R, benchY - ry * 0.6);
  ctx.stroke();

  // Rolled rim with a small pouring spout on the left.
  ctx.lineWidth = Math.max(2.5, t * 1.6);
  ctx.strokeStyle = 'rgba(205,224,230,0.85)';
  ctx.beginPath();
  ctx.ellipse(cx, rimY, bw / 2 - t * 0.4, ry, 0, 0, Math.PI);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(70,95,105,0.55)';
  ctx.beginPath();
  ctx.ellipse(cx, rimY, bw / 2, ry + t * 0.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.ellipse(cx, rimY - 1, bw / 2 - t, ry - 1, 0, Math.PI * 0.62, Math.PI * 0.92);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(150,175,184,0.8)';
  ctx.lineWidth = Math.max(2, t);
  ctx.beginPath();
  ctx.moveTo(L + t * 0.3, rimY + ry * 0.2);
  ctx.quadraticCurveTo(L - bw * 0.04, rimY - ry * 0.1, L - bw * 0.035, rimY - ry * 0.55);
  ctx.stroke();

  // Printed scale, every 25 mL, labelled every 100.
  const ink = 'rgba(38,48,56,0.72)';
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineCap = 'round';
  const fs = Math.max(9, Math.round(bw * 0.034));
  ctx.font = `600 ${fs}px var(--font-sans, system-ui, sans-serif)`;
  ctx.textBaseline = 'middle';
  for (let ml = 50; ml <= CAPACITY; ml += 25) {
    const y = levelY(g, ml);
    const major = ml % 100 === 0;
    const mid = ml % 50 === 0;
    const len = iw * (major ? 0.2 : mid ? 0.13 : 0.07);
    const x0 = cx - iw * 0.32;
    const sag = (x: number) => ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / (iw / 2)) ** 2));
    ctx.lineWidth = major ? 1.6 : 1.1;
    ctx.beginPath();
    ctx.moveTo(x0, y + sag(x0));
    ctx.quadraticCurveTo(x0 + len / 2, y + sag(x0 + len / 2) + 0.4, x0 + len, y + sag(x0 + len));
    ctx.stroke();
    if (major) ctx.fillText(String(ml), x0 + len + fs * 0.4, y + sag(x0 + len + fs));
  }
  ctx.font = `600 ${Math.round(fs * 0.95)}px var(--font-sans, system-ui, sans-serif)`;
  ctx.fillText('mL', cx - iw * 0.32, levelY(g, CAPACITY) - fs * 1.4 + ry);
}

export function drawLayer(ctx: CanvasRenderingContext2D, cache: { c: HTMLCanvasElement | null; key: string }, g: Geo, dpr: number, paint: (c: CanvasRenderingContext2D, g: Geo) => void) {
  const key = `${g.w}x${g.h}@${dpr}|${g.benchY}`;
  const lc = layer(cache, key, g.w, g.h, dpr);
  if (lc) paint(lc, g);
  if (cache.c) ctx.drawImage(cache.c, 0, 0, g.w, g.h);
}

/* ------------------------------------------------------------------ surface waves */

export const WAVE_N = 28;
export interface Waves {
  h: Float32Array;
  v: Float32Array;
}
export const makeWaves = (): Waves => ({ h: new Float32Array(WAVE_N), v: new Float32Array(WAVE_N) });
export function kickWaves(wv: Waves, u: number, amount: number) {
  const i = Math.max(1, Math.min(WAVE_N - 2, Math.round(u * (WAVE_N - 1))));
  wv.v[i]! += amount;
  wv.v[i - 1]! += amount * 0.5;
  wv.v[i + 1]! += amount * 0.5;
}
/** Damped wave equation across the surface; `damp` grows with viscosity. Returns true while anything moves. */
export function stepWaves(wv: Waves, dt: number, damp: number): boolean {
  if (dt <= 0) return false;
  const n = Math.min(4, Math.ceil(dt / 0.008));
  const d = dt / n;
  let moving = false;
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < WAVE_N; i++) {
      const l = wv.h[Math.max(0, i - 1)]!;
      const r = wv.h[Math.min(WAVE_N - 1, i + 1)]!;
      wv.v[i]! += (900 * (l + r - 2 * wv.h[i]!) - 14 * wv.h[i]! - damp * wv.v[i]!) * d;
    }
    for (let i = 0; i < WAVE_N; i++) wv.h[i]! += wv.v[i]! * d;
  }
  for (let i = 0; i < WAVE_N; i++) if (Math.abs(wv.h[i]!) > 0.05 || Math.abs(wv.v[i]!) > 0.5) moving = true;
  if (!moving) {
    wv.h.fill(0);
    wv.v.fill(0);
  }
  return moving;
}
const waveAt = (wv: Waves, u: number) => {
  const f = Math.max(0, Math.min(1, u)) * (WAVE_N - 1);
  const i = Math.floor(f);
  const j = Math.min(WAVE_N - 1, i + 1);
  return wv.h[i]! + (wv.h[j]! - wv.h[i]!) * (f - i);
};

/* ------------------------------------------------------------------ the column */

interface Seg {
  y0: number;
  y1: number;
  c: [number, number, number];
  a: number;
  cloudy: boolean;
  liquid: number;
}
const segs: Seg[] = [];
const seg = (y0: number, y1: number, c: [number, number, number], a: number, cloudy: boolean, liquid: number) => {
  const last = segs[segs.length - 1];
  if (
    last &&
    last.liquid === liquid &&
    last.cloudy === cloudy &&
    Math.abs(last.c[0] - c[0]) + Math.abs(last.c[1] - c[1]) + Math.abs(last.c[2] - c[2]) < 6 &&
    Math.abs(last.a - a) < 0.03
  ) {
    last.y1 = y1;
    return;
  }
  segs.push({ y0, y1, c, a, cloudy, liquid });
};

/** The liquid surface (centre line) in px, wave included, at horizontal fraction u. */
export const surfaceAt = (g: Geo, s: PourState, wv: Waves, u: number) => levelY(g, s.volume) + waveAt(wv, u);

/** Paint the column: layers (sub-cell sharp where settled, blended where stirred), depth shading, interfaces, meniscus. */
export function drawColumn(ctx: CanvasRenderingContext2D, g: Geo, s: PourState, wv: Waves, shade: { c: HTMLCanvasElement | null; key: string }, dpr: number) {
  if (s.volume < 0.05) return;
  const { cx, iL, iR, iw, ry, botY } = g;
  const cellPx = g.fullH / CELLS;
  const sy = levelY(g, s.volume);
  const top = topCell(s);
  segs.length = 0;
  for (let i = 0; i <= top; i++) {
    const f = fillOf(s, i);
    if (f <= 1e-6) continue;
    const yb = botY - i * cellPx;
    const d = s.disp[i]!;
    if (d > 0.3) {
      const m = mixColor(s, i);
      seg(yb, yb - (f / CELL) * cellPx, [m[0], m[1], m[2]], m[3], true, -1);
      continue;
    }
    // Settled: stack the liquids in the cell heavy to light so interfaces stay sharp below cell size.
    let y = yb;
    const m = mixColor(s, i);
    for (let c = 0; c < 3; c++) {
      const v = s.vol[i * 3 + c]!;
      if (v < 0.02) continue;
      const L = LIQUIDS[c]!;
      const k = d / 0.3;
      const col: [number, number, number] = [L.color[0] + (m[0] - L.color[0]) * k, L.color[1] + (m[1] - L.color[1]) * k, L.color[2] + (m[2] - L.color[2]) * k];
      const hpx = (v / CELL) * cellPx;
      seg(y, y - hpx, col, L.opacity + (m[3] - L.opacity) * k, false, c);
      y -= hpx;
    }
  }
  if (!segs.length) return;
  const n = 14;
  ctx.save();
  // Clip to the inside of the glass below the (wavy) surface.
  ctx.beginPath();
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    const x = iL + u * iw;
    const y = sy + waveAt(wv, u);
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(iR, botY);
  ctx.ellipse(cx, botY, iw / 2, ry, 0, 0, Math.PI);
  ctx.closePath();
  ctx.clip();
  const first = segs[0]!;
  first.y0 = botY + ry + 1;
  const lastSeg = segs[segs.length - 1]!;
  lastSeg.y1 = Math.min(lastSeg.y1, sy - ry * 1.5 - 8);
  for (const sg of segs) {
    ctx.fillStyle = rgba(sg.c, sg.a);
    const y1 = Math.round(sg.y1);
    ctx.fillRect(iL, y1, iw, Math.round(sg.y0) - y1);
  }
  // Light falls off with depth.
  const depth = ctx.createLinearGradient(0, sy, 0, botY + ry);
  depth.addColorStop(0, 'rgba(255,250,240,0.06)');
  depth.addColorStop(1, 'rgba(30,16,4,0.2)');
  ctx.fillStyle = depth;
  ctx.fillRect(iL, sy - ry * 2, iw, botY + ry * 3 - sy);
  // Cylinder shading (cached): darker towards the walls, a bright core where the glass focuses light.
  const key = `${Math.round(iw)}@${dpr}`;
  if (!shade.c || shade.key !== key) {
    const c = shade.c ?? document.createElement('canvas');
    c.width = Math.max(1, Math.round(iw * dpr));
    c.height = 4;
    const lc = c.getContext('2d');
    if (lc) {
      const gr = lc.createLinearGradient(0, 0, c.width, 0);
      gr.addColorStop(0, 'rgba(20,14,6,0.34)');
      gr.addColorStop(0.12, 'rgba(20,14,6,0.08)');
      gr.addColorStop(0.3, 'rgba(255,255,255,0.10)');
      gr.addColorStop(0.42, 'rgba(255,255,255,0.03)');
      gr.addColorStop(0.8, 'rgba(20,14,6,0.06)');
      gr.addColorStop(1, 'rgba(20,14,6,0.36)');
      lc.fillStyle = gr;
      lc.fillRect(0, 0, c.width, 4);
    }
    shade.c = c;
    shade.key = key;
  }
  ctx.drawImage(shade.c, iL, sy - ry * 2, iw, botY + ry * 3 - sy);
  // Interfaces between settled layers read as thin lenses.
  let drawn = 0;
  for (let k = 1; k < segs.length && drawn < 6; k++) {
    const a = segs[k - 1]!;
    const b = segs[k]!;
    if (a.cloudy || b.cloudy || a.liquid === b.liquid) continue;
    if (Math.abs(a.c[0] - b.c[0]) + Math.abs(a.c[1] - b.c[1]) + Math.abs(a.c[2] - b.c[2]) < 50) continue;
    const y = a.y1;
    if (y < sy + 3) continue;
    drawn++;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(30,20,10,0.16)';
    ctx.beginPath();
    ctx.ellipse(cx, y, iw / 2, ry, 0, Math.PI, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, y, iw / 2, ry, 0, 0.08, Math.PI - 0.08);
    ctx.stroke();
  }
  ctx.restore();

  // The surface: a disc seen from slightly above, wavy, with a meniscus climbing the wall.
  const tc = lastSeg.c;
  ctx.beginPath();
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    const x = iL + u * iw;
    const e = ry * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
    const y = sy - e + waveAt(wv, u) * 0.6;
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let k = n; k >= 0; k--) {
    const u = k / n;
    const x = iL + u * iw;
    const e = ry * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
    ctx.lineTo(x, sy + e + waveAt(wv, u));
  }
  ctx.closePath();
  const sg = ctx.createLinearGradient(0, sy - ry, 0, sy + ry);
  sg.addColorStop(0, rgba(lighten(tc, 0.42), Math.min(1, lastSeg.a + 0.08)));
  sg.addColorStop(1, rgba(lighten(tc, 0.12), Math.min(1, lastSeg.a + 0.05)));
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.stroke();
  // Meniscus band along the near edge.
  ctx.beginPath();
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    const e = ry * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
    const y = sy + e + waveAt(wv, u) + 1.5;
    if (k === 0) ctx.moveTo(iL + u * iw, y - 3);
    else ctx.lineTo(iL + u * iw, y);
  }
  ctx.strokeStyle = rgba(darken(tc, 0.35), 0.45);
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

/* ------------------------------------------------------------------ stream and jug */

/** Points of the falling stream from the lip to y = `landY`. Returns the landing x. */
export function streamPath(g: Geo, flow: number, landY: number, out: number[]): number {
  out.length = 0;
  const v0 = (18 + flow * 1.5) * g.u;
  const gpx = 2400 * g.u;
  const drop = Math.max(1, landY - g.lipY);
  const T = Math.sqrt((2 * drop) / gpx);
  const n = 26;
  for (let k = 0; k <= n; k++) {
    const t = (k / n) * T;
    out.push(g.lipX - v0 * t, g.lipY + 0.5 * gpx * t * t, t);
  }
  return g.lipX - v0 * T;
}

const pts: number[] = [];
export function drawStream(ctx: CanvasRenderingContext2D, g: Geo, L: Liquid, flow: number, turb: number, landY: number, time: number, reduced: boolean) {
  if (flow <= 0) return 0;
  const ex = streamPath(g, flow, landY, pts);
  const w0 = (1.4 + Math.sqrt(flow) * (L.id === 'honey' ? 1.5 : 1.25)) * g.u * 1.6;
  const n = pts.length / 3;
  const tEnd = pts[pts.length - 1]!;
  const wob = reduced ? 0 : turb;
  const left: number[] = [];
  const right: number[] = [];
  for (let k = 0; k < n; k++) {
    const x = pts[k * 3]!;
    const y = pts[k * 3 + 1]!;
    const t = pts[k * 3 + 2]!;
    // Continuity: the stream thins as it speeds up.
    const w = w0 / Math.sqrt(1 + (t / Math.max(1e-3, tEnd)) * 2.2);
    const off = (Math.sin(y * 0.022 - time * 13) + 0.5 * Math.sin(y * 0.051 - time * 21)) * wob * w * 0.4 * (k / n);
    left.push(x - w / 2 + off, y);
    right.push(x + w / 2 + off, y);
  }
  ctx.beginPath();
  ctx.moveTo(left[0]!, left[1]!);
  for (let k = 1; k < n; k++) ctx.lineTo(left[k * 2]!, left[k * 2 + 1]!);
  for (let k = n - 1; k >= 0; k--) ctx.lineTo(right[k * 2]!, right[k * 2 + 1]!);
  ctx.closePath();
  ctx.fillStyle = rgba(L.color, Math.min(1, L.opacity + 0.18));
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(0.8, w0 * 0.16);
  ctx.beginPath();
  for (let k = 1; k < n; k++) {
    const x = (left[k * 2]! * 0.7 + right[k * 2]! * 0.3);
    if (k === 1) ctx.moveTo(x, left[k * 2 + 1]!);
    else ctx.lineTo(x, left[k * 2 + 1]!);
  }
  ctx.stroke();

  // Where it lands: honey coils into a mound, thin liquids ring outwards and crown when fast.
  const ry = g.ry;
  if (L.id === 'honey') {
    const mw = w0 * (1.6 + Math.min(1, flow / 20));
    ctx.fillStyle = rgba(lighten(L.color, 0.1), 0.95);
    ctx.beginPath();
    ctx.ellipse(ex, landY, mw, mw * 0.42, 0, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(ex, landY - mw * 0.12, mw * 0.6, mw * 0.2, 0, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  }
  if (!reduced) {
    for (let j = 0; j < 3; j++) {
      const p = (time * (0.9 + turb) + j / 3) % 1;
      const r = w0 + p * g.iw * (0.18 + turb * 0.12);
      ctx.strokeStyle = `rgba(255,255,255,${(0.4 * (1 - p)).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(ex, landY, r, r * (ry / (g.iw / 2)) * 1.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  if (turb > 0.15) {
    const cr = w0 * (1.2 + turb * 2.4);
    ctx.fillStyle = `rgba(255,255,255,${(0.35 * turb).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(ex, landY, cr, cr * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return ex;
}

/** The pouring beaker, pivoting about its spout so the stream always leaves from the same point. */
export function drawJug(ctx: CanvasRenderingContext2D, g: Geo, angle: number, L: Liquid, flowing: boolean) {
  const { jw, jh, u } = g;
  const r = Math.min(jw, jh) * 0.08;
  ctx.save();
  ctx.translate(g.lipX, g.lipY);
  ctx.rotate(-angle);
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(-jw * 0.05, -jh * 0.02);
    ctx.lineTo(jw * 0.03, jh * 0.05);
    ctx.lineTo(jw * 0.03, jh - r);
    ctx.quadraticCurveTo(jw * 0.03, jh, jw * 0.03 + r, jh);
    ctx.lineTo(jw - r, jh);
    ctx.quadraticCurveTo(jw, jh, jw, jh - r);
    ctx.lineTo(jw, 0);
  };
  // Liquid inside, level with the world.
  ctx.save();
  body();
  ctx.closePath();
  ctx.clip();
  ctx.rotate(angle);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const ys = [0, -jw * sa, jh * ca, -jw * sa + jh * ca];
  const maxY = Math.max(...ys);
  const minY = Math.min(...ys);
  let lvl = maxY - (maxY - minY) * 0.55;
  if (flowing) lvl = Math.min(lvl, 1);
  const big = jw * 3;
  const lg = ctx.createLinearGradient(-big, 0, big, 0);
  lg.addColorStop(0.3, rgba(darken(L.color, 0.1), Math.min(1, L.opacity + 0.1)));
  lg.addColorStop(0.55, rgba(lighten(L.color, 0.15), Math.min(1, L.opacity + 0.05)));
  lg.addColorStop(0.75, rgba(darken(L.color, 0.15), Math.min(1, L.opacity + 0.12)));
  ctx.fillStyle = lg;
  ctx.fillRect(-big, lvl, big * 2, big * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillRect(-big, lvl, big * 2, 1.2);
  ctx.restore();
  // Glass.
  body();
  ctx.fillStyle = 'rgba(225,238,242,0.22)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,95,105,0.6)';
  ctx.lineWidth = Math.max(1.2, 1.6 * u);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = Math.max(1.5, 3 * u);
  ctx.beginPath();
  ctx.moveTo(jw * 0.12, jh * 0.12);
  ctx.lineTo(jw * 0.12, jh * 0.85);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(38,48,56,0.55)';
  ctx.lineWidth = 1;
  for (let k = 1; k <= 4; k++) {
    const y = jh * (0.2 + k * 0.15);
    ctx.beginPath();
    ctx.moveTo(jw * 0.62, y);
    ctx.lineTo(jw * (k % 2 ? 0.74 : 0.8), y);
    ctx.stroke();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ droplets and bubbles */

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  life: number;
  /** Liquid index for a droplet, -1 for an air bubble. */
  kind: number;
}

export class Motes {
  list: Mote[] = [];
  private seed = 7;
  private rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
  clear() {
    this.list.length = 0;
  }
  get busy() {
    return this.list.length > 0;
  }

  update(g: Geo, s: PourState, dt: number, landX: number, turb: number, flow: number, small: boolean) {
    if (dt <= 0) return;
    const cellPx = g.fullH / CELLS;
    const sy = levelY(g, s.volume);
    const top = topCell(s);
    const cap = small ? 70 : 130;
    // Droplets of the minority liquid in stirred cells: oil rises, honey sinks.
    for (let k = 0; k < 4 && top > 0 && this.list.length < cap; k++) {
      const i = Math.floor(this.rand() * (top + 1));
      const d = s.disp[i]!;
      if (d < 0.18) continue;
      const f = fillOf(s, i);
      const c = Math.floor(this.rand() * 3);
      const frac = s.vol[i * 3 + c]! / Math.max(1e-6, f);
      if (frac < 0.05 || frac > 0.9) continue;
      const dens = LIQUIDS[c]!.density;
      let md = 0;
      for (let q = 0; q < 3; q++) md += (s.vol[i * 3 + q]! / f) * LIQUIDS[q]!.density;
      this.list.push({
        x: g.iL + g.iw * (0.06 + this.rand() * 0.88),
        y: g.botY - (i + this.rand()) * cellPx,
        vx: (this.rand() - 0.5) * 40 * d * g.u,
        vy: (dens - md) * 260 * g.u,
        r: (1.2 + this.rand() * 2.6 * d) * Math.max(0.8, g.u),
        age: 0,
        life: 0.8 + this.rand() * 1.6,
        kind: c,
      });
    }
    // Air carried down by a fast stream.
    if (turb > 0.2 && flow > 0) {
      const want = turb * turb * 60 * dt * (small ? 0.6 : 1);
      for (let k = 0; k < want + this.rand() && this.list.length < cap + 40; k++) {
        this.list.push({
          x: landX + (this.rand() - 0.5) * 30 * g.u * turb,
          y: sy + this.rand() * g.fullH * 0.28 * turb,
          vx: (this.rand() - 0.5) * 30 * g.u,
          vy: -(30 + this.rand() * 60) * g.u,
          r: (0.8 + this.rand() * 2.4) * Math.max(0.8, g.u),
          age: 0,
          life: 3,
          kind: -1,
        });
      }
    }
    const out: Mote[] = [];
    for (const m of this.list) {
      m.age += dt;
      if (m.age > m.life) continue;
      const cell = Math.max(0, Math.min(CELLS - 1, Math.floor((g.botY - m.y) / cellPx)));
      const honey = s.vol[cell * 3]! / Math.max(1e-6, fillOf(s, cell));
      const drag = 1 - honey * 0.8;
      m.x += m.vx * dt * drag;
      m.y += m.vy * dt * drag;
      m.vx *= Math.exp(-dt * 2);
      if (m.x < g.iL + m.r || m.x > g.iR - m.r) m.vx = -m.vx;
      if (m.y < sy + 1 || m.y > g.botY) continue;
      out.push(m);
    }
    this.list = out;
  }

  draw(ctx: CanvasRenderingContext2D) {
    for (const m of this.list) {
      const k = Math.min(1, m.age * 5, (m.life - m.age) * 3);
      if (m.kind < 0) {
        ctx.strokeStyle = `rgba(255,255,255,${(0.75 * k).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const L = LIQUIDS[m.kind]!;
        ctx.fillStyle = rgba(lighten(L.color, 0.08), 0.85 * k);
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${(0.5 * k).toFixed(3)})`;
        ctx.fillRect(m.x - m.r * 0.45, m.y - m.r * 0.45, Math.max(0.8, m.r * 0.4), Math.max(0.8, m.r * 0.4));
      }
    }
  }
}
