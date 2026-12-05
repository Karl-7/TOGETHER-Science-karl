// Drawing for Roll the marble. Everything is painted in board units (x right, y down) inside a transform that
// may be rotated a quarter turn on wide screens; the tilt passed in is in the board's own frame.
import { BOARD_H, BOARD_W, MARBLE_R, type Level, type Marble, type Spot, type Tilt, type Wall } from './model';

type Ctx = CanvasRenderingContext2D;

export interface Frame {
  s: number;
  cx: number;
  cy: number;
  /** 0 on tall screens, -PI/2 on wide ones. */
  rot: number;
}

export function frameFor(w: number, h: number, bottomPad = 96): Frame {
  const tall = h >= w * 0.95;
  if (tall) {
    const s = Math.min((w - 24) / (BOARD_W + 1.1), (h - bottomPad - 24) / (BOARD_H + 1.1));
    return { s, cx: w / 2, cy: (h - bottomPad) / 2 + 8, rot: 0 };
  }
  const s = Math.min((w - 48) / (BOARD_H + 1.1), (h - bottomPad - 24) / (BOARD_W + 1.1));
  return { s, cx: w / 2, cy: (h - bottomPad) / 2 + 8, rot: -Math.PI / 2 };
}

/** A vector on the screen to the board's frame. */
export const toBoard = (rot: number, sx: number, sy: number): [number, number] => (rot === 0 ? [sx, sy] : [-sy, sx]);

export function beginBoard(ctx: Ctx, f: Frame, pop: number) {
  ctx.save();
  ctx.translate(f.cx, f.cy);
  ctx.rotate(f.rot);
  const k = f.s * (0.9 + 0.1 * pop);
  ctx.scale(k, k);
  ctx.translate(-BOARD_W / 2, -BOARD_H / 2);
  ctx.globalAlpha = Math.min(1, pop * 1.4);
}

function offscreen(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

let tableCache: { key: string; canvas: HTMLCanvasElement } | null = null;

/** The table is static: painted once per size, then copied. */
export function drawTable(ctx: Ctx, w: number, h: number) {
  const px = ctx.getTransform().a || 1;
  const key = `${w}x${h}@${px.toFixed(2)}`;
  if (!tableCache || tableCache.key !== key) {
    const c = offscreen(w * px, h * px);
    const cc = c.getContext('2d')!;
    cc.scale(px, px);
    paintTable(cc, w, h);
    tableCache = { key, canvas: c };
  }
  ctx.drawImage(tableCache.canvas, 0, 0, w, h);
}

function paintTable(ctx: Ctx, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#fbeedb');
  g.addColorStop(1, '#f4dcc0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(150,100,60,0.10)';
  ctx.lineWidth = 2;
  const plank = Math.max(70, w / 9);
  for (let x = plank; x < w; x += plank) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.7);
  v.addColorStop(0, 'rgba(255,255,255,0)');
  v.addColorStop(1, 'rgba(160,110,70,0.22)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

let boardCache: { key: number; canvas: HTMLCanvasElement } | null = null;
const BM = 0.42;

/** The wooden tray: shadow, frame, grain. `light` is the direction light comes from, in board units. */
export function drawBoard(ctx: Ctx, tilt: Tilt, light: [number, number], s: number) {
  const m = BM;
  // Cache resolution follows the frame scale (not the pop animation) so it is rebuilt only on resize.
  const k = Math.max(1, s * Math.min(2, window.devicePixelRatio || 1));
  // Drop shadow slides as the board tips: soft edge faked with two stacked fills (no blur filter per frame).
  const ox = -light[0] * 0.5 + tilt.x * 1.4;
  const oy = -light[1] * 0.5 + tilt.y * 1.4;
  ctx.fillStyle = 'rgba(90,50,20,0.12)';
  rr(ctx, -m + ox - 0.22, -m + oy - 0.22, BOARD_W + 2 * m + 0.44, BOARD_H + 2 * m + 0.44, 0.7);
  ctx.fill();
  ctx.fillStyle = 'rgba(90,50,20,0.2)';
  rr(ctx, -m + ox, -m + oy, BOARD_W + 2 * m, BOARD_H + 2 * m, 0.5);
  ctx.fill();
  const key = Math.round(k * 20);
  if (!boardCache || boardCache.key !== key) {
    const c = offscreen((BOARD_W + 2 * m) * k, (BOARD_H + 2 * m) * k);
    const cc = c.getContext('2d')!;
    cc.scale(k, k);
    cc.translate(m, m);
    paintBoard(cc);
    boardCache = { key, canvas: c };
  }
  ctx.drawImage(boardCache.canvas, -m, -m, BOARD_W + 2 * m, BOARD_H + 2 * m);
}

function paintBoard(ctx: Ctx) {
  const m = BM;
  // frame
  const fg = ctx.createLinearGradient(-m, -m, BOARD_W + m, BOARD_H + m);
  fg.addColorStop(0, '#c98a4b');
  fg.addColorStop(1, '#a8672f');
  ctx.fillStyle = fg;
  rr(ctx, -m, -m, BOARD_W + 2 * m, BOARD_H + 2 * m, 0.5);
  ctx.fill();
  // play field
  const bg = ctx.createLinearGradient(0, 0, 0, BOARD_H);
  bg.addColorStop(0, '#f0c488');
  bg.addColorStop(1, '#e4ab68');
  ctx.fillStyle = bg;
  rr(ctx, 0, 0, BOARD_W, BOARD_H, 0.16);
  ctx.fill();
  ctx.save();
  rr(ctx, 0, 0, BOARD_W, BOARD_H, 0.16);
  ctx.clip();
  ctx.strokeStyle = 'rgba(140,85,40,0.16)';
  ctx.lineWidth = 0.03;
  for (let i = 0; i < 26; i++) {
    const y0 = (i / 26) * BOARD_H + 0.1;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= BOARD_W; x += 0.5) ctx.lineTo(x, y0 + Math.sin(x * 0.9 + i * 1.7) * 0.07 + Math.sin(i * 12.9898) * 0.05);
    ctx.stroke();
  }
  const inner = ctx.createLinearGradient(0, 0, 0.5, 0);
  inner.addColorStop(0, 'rgba(90,50,20,0.28)');
  inner.addColorStop(1, 'rgba(90,50,20,0)');
  ctx.fillStyle = inner;
  ctx.fillRect(0, 0, 0.5, BOARD_H);
  ctx.save();
  ctx.translate(BOARD_W, 0);
  ctx.scale(-1, 1);
  ctx.fillRect(0, 0, 0.5, BOARD_H);
  ctx.restore();
  ctx.restore();
}

export function drawHole(ctx: Ctx, h: Spot, gulp: number) {
  const g = ctx.createRadialGradient(h.x, h.y, 0.02, h.x, h.y, h.r * 1.12);
  g.addColorStop(0, '#120c08');
  g.addColorStop(0.7, '#2c1a0e');
  g.addColorStop(1, '#6b4322');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(h.x, h.y, h.r * (1.05 + gulp * 0.1), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,225,180,0.55)';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.arc(h.x, h.y, h.r * 1.05, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();
}

export function drawCup(ctx: Ctx, c: Spot, t: number, glow: number) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 3);
  const halo = ctx.createRadialGradient(c.x, c.y, c.r * 0.6, c.x, c.y, c.r * (2.1 + glow));
  halo.addColorStop(0, `rgba(255,214,80,${0.5 + 0.25 * pulse + glow * 0.3})`);
  halo.addColorStop(1, 'rgba(255,214,80,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(c.x, c.y, c.r * (2.2 + glow), 0, Math.PI * 2);
  ctx.fill();
  // handles
  ctx.strokeStyle = '#d99a14';
  ctx.lineWidth = c.r * 0.22;
  ctx.lineCap = 'round';
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(c.x + sx * c.r * 1.08, c.y, c.r * 0.4, sx > 0 ? -Math.PI / 2 : Math.PI / 2, sx > 0 ? Math.PI / 2 : -Math.PI / 2, sx < 0);
    ctx.stroke();
  }
  const g = ctx.createLinearGradient(c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r);
  g.addColorStop(0, '#fff0a8');
  g.addColorStop(0.5, '#ffc928');
  g.addColorStop(1, '#c98a0c');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
  ctx.fill();
  const inner = ctx.createRadialGradient(c.x - c.r * 0.2, c.y - c.r * 0.25, 0.02, c.x, c.y, c.r * 0.78);
  inner.addColorStop(0, '#8a5a06');
  inner.addColorStop(1, '#4a2e02');
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(c.x, c.y, c.r * 0.74, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe27a';
  star(ctx, c.x, c.y, c.r * 0.34, c.r * 0.15);
  ctx.fill();
}

function star(ctx: Ctx, x: number, y: number, ro: number, ri: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? ri : ro;
    ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}

/** Walls with height: layers stacked along the parallax shift so they look like blocks standing on the board. */
export function drawWalls(ctx: Ctx, walls: Wall[], tilt: Tilt, light: [number, number], _s: number) {
  const H = 0.5;
  const dx = -tilt.x * 1.4 * H;
  const dy = -tilt.y * 1.4 * H;
  for (const w of walls) {
    // shadow
    ctx.fillStyle = 'rgba(90,50,20,0.25)';
    ctx.fillRect(w.x - light[0] * 0.28 - 0.08, w.y - light[1] * 0.28 - 0.08, w.w + 0.16, w.h + 0.16);
    const layers = 6;
    for (let i = 0; i <= layers; i++) {
      const k = i / layers;
      ctx.fillStyle = i === layers ? '#f3b36a' : `rgb(${Math.round(120 + 40 * k)},${Math.round(66 + 24 * k)},${Math.round(30 + 12 * k)})`;
      rr(ctx, w.x + dx * k, w.y + dy * k - 0.0, w.w, w.h, 0.07);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(w.x + dx + 0.04, w.y + dy + 0.03, Math.max(0.05, w.w - 0.08), 0.05);
  }
}

// ---- marble ------------------------------------------------------------------------------------------------
export interface Trail {
  x: number;
  y: number;
  v: number;
}

export function drawTrail(ctx: Ctx, trail: Trail[]) {
  ctx.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1]!;
    const b = trail[i]!;
    const k = i / trail.length;
    const sp = Math.min(1, b.v / 9);
    if (sp < 0.04) continue;
    ctx.strokeStyle = `rgba(80,140,255,${(0.42 * k * sp).toFixed(3)})`;
    ctx.lineWidth = MARBLE_R * 1.7 * k;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

export function drawMarble(ctx: Ctx, m: Marble, tilt: Tilt, light: [number, number], scale: number, dirAngle: number) {
  const R = MARBLE_R * scale;
  if (R <= 0.005) return;
  const px = m.x - tilt.x * 1.4 * MARBLE_R;
  const py = m.y - tilt.y * 1.4 * MARBLE_R;
  // shadow on the board
  ctx.fillStyle = 'rgba(70,35,10,0.32)';
  ctx.beginPath();
  ctx.ellipse(m.x - light[0] * 0.12, m.y - light[1] * 0.12 + 0.03, R * 1.08, R * 1.0, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(px, py);
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.clip();
  const base = ctx.createRadialGradient(light[0] * R * 0.35, light[1] * R * 0.35, R * 0.05, 0, 0, R);
  base.addColorStop(0, '#d4e6ff');
  base.addColorStop(0.35, '#4f8bff');
  base.addColorStop(1, '#16349a');
  ctx.fillStyle = base;
  ctx.fillRect(-R, -R, R * 2, R * 2);
  // swirl bands that roll with the ball
  ctx.rotate(dirAngle);
  for (let k = 0; k < 3; k++) {
    const ph = m.roll + (k * Math.PI * 2) / 3;
    const c = Math.cos(ph);
    if (c <= 0) continue;
    const u = Math.sin(ph) * R * 0.95;
    ctx.fillStyle = k === 0 ? `rgba(255,255,255,${0.75 * c})` : `rgba(255,170,60,${0.8 * c})`;
    ctx.fillRect(u - R * 0.16 * c, -R, R * 0.32 * c, R * 2);
  }
  ctx.rotate(-dirAngle);
  // shading over the pattern
  const sh = ctx.createRadialGradient(light[0] * R * 0.4, light[1] * R * 0.4, R * 0.1, 0, 0, R * 1.02);
  sh.addColorStop(0, 'rgba(255,255,255,0.18)');
  sh.addColorStop(0.6, 'rgba(0,10,60,0)');
  sh.addColorStop(1, 'rgba(0,10,60,0.5)');
  ctx.fillStyle = sh;
  ctx.fillRect(-R, -R, R * 2, R * 2);
  ctx.restore();
  // specular highlight
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.ellipse(px + light[0] * R * 0.42, py + light[1] * R * 0.42, R * 0.2, R * 0.13, Math.atan2(light[1], light[0]), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath();
  ctx.arc(px - light[0] * R * 0.5, py - light[1] * R * 0.5, R * 0.1, 0, Math.PI * 2);
  ctx.fill();
}

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  hue: number;
}

export function burst(list: Spark[], x: number, y: number, n = 26) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 1.5 + Math.random() * 3.5;
    list.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, hue: 38 + Math.random() * 20 });
  }
}

export function stepSparks(list: Spark[], dt: number) {
  for (const p of list) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
    p.life -= dt * 1.4;
  }
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.life <= 0) list.splice(i, 1);
}

export function drawSparks(ctx: Ctx, list: Spark[]) {
  for (const p of list) {
    ctx.fillStyle = `hsla(${p.hue},100%,60%,${Math.max(0, p.life)})`;
    star(ctx, p.x, p.y, 0.12 * p.life + 0.03, 0.05 * p.life);
    ctx.fill();
  }
}

export const levelSpots = (l: Level) => ({ cup: l.cup, holes: l.holes });
