// Drawing for Breath cloud: a daylit meeting room in one-point perspective, people as clean silhouettes,
// and the CO2 they breathe out as a soft haze. All geometry comes from RoomLayout (metres, projected).
import { clamp, rng, smooth } from '../_air/util';
import { bandOf } from './model';
import type { Particle } from './particles';
import { ROOM_D, ROOM_H, depthScale, mouthOf, project, type Pt, type RoomLayout, type Seat } from './room';

type Ctx = CanvasRenderingContext2D;

export interface SceneState {
  ppm: number;
  /** 0..1 haze level. */
  level: number;
  /** 0 shut .. 1 open, animated. */
  windowOpen: number;
  people: number;
  plant: boolean;
  /** 0..1 how hard you are breathing out. */
  breath: number;
  /** 0..1 drowsiness from stale air. */
  drowsy: number;
  font: string;
  /** Minutes of room time since the start, for the wall clock. */
  minutes: number;
  /** Calm the incidental motion (curtains, sky, breathing). */
  reduced?: boolean;
}

const poly = (ctx: Ctx, pts: Pt[]) => {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
};

export function makeSprite(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(96,106,126,1)');
  gr.addColorStop(0.4, 'rgba(100,110,130,0.6)');
  gr.addColorStop(1, 'rgba(104,114,134,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/* ---------------------------------------------------------------- plant */

export interface PlantLeaf {
  /** Leaf base and tip (stage px), and half-width in px. */
  bx: number;
  by: number;
  tx: number;
  ty: number;
  wid: number;
  shade: number;
}

/** A fiddle-leaf fig: three stems with broad leaves. Deterministic for a layout. */
export function plantLeaves(L: RoomLayout): PlantLeaf[] {
  const r = rng(21);
  const { x, z } = L.plant;
  const s = depthScale(L, z);
  const m = L.ppm * s;
  const out: PlantLeaf[] = [];
  const stems = [
    { dx: -0.06, top: 1.55, lean: -0.1 },
    { dx: 0.04, top: 1.82, lean: 0.06 },
    { dx: 0.1, top: 1.3, lean: 0.16 },
  ];
  for (const st of stems) {
    const n = Math.round(st.top * 5);
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const y = 0.62 + (st.top - 0.62) * (0.15 + 0.85 * f);
      const sx = x + st.dx + st.lean * f;
      const side = i % 2 ? 1 : -1;
      const len = (0.26 + r() * 0.08) * (1 - 0.35 * f);
      const ang = -Math.PI / 2 + side * (0.75 + r() * 0.5) - side * f * 0.3;
      const b = project(L, sx, y, z);
      out.push({
        bx: b.x,
        by: b.y,
        tx: b.x + Math.cos(ang) * len * m,
        ty: b.y + Math.sin(ang) * len * m * 0.9,
        wid: len * m * (0.34 + r() * 0.06),
        shade: r(),
      });
    }
  }
  return out;
}

export const leafMid = (l: PlantLeaf) => ({ x: (l.bx + l.tx) / 2, y: (l.by + l.ty) / 2 });

function drawLeaf(ctx: Ctx, l: PlantLeaf) {
  const dx = l.tx - l.bx;
  const dy = l.ty - l.by;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const w = l.wid;
  const p = (u: number, v: number) => ({ x: l.bx + dx * u + nx * v, y: l.by + dy * u + ny * v });
  // Fiddle leaf: narrow at the base, broad and rounded near the tip.
  const a1 = p(0.3, w * 0.75);
  const a2 = p(0.85, w * 1.15);
  const b1 = p(0.3, -w * 0.75);
  const b2 = p(0.85, -w * 1.15);
  const tip = p(1, 0);
  ctx.beginPath();
  ctx.moveTo(l.bx, l.by);
  ctx.bezierCurveTo(a1.x, a1.y, a2.x, a2.y, tip.x, tip.y);
  ctx.bezierCurveTo(b2.x, b2.y, b1.x, b1.y, l.bx, l.by);
  const g = ctx.createLinearGradient(l.bx + nx * w, l.by + ny * w, l.bx - nx * w + dx * 0.5, l.by - ny * w + dy * 0.5);
  const k = l.shade;
  g.addColorStop(0, `rgb(${46 + k * 18},${86 + k * 22},${48 + k * 10})`);
  g.addColorStop(1, `rgb(${74 + k * 20},${122 + k * 20},${66 + k * 10})`);
  ctx.fillStyle = g;
  ctx.fill();
  // Midrib and side veins.
  ctx.strokeStyle = 'rgba(200,220,170,0.45)';
  ctx.lineWidth = Math.max(0.6, w * 0.06);
  ctx.beginPath();
  ctx.moveTo(l.bx, l.by);
  ctx.lineTo(tip.x, tip.y);
  ctx.stroke();
  ctx.lineWidth = Math.max(0.4, w * 0.03);
  ctx.strokeStyle = 'rgba(200,220,170,0.25)';
  ctx.beginPath();
  for (let i = 1; i <= 4; i++) {
    const u = 0.2 + i * 0.16;
    const c = p(u, 0);
    for (const sgn of [1, -1]) {
      const e = p(u + 0.12, sgn * w * 0.8);
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(e.x, e.y);
    }
  }
  ctx.stroke();
}

function drawPlant(ctx: Ctx, L: RoomLayout) {
  const { x, z } = L.plant;
  const m = L.ppm * depthScale(L, z);
  // Floor shadow.
  const b = project(L, x, 0, z);
  const sg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, m * 0.4);
  sg.addColorStop(0, 'rgba(40,30,20,0.28)');
  sg.addColorStop(1, 'rgba(40,30,20,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(b.x + m * 0.05, b.y, m * 0.42, m * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
  // Concrete planter.
  const top = project(L, x, 0.5, z);
  const rt = 0.21 * m;
  const rb = 0.16 * m;
  const pg = ctx.createLinearGradient(top.x - rt, 0, top.x + rt, 0);
  pg.addColorStop(0, '#8d8c87');
  pg.addColorStop(0.35, '#b9b7b0');
  pg.addColorStop(1, '#7c7b76');
  ctx.fillStyle = pg;
  ctx.beginPath();
  ctx.moveTo(top.x - rt, top.y);
  ctx.lineTo(top.x + rt, top.y);
  ctx.lineTo(b.x + rb, b.y - m * 0.02);
  ctx.quadraticCurveTo(b.x, b.y + m * 0.03, b.x - rb, b.y - m * 0.02);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#3e3328';
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, rt * 0.94, m * 0.035, 0, 0, Math.PI * 2);
  ctx.fill();
  // Stems.
  ctx.strokeStyle = '#5b4a36';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1, m * 0.018);
  for (const st of [
    [-0.06, 1.55, -0.1],
    [0.04, 1.82, 0.06],
    [0.1, 1.3, 0.16],
  ] as const) {
    const a = project(L, x + st[0] * 0.5, 0.5, z);
    const c = project(L, x + st[0] + st[2], st[1], z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(a.x + (c.x - a.x) * 0.2, (a.y + c.y) / 2, c.x, c.y);
    ctx.stroke();
  }
  for (const l of plantLeaves(L)) drawLeaf(ctx, l);
}

/* ---------------------------------------------------------------- room shell (cached) */

function drawShell(ctx: Ctx, L: RoomLayout, withPlant: boolean) {
  const { W } = L;
  const P = (x: number, y: number, z: number) => project(L, x, y, z);
  const H = ROOM_H;
  const D = ROOM_D;
  const bk = L.back;

  // Ceiling.
  const cg = ctx.createLinearGradient(0, P(0, H, 0).y, 0, bk.y);
  cg.addColorStop(0, '#d9d5ce');
  cg.addColorStop(1, '#efece6');
  ctx.fillStyle = cg;
  poly(ctx, [P(0, H, 0), P(W, H, 0), P(W, H, D), P(0, H, D)]);
  ctx.fill();
  // Side walls.
  const lg = ctx.createLinearGradient(P(0, 0, 0).x, 0, bk.x, 0);
  lg.addColorStop(0, '#cfc8bd');
  lg.addColorStop(1, '#e2ddd4');
  ctx.fillStyle = lg;
  poly(ctx, [P(0, 0, 0), P(0, H, 0), P(0, H, D), P(0, 0, D)]);
  ctx.fill();
  const rg = ctx.createLinearGradient(P(W, 0, 0).x, 0, bk.x + bk.w, 0);
  rg.addColorStop(0, '#cbc4b9');
  rg.addColorStop(1, '#ded8ce');
  ctx.fillStyle = rg;
  poly(ctx, [P(W, 0, 0), P(W, H, 0), P(W, H, D), P(W, 0, D)]);
  ctx.fill();
  // Back wall, brighter around the window.
  ctx.fillStyle = '#e8e3da';
  ctx.fillRect(bk.x, bk.y, bk.w, bk.h);
  const wc = { x: L.win.x + L.win.w / 2, y: L.win.y + L.win.h / 2 };
  const glow = ctx.createRadialGradient(wc.x, wc.y, L.win.w * 0.3, wc.x, wc.y, Math.max(bk.w, bk.h) * 0.75);
  glow.addColorStop(0, 'rgba(255,252,244,0.75)');
  glow.addColorStop(1, 'rgba(255,252,244,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(bk.x, bk.y, bk.w, bk.h);

  // Floor: oak boards running into the room.
  const fy0 = bk.y + bk.h;
  const fg = ctx.createLinearGradient(0, fy0, 0, L.h);
  fg.addColorStop(0, '#b8916a');
  fg.addColorStop(1, '#8a6748');
  ctx.fillStyle = fg;
  poly(ctx, [P(0, 0, 0), P(W, 0, 0), P(W, 0, D), P(0, 0, D)]);
  ctx.fill();
  ctx.save();
  poly(ctx, [P(0, 0, 0), P(W, 0, 0), P(W, 0, D), P(0, 0, D)]);
  ctx.clip();
  const r = rng(4);
  const board = 0.19;
  ctx.lineWidth = 1;
  for (let x = 0, i = 0; x < W; x += board, i++) {
    const tone = r();
    ctx.fillStyle = `rgba(${tone > 0.5 ? '255,235,205' : '60,38,20'},${0.03 + r() * 0.05})`;
    poly(ctx, [P(x, 0, 0), P(x + board, 0, 0), P(x + board, 0, D), P(x, 0, D)]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,40,22,0.18)';
    const a = P(x, 0, 0);
    const b = P(x, 0, D);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    // Staggered end joints.
    for (let zz = (i * 0.73) % 1.4; zz < D; zz += 1.4) {
      const j0 = P(x, 0, zz);
      const j1 = P(x + board, 0, zz);
      ctx.moveTo(j0.x, j0.y);
      ctx.lineTo(j1.x, j1.y);
    }
    ctx.stroke();
  }
  // Sunlight through the window, falling across the boards.
  const { x0, x1, y0, y1 } = L.winM;
  const sun = (x: number, y: number) => P(x - 0.28 * y, 0, D - 1.0 * y);
  const patch = [sun(x0, y0), sun(x1, y0), sun(x1, y1), sun(x0, y1)];
  ctx.save();
  if ('filter' in ctx) ctx.filter = `blur(${Math.max(2, L.ppm * 0.02)}px)`;
  ctx.fillStyle = 'rgba(255,238,200,0.5)';
  poly(ctx, patch);
  ctx.fill();
  ctx.restore();
  ctx.restore();

  // Skirting boards.
  ctx.fillStyle = '#f3f0ea';
  const sk = 0.09;
  poly(ctx, [P(0, 0, D), P(W, 0, D), P(W, sk, D), P(0, sk, D)]);
  ctx.fill();
  ctx.fillStyle = '#e4e0d8';
  poly(ctx, [P(0, 0, 0), P(0, 0, D), P(0, sk, D), P(0, sk, 0)]);
  ctx.fill();
  poly(ctx, [P(W, 0, 0), P(W, 0, D), P(W, sk, D), P(W, sk, 0)]);
  ctx.fill();

  // Soft shading in the corners.
  const edge = (ax: number, ay: number, bx: number, by: number, a: number) => {
    const g = ctx.createLinearGradient(ax, ay, bx, by);
    g.addColorStop(0, `rgba(70,60,45,${a})`);
    g.addColorStop(1, 'rgba(70,60,45,0)');
    return g;
  };
  const ao = Math.max(8, bk.w * 0.03);
  ctx.fillStyle = edge(bk.x, 0, bk.x + ao, 0, 0.1);
  ctx.fillRect(bk.x, bk.y, ao, bk.h);
  ctx.fillStyle = edge(bk.x + bk.w, 0, bk.x + bk.w - ao, 0, 0.1);
  ctx.fillRect(bk.x + bk.w - ao, bk.y, ao, bk.h);
  ctx.fillStyle = edge(0, bk.y, 0, bk.y + ao, 0.08);
  ctx.fillRect(bk.x, bk.y, bk.w, ao);

  // Ceiling light panel.
  const lp = [P(W / 2 - 0.45, H, 1.9), P(W / 2 + 0.45, H, 1.9), P(W / 2 + 0.45, H, 2.9), P(W / 2 - 0.45, H, 2.9)];
  ctx.fillStyle = '#f7f6f2';
  poly(ctx, lp);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,110,95,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Framed print on the back wall, left of the window.
  const ax0 = 0.45;
  const ax1 = Math.min(1.45, x0 - 0.35);
  if (ax1 - ax0 > 0.4) {
    const fa = P(ax0, 2.05, D);
    const fb = P(ax1, 1.35, D);
    ctx.fillStyle = 'rgba(60,50,40,0.14)';
    ctx.fillRect(fa.x + 2, fa.y + 3, fb.x - fa.x, fb.y - fa.y);
    ctx.fillStyle = '#2d2a27';
    ctx.fillRect(fa.x, fa.y, fb.x - fa.x, fb.y - fa.y);
    const inset = (fb.x - fa.x) * 0.05;
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(fa.x + inset, fa.y + inset, fb.x - fa.x - inset * 2, fb.y - fa.y - inset * 2);
    const ix = fa.x + inset * 3;
    const iy = fa.y + inset * 3;
    const iw = fb.x - fa.x - inset * 6;
    const ih = fb.y - fa.y - inset * 6;
    ctx.fillStyle = '#c9b89a';
    ctx.fillRect(ix, iy + ih * 0.55, iw, ih * 0.45);
    ctx.fillStyle = '#7d8f93';
    ctx.beginPath();
    ctx.arc(ix + iw * 0.62, iy + ih * 0.42, Math.min(iw, ih) * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  // Radiator under the window.
  const ra = P(x0 + 0.1, 0.68, D);
  const rb = P(x1 - 0.1, 0.2, D);
  ctx.fillStyle = 'rgba(70,60,45,0.12)';
  ctx.fillRect(ra.x + 1, ra.y + 3, rb.x - ra.x, rb.y - ra.y);
  ctx.fillStyle = '#f5f4f0';
  ctx.fillRect(ra.x, ra.y, rb.x - ra.x, rb.y - ra.y);
  ctx.strokeStyle = 'rgba(110,105,95,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const fins = Math.round((rb.x - ra.x) / Math.max(4, L.ppm * 0.035));
  for (let i = 1; i < fins; i++) {
    const xx = ra.x + ((rb.x - ra.x) * i) / fins;
    ctx.moveTo(xx, ra.y + 2);
    ctx.lineTo(xx, rb.y - 2);
  }
  ctx.stroke();

  // A door on the right wall.
  const d0 = 0.7;
  const d1 = 1.6;
  ctx.fillStyle = '#f1eee8';
  poly(ctx, [P(W, 0, d0 - 0.07), P(W, 2.12, d0 - 0.07), P(W, 2.12, d1 + 0.07), P(W, 0, d1 + 0.07)]);
  ctx.fill();
  ctx.fillStyle = '#d3ccc0';
  poly(ctx, [P(W, 0, d0), P(W, 2.05, d0), P(W, 2.05, d1), P(W, 0, d1)]);
  ctx.fill();
  const hd = P(W, 1.02, d1 - 0.1);
  ctx.fillStyle = '#8a8378';
  ctx.beginPath();
  ctx.arc(hd.x, hd.y, Math.max(1.5, L.ppm * depthScale(L, d1) * 0.025), 0, Math.PI * 2);
  ctx.fill();

  // Clock face on the left wall (hands are drawn each frame).
  const ck = clockGeom(L);
  ctx.fillStyle = 'rgba(60,50,40,0.12)';
  ctx.beginPath();
  ctx.ellipse(ck.c.x + 2, ck.c.y + 3, ck.rx, ck.ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fbfaf7';
  ctx.strokeStyle = '#2d2a27';
  ctx.lineWidth = Math.max(1, ck.ry * 0.08);
  ctx.beginPath();
  ctx.ellipse(ck.c.x, ck.c.y, ck.rx, ck.ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#6b655d';
  ctx.lineWidth = Math.max(0.8, ck.ry * 0.04);
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = clockPt(L, i / 12, 0.78);
    const b = clockPt(L, i / 12, 0.9);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();

  drawWindowStatic(ctx, L);
  if (withPlant) drawPlant(ctx, L);
}

const CLOCK = { y: 2.0, z: 2.4, r: 0.16 };
function clockPt(L: RoomLayout, turn: number, len: number): Pt {
  const a = turn * Math.PI * 2;
  return project(L, 0.02, CLOCK.y + Math.cos(a) * CLOCK.r * len, CLOCK.z + Math.sin(a) * CLOCK.r * len);
}
function clockGeom(L: RoomLayout) {
  const c = project(L, 0.02, CLOCK.y, CLOCK.z);
  const a = project(L, 0.02, CLOCK.y, CLOCK.z - CLOCK.r);
  const b = project(L, 0.02, CLOCK.y, CLOCK.z + CLOCK.r);
  return { c, rx: Math.abs(b.x - a.x) / 2, ry: CLOCK.r * L.ppm * depthScale(L, CLOCK.z) };
}
/** Clock hands: room time runs fast, so the minute hand visibly sweeps. */
function drawClockHands(ctx: Ctx, L: RoomLayout, minutes: number) {
  const ck = clockGeom(L);
  if (ck.c.x < -ck.rx) return;
  const total = 9 * 60 + minutes;
  const hand = (turn: number, len: number, wd: number) => {
    const p = clockPt(L, turn, len);
    ctx.lineWidth = Math.max(1, ck.ry * wd);
    ctx.beginPath();
    ctx.moveTo(ck.c.x, ck.c.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  ctx.strokeStyle = '#2d2a27';
  ctx.lineCap = 'round';
  hand((total / 720) % 1, 0.5, 0.1);
  hand((total / 60) % 1, 0.75, 0.06);
}

function drawWindowStatic(ctx: Ctx, L: RoomLayout) {
  const { x0, x1, y0, y1 } = L.winM;
  const D = ROOM_D;
  const P = (x: number, y: number, z: number) => project(L, x, y, z);
  const deep = D + 0.18;
  // Reveal: the wall's thickness around the opening.
  const o = [P(x0, y1, D), P(x1, y1, D), P(x1, y0, D), P(x0, y0, D)];
  const g = [P(x0, y1, deep), P(x1, y1, deep), P(x1, y0, deep), P(x0, y0, deep)];
  ctx.fillStyle = '#d8d2c7';
  poly(ctx, [o[0]!, o[1]!, g[1]!, g[0]!]);
  ctx.fill();
  ctx.fillStyle = '#ece8e0';
  poly(ctx, [o[0]!, g[0]!, g[3]!, o[3]!]);
  ctx.fill();
  ctx.fillStyle = '#d2ccc1';
  poly(ctx, [o[1]!, o[2]!, g[2]!, g[1]!]);
  ctx.fill();
  // The view outside.
  const gx = g[0]!.x;
  const gy = g[0]!.y;
  const gw = g[1]!.x - gx;
  const gh = g[3]!.y - gy;
  ctx.save();
  ctx.beginPath();
  ctx.rect(gx, gy, gw, gh);
  ctx.clip();
  const sky = ctx.createLinearGradient(0, gy, 0, gy + gh);
  sky.addColorStop(0, '#8fb7dc');
  sky.addColorStop(0.65, '#d4e3ee');
  sky.addColorStop(1, '#e9eef0');
  ctx.fillStyle = sky;
  ctx.fillRect(gx, gy, gw, gh);
  const r = rng(9);
  // Soft clouds.
  for (let i = 0; i < 4; i++) {
    const cx = gx + gw * r();
    const cy = gy + gh * (0.1 + r() * 0.3);
    const cr = gw * (0.12 + r() * 0.12);
    const cgr = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr);
    cgr.addColorStop(0, 'rgba(255,255,255,0.75)');
    cgr.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cgr;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cr, cr * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant buildings, then a tree line.
  const hz = gy + gh * 0.72;
  ctx.fillStyle = '#b4c0cb';
  let bx = gx - gw * 0.05;
  while (bx < gx + gw) {
    const bw = gw * (0.08 + r() * 0.12);
    const bh = gh * (0.08 + r() * 0.2);
    ctx.fillRect(bx, hz - bh, bw, bh + gh);
    bx += bw + gw * 0.01;
  }
  ctx.fillStyle = '#9fb0a4';
  ctx.beginPath();
  ctx.moveTo(gx, gy + gh);
  for (let i = 0; i <= 24; i++) {
    const xx = gx + (gw * i) / 24;
    ctx.lineTo(xx, hz + gh * 0.02 - Math.abs(Math.sin(i * 1.7 + 0.4)) * gh * 0.09);
  }
  ctx.lineTo(gx + gw, gy + gh);
  ctx.fill();
  ctx.fillStyle = '#7f9583';
  ctx.beginPath();
  ctx.moveTo(gx, gy + gh);
  for (let i = 0; i <= 14; i++) {
    const xx = gx + (gw * i) / 14;
    ctx.lineTo(xx, gy + gh * 0.88 - Math.abs(Math.sin(i * 2.3)) * gh * 0.07);
  }
  ctx.lineTo(gx + gw, gy + gh);
  ctx.fill();
  ctx.restore();
  // Outer frame and sill.
  const f = Math.max(2, L.ppm * depthScale(L, deep) * 0.05);
  ctx.strokeStyle = '#f7f6f2';
  ctx.lineWidth = f;
  ctx.strokeRect(gx + f / 2, gy + f / 2, gw - f, gh - f);
  const s0 = P(x0 - 0.08, y0, D - 0.06);
  const s1 = P(x1 + 0.08, y0, D - 0.06);
  const s2 = P(x1 + 0.08, y0, deep);
  const s3 = P(x0 - 0.08, y0, deep);
  ctx.fillStyle = '#f2efe9';
  poly(ctx, [s3, s2, s1, s0]);
  ctx.fill();
  ctx.fillStyle = '#d9d4ca';
  ctx.fillRect(s0.x, s0.y, s1.x - s0.x, Math.max(2, L.ppm * depthScale(L, D) * 0.03));
}

/* ---------------------------------------------------------------- moving parts */

function drawSash(ctx: Ctx, L: RoomLayout, open: number) {
  const { x0, x1, y0, y1 } = L.winM;
  const deep = ROOM_D + 0.16;
  const P = (x: number, y: number) => project(L, x, y, deep);
  const mid = (y0 + y1) / 2;
  const lift = open * (mid - y0) * 0.9;
  const f = Math.max(2, L.ppm * depthScale(L, deep) * 0.045);
  const pane = (ya: number, yb: number) => {
    const a = P(x0, yb);
    const b = P(x1, ya);
    const x = a.x;
    const y = a.y;
    const w = b.x - a.x;
    const h = b.y - a.y;
    ctx.fillStyle = 'rgba(205,222,235,0.16)';
    ctx.fillRect(x, y, w, h);
    const gl = ctx.createLinearGradient(x, y, x + w, y + h);
    gl.addColorStop(0.2, 'rgba(255,255,255,0)');
    gl.addColorStop(0.32, 'rgba(255,255,255,0.22)');
    gl.addColorStop(0.42, 'rgba(255,255,255,0)');
    ctx.fillStyle = gl;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#f7f6f2';
    ctx.lineWidth = f;
    ctx.strokeRect(x + f / 2, y + f / 2, w - f, h - f);
  };
  pane(mid, y1);
  pane(y0 + lift, mid + lift);
  // Meeting rail shadow.
  const m = P(x0, mid + lift);
  ctx.fillStyle = 'rgba(80,70,55,0.12)';
  ctx.fillRect(m.x, m.y, P(x1, 0).x - m.x, f * 0.6);
}

function drawCurtains(ctx: Ctx, L: RoomLayout, open: number, time: number) {
  const { x0, x1, y0, y1 } = L.winM;
  const z = ROOM_D - 0.1;
  const P = (x: number, y: number) => project(L, x, y, z);
  const rod = P(x0 - 0.42, y1 + 0.16);
  const rodEnd = P(x1 + 0.42, y1 + 0.16);
  ctx.strokeStyle = '#4a4540';
  ctx.lineWidth = Math.max(1.5, L.ppm * depthScale(L, z) * 0.018);
  ctx.beginPath();
  ctx.moveTo(rod.x, rod.y);
  ctx.lineTo(rodEnd.x, rodEnd.y);
  ctx.stroke();
  for (const side of [-1, 1]) {
    const xa = side < 0 ? x0 - 0.38 : x1 - 0.06;
    const xb = side < 0 ? x0 + 0.06 : x1 + 0.38;
    const top0 = P(xa, y1 + 0.14);
    const top1 = P(xb, y1 + 0.14);
    const bottom = y0 - 0.32;
    const sway = open * (Math.sin(time * 1.3 + side) * 0.05 + 0.06) * -side;
    const b0 = P(xa + sway, bottom);
    const b1 = P(xb + sway * 1.4, bottom);
    const g = ctx.createLinearGradient(top0.x, 0, top1.x, 0);
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, i % 2 ? 'rgba(255,255,255,0.5)' : 'rgba(236,232,224,0.72)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(top0.x, top0.y);
    ctx.lineTo(top1.x, top1.y);
    ctx.quadraticCurveTo(top1.x + (b1.x - top1.x) * 0.3, (top1.y + b1.y) / 2, b1.x, b1.y);
    ctx.lineTo(b0.x, b0.y);
    ctx.quadraticCurveTo(top0.x + (b0.x - top0.x) * 0.3, (top0.y + b0.y) / 2, top0.x, top0.y);
    ctx.fill();
  }
}

const TONES: [string, string][] = [
  ['#3b4352', '#566074'],
  ['#454049', '#625b66'],
  ['#38474a', '#53676a'],
  ['#4a4540', '#68625a'],
  ['#3a3f4a', '#59606e'],
  ['#463f3d', '#655b57'],
];

/** A seated person as a clean silhouette, lit from the window behind. */
function drawPerson(ctx: Ctx, L: RoomLayout, seat: Seat, i: number, S: SceneState, time: number) {
  const s = depthScale(L, seat.z);
  const m = L.ppm * s;
  const base = project(L, seat.x, 0, seat.z);
  const X = base.x;
  const Y = (y: number) => base.y - y * m;
  const calm = S.reduced ? 0 : 1;
  const you = i === 0;
  const rate = you && S.breath > 0.05 ? 1.6 : 1;
  const br = Math.sin(time * 1.5 * rate + i * 1.9) * 0.006 * calm * (you ? 1 + S.breath : 1);
  const slump = S.drowsy * (0.5 + ((i * 37) % 10) / 20);
  const [dark, light] = TONES[i % TONES.length]!;
  const sh = 0.22 * m; // half shoulder width
  const shY = Y(1.0 + br - slump * 0.03);
  const waist = Y(seat.facing ? 0.62 : 0.47);
  const lean = (seat.facing ? 1 : -1) * slump * 0.02 * m;

  const g = ctx.createLinearGradient(X - sh, 0, X + sh * 1.2, 0);
  g.addColorStop(0, dark);
  g.addColorStop(1, light);
  ctx.fillStyle = g;
  // Torso and shoulders.
  ctx.beginPath();
  ctx.moveTo(X - sh * 0.82, waist);
  ctx.lineTo(X - sh * 0.95, shY + 0.07 * m);
  ctx.quadraticCurveTo(X - sh, shY, X - sh * 0.55, shY - 0.02 * m);
  ctx.lineTo(X + sh * 0.55, shY - 0.02 * m);
  ctx.quadraticCurveTo(X + sh, shY, X + sh * 0.95, shY + 0.07 * m);
  ctx.lineTo(X + sh * 0.82, waist);
  ctx.closePath();
  ctx.fill();
  if (seat.facing) {
    // Upper arms reaching down to the table.
    const arm = 0.085 * m;
    for (const sd of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(X + sd * sh * 0.7, shY + 0.02 * m);
      ctx.quadraticCurveTo(X + sd * (sh + arm * 0.6), shY + 0.01 * m, X + sd * (sh + arm * 0.5), shY + 0.12 * m);
      ctx.lineTo(X + sd * (sh + arm * 0.9), Y(0.7));
      ctx.lineTo(X + sd * (sh - arm * 0.4), Y(0.7));
      ctx.closePath();
      ctx.fill();
    }
  }
  // Neck and head.
  const hx = X + lean;
  const hy = Y(1.2 + br - slump * 0.06);
  ctx.fillRect(hx - 0.045 * m, hy, 0.09 * m, shY - hy + 0.01 * m);
  ctx.beginPath();
  ctx.ellipse(hx, hy, 0.085 * m, 0.11 * m, lean * 0.02, 0, Math.PI * 2);
  ctx.fill();
  // Hair shapes give each person a distinct outline.
  const style = i % 4;
  ctx.fillStyle = dark;
  ctx.beginPath();
  if (style === 1) ctx.arc(hx, hy - 0.12 * m, 0.045 * m, 0, Math.PI * 2);
  else if (style === 2) ctx.ellipse(hx, hy + 0.02 * m, 0.1 * m, 0.13 * m, 0, Math.PI, Math.PI * 2);
  else if (style === 3) {
    ctx.ellipse(hx, hy + 0.04 * m, 0.095 * m, 0.12 * m, 0, 0, Math.PI * 2);
    ctx.rect(hx - 0.095 * m, hy + 0.04 * m, 0.19 * m, 0.1 * m);
  } else ctx.ellipse(hx, hy - 0.035 * m, 0.088 * m, 0.08 * m, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  // Rim light from the window side.
  ctx.strokeStyle = 'rgba(255,244,222,0.35)';
  ctx.lineWidth = Math.max(1, 0.012 * m);
  ctx.beginPath();
  ctx.ellipse(hx, hy, 0.085 * m, 0.11 * m, 0, -Math.PI * 0.45, Math.PI * 0.15);
  ctx.moveTo(X + sh * 0.55, shY - 0.02 * m);
  ctx.quadraticCurveTo(X + sh, shY, X + sh * 0.95, shY + 0.07 * m);
  ctx.stroke();

  // Chair back in front of people with their backs to us.
  if (!seat.facing) {
    const cw = 0.21 * m;
    const cg = ctx.createLinearGradient(X - cw, 0, X + cw, 0);
    cg.addColorStop(0, '#24211f');
    cg.addColorStop(1, '#3a3632');
    ctx.fillStyle = cg;
    const cy = Y(0.92);
    const ch = 0.36 * m;
    ctx.beginPath();
    ctx.moveTo(X - cw, cy + ch);
    ctx.lineTo(X - cw, cy + 0.04 * m);
    ctx.quadraticCurveTo(X, cy - 0.03 * m, X + cw, cy + 0.04 * m);
    ctx.lineTo(X + cw, cy + ch);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1f1d1b';
    ctx.fillRect(X - cw * 0.9, cy + ch, 0.025 * m, Y(0) - cy - ch);
    ctx.fillRect(X + cw * 0.9 - 0.025 * m, cy + ch, 0.025 * m, Y(0) - cy - ch);
  }
}

function drawTable(ctx: Ctx, L: RoomLayout, S: SceneState) {
  const t = L.table;
  const P = (x: number, y: number, z: number) => project(L, x, y, z);
  // Shadow on the floor.
  ctx.fillStyle = 'rgba(50,35,20,0.16)';
  poly(ctx, [P(t.x0 + 0.05, 0, t.z0 + 0.05), P(t.x1 - 0.05, 0, t.z0 + 0.05), P(t.x1 - 0.05, 0, t.z1 - 0.05), P(t.x0 + 0.05, 0, t.z1 - 0.05)]);
  ctx.fill();
  // Legs.
  ctx.strokeStyle = '#2c2a28';
  ctx.lineWidth = Math.max(2, L.ppm * depthScale(L, t.z0) * 0.035);
  ctx.beginPath();
  for (const [x, z] of [
    [t.x0 + 0.08, t.z1 - 0.08],
    [t.x1 - 0.08, t.z1 - 0.08],
    [t.x0 + 0.08, t.z0 + 0.08],
    [t.x1 - 0.08, t.z0 + 0.08],
  ] as const) {
    const a = P(x, t.top, z);
    const b = P(x, 0, z);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
  // Top and edge.
  const top = [P(t.x0, t.top, t.z0), P(t.x1, t.top, t.z0), P(t.x1, t.top, t.z1), P(t.x0, t.top, t.z1)];
  const tg = ctx.createLinearGradient(0, top[2]!.y, 0, top[0]!.y);
  tg.addColorStop(0, '#d9c3a3');
  tg.addColorStop(1, '#c4a780');
  ctx.fillStyle = tg;
  poly(ctx, top);
  ctx.fill();
  ctx.fillStyle = '#9c7f5c';
  poly(ctx, [top[0]!, top[1]!, P(t.x1, t.top - 0.035, t.z0), P(t.x0, t.top - 0.035, t.z0)]);
  ctx.fill();
  // Papers and mugs.
  const r = rng(13);
  for (let k = 0; k < Math.min(S.people, 4); k++) {
    const seat = L.seats[k]!;
    const z = seat.facing ? t.z1 - 0.25 : t.z0 + 0.22;
    const x = seat.x + (r() - 0.5) * 0.1;
    ctx.fillStyle = 'rgba(250,249,246,0.95)';
    poly(ctx, [P(x - 0.11, t.top, z - 0.14), P(x + 0.11, t.top, z - 0.14), P(x + 0.11, t.top, z + 0.14), P(x - 0.11, t.top, z + 0.14)]);
    ctx.fill();
    const mz = z + (seat.facing ? -0.06 : 0.06);
    const mx = x + 0.22;
    const mm = L.ppm * depthScale(L, mz);
    const mb = P(mx, t.top, mz);
    ctx.fillStyle = k % 2 ? '#e9e6e0' : '#2f3a40';
    ctx.fillRect(mb.x - 0.04 * mm, mb.y - 0.1 * mm, 0.08 * mm, 0.1 * mm);
  }
  drawMonitor(ctx, L, S);
}

/** A small CO2 monitor on the table showing the same reading. */
function drawMonitor(ctx: Ctx, L: RoomLayout, S: SceneState) {
  const t = L.table;
  const z = t.z0 + 0.14;
  const x = t.x1 - 0.22;
  const m = L.ppm * depthScale(L, z);
  const b = project(L, x, t.top, z);
  const w = 0.16 * m;
  const h = 0.1 * m;
  ctx.fillStyle = 'rgba(40,30,20,0.18)';
  ctx.fillRect(b.x - w / 2 + 1, b.y - 2, w, 3);
  ctx.fillStyle = '#f4f3ef';
  ctx.fillRect(b.x - w / 2, b.y - h, w, h);
  ctx.fillStyle = '#1d2226';
  ctx.fillRect(b.x - w * 0.42, b.y - h * 0.86, w * 0.84, h * 0.62);
  const band = bandOf(S.ppm);
  ctx.fillStyle = band.color;
  ctx.beginPath();
  ctx.arc(b.x + w * 0.36, b.y - h * 0.13, Math.max(1, h * 0.07), 0, Math.PI * 2);
  ctx.fill();
  const fs = h * 0.4;
  if (fs >= 6) {
    ctx.fillStyle = '#e8f0ea';
    ctx.font = `600 ${fs}px ${S.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(S.ppm)), b.x, b.y - h * 0.55);
  }
}

/* ---------------------------------------------------------------- haze */

let hazeCanvas: HTMLCanvasElement | null = null;
/** Haze is drawn at a quarter of the stage size; soft by nature, so nothing is lost and it stays cheap. */
export const HAZE_SCALE = 0.25;

/**
 * Draws the haze into `target` (a low-resolution canvas stretched over the stage by CSS, so the browser's
 * compositor does the upscaling) or, without one, composites it onto `ctx`.
 */
function drawHaze(
  target: HTMLCanvasElement | null,
  ctx: Ctx,
  w: number,
  h: number,
  parts: Particle[],
  sprite: HTMLCanvasElement | null,
  level: number,
) {
  if (!sprite || typeof document === 'undefined') return;
  const q = HAZE_SCALE;
  const hw = Math.max(1, Math.ceil(w * q));
  const hh = Math.max(1, Math.ceil(h * q));
  const c = target ?? (hazeCanvas ??= document.createElement('canvas'));
  if (c.width !== hw || c.height !== hh) {
    c.width = hw;
    c.height = hh;
  }
  const g = c.getContext('2d');
  if (!g) return;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, hw, hh);
  // An even veil that thickens with the level, then the slow wisps on top.
  g.fillStyle = `rgba(104,112,130,${0.2 * smooth(level)})`;
  g.fillRect(0, 0, hw, hh);
  for (const p of parts) {
    const a = p.a * p.k * 0.075;
    if (a <= 0.003) continue;
    g.globalAlpha = a;
    const d = p.r * 3.2 * (0.6 + 0.4 * p.k) * q;
    g.drawImage(sprite, p.x * q - d / 2, p.y * q - d / 2, d, d);
  }
  g.globalAlpha = 1;
  if (!target) ctx.drawImage(c, 0, 0, hw / q, hh / q);
}

/* ---------------------------------------------------------------- frame */

let shell: { c: HTMLCanvasElement; key: string } | null = null;

export function drawBreathScene(
  ctx: Ctx,
  w: number,
  h: number,
  L: RoomLayout,
  S: SceneState,
  parts: Particle[],
  sprite: HTMLCanvasElement | null,
  time: number,
  target?: HTMLCanvasElement | null,
) {
  const m = ctx.getTransform();
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const key = `${cw}x${ch}|${m.a}|${w}x${h}|${S.plant}`;
  if (typeof document !== 'undefined' && (!shell || shell.key !== key)) {
    const c = shell?.c ?? document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const sc = c.getContext('2d');
    if (sc) {
      sc.setTransform(m);
      drawShell(sc, L, S.plant);
      sc.setTransform(1, 0, 0, 1, 0, 0);
    }
    shell = { c, key };
  }
  if (shell) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(shell.c, 0, 0);
    ctx.restore();
  }
  const open = smooth(S.windowOpen);
  const calmTime = S.reduced ? 0 : time;
  drawClockHands(ctx, L, S.minutes);
  drawSash(ctx, L, open);
  drawCurtains(ctx, L, open, calmTime);

  const n = clamp(Math.round(S.people), 0, L.seats.length);
  const order = Array.from({ length: n }, (_, i) => i);
  for (const i of order.filter((i) => L.seats[i]!.facing).sort((a, b) => L.seats[b]!.z - L.seats[a]!.z)) drawPerson(ctx, L, L.seats[i]!, i, S, calmTime);
  drawTable(ctx, L, S);
  for (const i of order.filter((i) => !L.seats[i]!.facing)) drawPerson(ctx, L, L.seats[i]!, i, S, calmTime);

  drawHaze(target ?? null, ctx, w, h, parts, sprite, S.level);
}

/** Mouths of everyone in the room, you first. */
export function mouths(L: RoomLayout, people: number) {
  return Array.from({ length: clamp(Math.round(people), 1, L.seats.length) }, (_, i) => mouthOf(L, i));
}
