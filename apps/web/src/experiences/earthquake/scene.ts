// Drawing for Shake the city. Everything here is pure canvas painting; the physics lives in model.ts.
import { FLOOR_H, clamp, heightOf, type Block, type BuildingState } from './model';

type Ctx = CanvasRenderingContext2D;

interface Look {
  wall: string;
  shade: string;
  roof: string;
  glass: string;
}

export const LOOKS: Look[] = [
  { wall: '#ff8f6b', shade: '#e8704c', roof: '#b9452c', glass: '#fff3c4' },
  { wall: '#5aa9f2', shade: '#3f8cdb', roof: '#2a67ad', glass: '#e9f6ff' },
  { wall: '#ffd35c', shade: '#f0b936', roof: '#c58a12', glass: '#fff8dc' },
  { wall: '#f06595', shade: '#d9457a', roof: '#a42b58', glass: '#ffe9f1' },
  { wall: '#3cc6b5', shade: '#26a897', roof: '#1a7a6d', glass: '#e4fffb' },
  { wall: '#a78bfa', shade: '#8a6ae8', roof: '#5f43bd', glass: '#f1ebff' },
];

export const lookOf = (i: number): Look => LOOKS[i % LOOKS.length] ?? LOOKS[0]!;

// ---- soft dust sprite, drawn once -------------------------------------------------------------------------
let puffSprite: HTMLCanvasElement | null = null;
function puff(): HTMLCanvasElement | null {
  if (puffSprite) return puffSprite;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,248,236,0.95)');
  grad.addColorStop(0.55, 'rgba(240,226,206,0.55)');
  grad.addColorStop(1, 'rgba(235,220,200,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  puffSprite = c;
  return c;
}

export interface Dust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  grow: number;
  life: number;
  max: number;
}

export interface Chip {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  va: number;
  s: number;
  look: number;
}

export function addPuff(list: Dust[], x: number, y: number, size: number, rand: () => number = Math.random) {
  if (list.length > 140) list.shift();
  list.push({
    x: x + (rand() - 0.5) * 0.2,
    y,
    vx: (rand() - 0.5) * 1.2,
    vy: 0.3 + rand() * 0.7,
    r: size * (0.7 + rand() * 0.5),
    grow: 0.8 + rand() * 0.8,
    life: 0,
    max: 0.9 + rand() * 0.8,
  });
}

export function stepDust(list: Dust[], dt: number) {
  for (const p of list) {
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.97;
    p.vy *= 0.97;
    p.r += p.grow * dt * 0.5;
  }
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.life >= list[i]!.max) list.splice(i, 1);
}

export function stepChips(list: Chip[], dt: number) {
  for (const c of list) {
    c.vy -= 15 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.a += c.va * dt;
  }
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.y < -0.05) list.splice(i, 1);
}

// ---- layout ------------------------------------------------------------------------------------------------
export interface Layout {
  s: number;
  ox: number;
  /** Screen y of the top of the ground. */
  gy: number;
  w: number;
  h: number;
}

export function layoutFor(w: number, h: number): Layout {
  const s = Math.min(w / 10, h / 8.4);
  const gy = Math.min(h - Math.max(104, 0.9 * s), Math.max(0.07 * h + 6.4 * s, (h + 3.6 * s) / 2));
  return { s, ox: w / 2, gy, w, h };
}

// ---- backdrop ----------------------------------------------------------------------------------------------
export function drawSky(ctx: Ctx, L: Layout, t: number) {
  const { w, h, s } = L;
  const g = ctx.createLinearGradient(0, 0, 0, L.gy);
  g.addColorStop(0, '#9fdcff');
  g.addColorStop(0.62, '#d7f1ff');
  g.addColorStop(1, '#fff1d6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // sun
  const sx = w * 0.84;
  const sy = Math.max(s * 0.9, h * 0.13);
  const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, s * 1.5);
  halo.addColorStop(0, 'rgba(255,236,160,0.85)');
  halo.addColorStop(1, 'rgba(255,236,160,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sx - s * 1.6, sy - s * 1.6, s * 3.2, s * 3.2);
  ctx.fillStyle = '#ffd95a';
  ctx.beginPath();
  ctx.arc(sx, sy, s * 0.34, 0, Math.PI * 2);
  ctx.fill();
  // clouds
  const clouds: Array<[number, number, number, number]> = [
    [0.12, 0.2, 1, 0.012],
    [0.55, 0.11, 0.8, 0.008],
    [0.38, 0.3, 0.6, 0.015],
  ];
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  for (const [fx, fy, sc, sp] of clouds) {
    const cx = ((fx + t * sp) % 1.3) * w - w * 0.15;
    const cy = fy * L.gy;
    const r = s * 0.28 * sc;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.arc(cx + r * 1.1, cy - r * 0.45, r * 1.2, 0, Math.PI * 2);
    ctx.arc(cx + r * 2.4, cy, r, 0, Math.PI * 2);
    ctx.rect(cx, cy, r * 2.4, r);
    ctx.fill();
  }
  // distant hills
  ctx.fillStyle = '#c3e8c9';
  ctx.beginPath();
  ctx.moveTo(0, L.gy);
  for (let x = 0; x <= w + 20; x += 20) ctx.lineTo(x, L.gy - s * (0.45 + 0.22 * Math.sin(x / (s * 1.9) + 1) + 0.12 * Math.sin(x / (s * 0.8))));
  ctx.lineTo(w, L.gy);
  ctx.fill();
  ctx.fillStyle = '#a9dbb2';
  ctx.beginPath();
  ctx.moveTo(0, L.gy);
  for (let x = 0; x <= w + 20; x += 20) ctx.lineTo(x, L.gy - s * (0.18 + 0.14 * Math.sin(x / (s * 1.2) + 4)));
  ctx.lineTo(w, L.gy);
  ctx.fill();
}

/** The bedrock the whole picture shakes on. `gv` is the ground swing in world units. */
export function drawEarth(ctx: Ctx, L: Layout, gv: number) {
  const { w, h, s, gy } = L;
  const dx = gv * s;
  const g = ctx.createLinearGradient(0, gy, 0, h);
  g.addColorStop(0, '#b9825a');
  g.addColorStop(0.5, '#9a6a4a');
  g.addColorStop(1, '#7c5640');
  ctx.fillStyle = g;
  ctx.fillRect(-40 + dx, gy, w + 80, h - gy + 4);
  // grass lip
  ctx.fillStyle = '#7cc47c';
  ctx.fillRect(-40 + dx, gy, w + 80, Math.max(3, s * 0.05));
  // strata and pebbles
  ctx.strokeStyle = 'rgba(70,40,25,0.22)';
  ctx.lineWidth = Math.max(1.5, s * 0.025);
  ctx.lineCap = 'round';
  for (let i = 1; i < 4; i++) {
    const y = gy + (h - gy) * (i / 4);
    ctx.beginPath();
    for (let x = -40; x <= w + 40; x += 24) ctx.lineTo(x + dx, y + Math.sin(x * 0.02 + i * 2) * s * 0.04);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,230,200,0.18)';
  for (let i = 0; i < 16; i++) {
    const x = ((i * 137) % 100) / 100 * w;
    const y = gy + ((i * 61) % 100) / 100 * (h - gy);
    ctx.beginPath();
    ctx.ellipse(x + dx, y, s * 0.07, s * 0.04, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Rubber-and-spring bearings between the ground and the city slab. */
export function drawBase(ctx: Ctx, L: Layout, gv: number, pv: number, lift: number, t: number, shake: number) {
  if (lift < 0.03) return;
  const { s, ox, gy } = L;
  const top = gy - lift * s;
  const xs = [-4.2, -2.5, -0.85, 0.85, 2.5, 4.2];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const x of xs) {
    const bx = ox + (x + gv) * s;
    const tx = ox + (x + pv) * s;
    const padH = Math.min(lift * s * 0.2, s * 0.1);
    // spring: zigzag with a lighter core
    const y0 = gy - padH;
    const y1 = top + padH;
    const turns = 7;
    ctx.beginPath();
    ctx.moveTo(bx, y0);
    for (let i = 1; i < turns; i++) {
      const k = i / turns;
      ctx.lineTo(bx + (tx - bx) * k + (i % 2 ? -1 : 1) * s * 0.13, y0 + (y1 - y0) * k);
    }
    ctx.lineTo(tx, y1);
    ctx.strokeStyle = '#2f4a6b';
    ctx.lineWidth = Math.max(3, s * 0.05);
    ctx.stroke();
    ctx.strokeStyle = '#8fc1ff';
    ctx.lineWidth = Math.max(1, s * 0.016);
    ctx.stroke();
    // rubber pads
    ctx.fillStyle = '#24344c';
    ctx.fillRect(bx - s * 0.2, gy - padH, s * 0.4, padH);
    ctx.fillRect(tx - s * 0.2, top, s * 0.4, padH);
  }
  void t;
  void shake;
}

/** The grass-topped slab the city stands on. Returns the baseline (screen y) buildings stand on. */
export function drawSlab(ctx: Ctx, L: Layout, pv: number, lift: number): number {
  const { s, ox, gy } = L;
  const dx = pv * s;
  const half = 5.0 * s;
  const yb = gy - lift * s;
  const T = 0.4 * s;
  const D = 0.32 * s;
  const x0 = ox - half + dx;
  const x1 = ox + half + dx;
  // front face
  const g = ctx.createLinearGradient(0, yb - T, 0, yb);
  g.addColorStop(0, '#d9a574');
  g.addColorStop(1, '#bc8559');
  ctx.fillStyle = g;
  ctx.fillRect(x0, yb - T, x1 - x0, T);
  ctx.fillStyle = 'rgba(80,45,25,0.18)';
  ctx.fillRect(x0, yb - T * 0.45, x1 - x0, Math.max(1.5, s * 0.02));
  // right side
  ctx.fillStyle = '#a06f47';
  ctx.beginPath();
  ctx.moveTo(x1, yb - T);
  ctx.lineTo(x1 + s * 0.14, yb - T - D * 0.5);
  ctx.lineTo(x1 + s * 0.14, yb - D * 0.5);
  ctx.lineTo(x1, yb);
  ctx.fill();
  // top face (grass)
  const gg = ctx.createLinearGradient(0, yb - T - D, 0, yb - T);
  gg.addColorStop(0, '#9be08f');
  gg.addColorStop(1, '#78cd78');
  ctx.fillStyle = gg;
  ctx.beginPath();
  ctx.moveTo(x0, yb - T);
  ctx.lineTo(x0 + s * 0.14, yb - T - D);
  ctx.lineTo(x1 + s * 0.14, yb - T - D);
  ctx.lineTo(x1, yb - T);
  ctx.fill();
  ctx.fillStyle = '#5fb866';
  ctx.fillRect(x0, yb - T, x1 - x0, Math.max(3, s * 0.045));
  // road dashes on the lawn
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let x = -4.6; x < 4.7; x += 0.6) ctx.fillRect(ox + x * s + dx, yb - T - D * 0.35, s * 0.28, Math.max(1.5, s * 0.025));
  return yb - T - D * 0.32;
}

// ---- buildings ---------------------------------------------------------------------------------------------
function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Sway offset (world units) at height y: the top moves most. */
export function swayAt(b: BuildingState, y: number): number {
  const H = heightOf(b.spec);
  const k = clamp(y / H, 0, 1.2);
  return (b.q + b.lean) * H * Math.pow(k, 1.5);
}

export function drawBuilding(ctx: Ctx, b: BuildingState, L: Layout, base: number, pv: number, t: number) {
  if (b.fallen) return;
  const { spec } = b;
  const look = lookOf(spec.look);
  const s = L.s;
  const cx = L.ox + (spec.x + pv) * s;
  const w = spec.w * s;
  const fh = FLOOR_H * s;
  const H = heightOf(spec);

  // shadow on the lawn
  ctx.fillStyle = 'rgba(30,70,40,0.22)';
  ctx.beginPath();
  ctx.ellipse(cx + s * 0.1, base + s * 0.02, w * 0.62, s * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  let topOff = 0;
  let shear = 0;
  for (let f = 0; f < spec.floors; f++) {
    const o0 = swayAt(b, f * FLOOR_H) * s;
    const o1 = swayAt(b, (f + 1) * FLOOR_H) * s;
    shear = (o1 - o0) / fh;
    topOff = o1;
    ctx.save();
    ctx.translate(cx + o0, base - f * fh);
    ctx.transform(1, 0, -shear, 1, 0, 0);
    // wall
    ctx.fillStyle = f % 2 ? look.shade : look.wall;
    ctx.fillRect(-w / 2, -fh, w, fh + 0.6);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(-w / 2, -fh, w * 0.12, fh);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(w / 2 - w * 0.1, -fh, w * 0.1, fh);
    // ledge
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(-w / 2, -fh, w, Math.max(1.5, s * 0.022));
    // windows
    const cols = spec.w > 1.25 ? 3 : spec.w > 1.0 ? 2 : 2;
    const ww = (w * 0.62) / cols;
    const gap = (w * 0.84 - ww * cols) / Math.max(1, cols - 1);
    const wy = -fh * 0.78;
    const wh = fh * 0.5;
    const broken = b.damage > 0.55 && hash(spec.x * 10 + f) < b.damage * 0.8;
    for (let c = 0; c < cols; c++) {
      if (f === 0 && c === Math.floor(cols / 2) && spec.floors > 0) {
        // door
        ctx.fillStyle = look.roof;
        ctx.fillRect(-ww * 0.45, -fh * 0.72, ww * 0.9, fh * 0.72);
        continue;
      }
      const wx = -w * 0.42 + c * (ww + gap);
      ctx.fillStyle = broken && (c + f) % 2 ? '#3a4558' : look.glass;
      ctx.fillRect(wx, wy, ww, wh);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(wx, wy, ww * 0.35, wh * 0.28);
      ctx.strokeStyle = look.roof;
      ctx.lineWidth = Math.max(1, s * 0.018);
      ctx.strokeRect(wx, wy, ww, wh);
    }
    // cracks
    if (b.damage > 0.22) {
      const n = Math.floor(clamp((b.damage - 0.15) * 3.2, 0, 3) * (f < spec.floors * 0.7 ? 1 : 0.6));
      ctx.strokeStyle = 'rgba(40,24,20,0.85)';
      ctx.lineWidth = Math.max(1.4, s * 0.026);
      ctx.lineJoin = 'miter';
      for (let k = 0; k < n; k++) {
        const r = hash(spec.x * 31 + f * 7 + k * 3);
        let x = -w * 0.4 + r * w * 0.8;
        let y = -fh * (0.95 - hash(r * 9) * 0.1);
        ctx.beginPath();
        ctx.moveTo(x, y);
        const dir = r > 0.5 ? 1 : -1;
        for (let z = 0; z < 4; z++) {
          x += dir * (hash(r * 13 + z) * 0.4 - 0.12) * w * 0.35;
          y += fh * (0.2 + hash(r * 5 + z) * 0.1);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // roof
  ctx.save();
  ctx.translate(cx + topOff, base - spec.floors * fh);
  ctx.transform(1, 0, -shear, 1, 0, 0);
  ctx.fillStyle = look.roof;
  switch (spec.roof) {
    case 'gable':
      ctx.beginPath();
      ctx.moveTo(-w * 0.58, 0);
      ctx.lineTo(0, -fh * 0.75);
      ctx.lineTo(w * 0.58, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.moveTo(-w * 0.58, 0);
      ctx.lineTo(0, -fh * 0.75);
      ctx.lineTo(0, 0);
      ctx.fill();
      ctx.fillStyle = '#7b4a3a';
      ctx.fillRect(w * 0.18, -fh * 0.75, w * 0.14, fh * 0.55);
      break;
    case 'antenna': {
      ctx.fillRect(-w * 0.56, -fh * 0.16, w * 1.12, fh * 0.16);
      ctx.fillRect(-w * 0.04, -fh * 1.15, w * 0.08, fh * 1.0);
      const on = Math.sin(t * 5) > 0;
      ctx.fillStyle = on ? '#ff5252' : '#ffb3b3';
      ctx.beginPath();
      ctx.arc(0, -fh * 1.18, Math.max(2.5, s * 0.05), 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'dome':
      ctx.fillRect(-w * 0.56, -fh * 0.14, w * 1.12, fh * 0.14);
      ctx.fillStyle = look.glass;
      ctx.beginPath();
      ctx.ellipse(0, -fh * 0.14, w * 0.36, fh * 0.46, 0, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = look.roof;
      ctx.lineWidth = Math.max(1.2, s * 0.02);
      ctx.stroke();
      break;
    default:
      ctx.fillRect(-w * 0.56, -fh * 0.16, w * 1.12, fh * 0.16);
      ctx.fillStyle = look.shade;
      ctx.fillRect(w * 0.1, -fh * 0.46, w * 0.28, fh * 0.3);
      ctx.fillStyle = look.roof;
      ctx.fillRect(w * 0.06, -fh * 0.5, w * 0.36, fh * 0.07);
  }
  ctx.restore();
  void H;
}

export function drawBlocks(ctx: Ctx, blocks: Block[], L: Layout, base: number, pv: number) {
  const s = L.s;
  for (const k of blocks) {
    const look = lookOf(k.look);
    ctx.save();
    ctx.translate(L.ox + (k.x + pv) * s, base - k.y * s);
    ctx.rotate(-k.a);
    const w = k.w * s;
    const h = k.h * s;
    ctx.fillStyle = k.floor % 2 ? look.shade : look.wall;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(-w / 2, -h / 2, w, h * 0.12);
    ctx.fillStyle = look.glass;
    ctx.fillRect(-w * 0.22, -h * 0.2, w * 0.44, h * 0.38);
    ctx.strokeStyle = 'rgba(40,24,20,0.5)';
    ctx.lineWidth = Math.max(1, s * 0.02);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

export function drawChips(ctx: Ctx, chips: Chip[], L: Layout, base: number, pv: number) {
  const s = L.s;
  for (const c of chips) {
    const look = lookOf(c.look);
    ctx.save();
    ctx.translate(L.ox + (c.x + pv) * s, base - c.y * s);
    ctx.rotate(c.a);
    ctx.fillStyle = look.shade;
    ctx.fillRect(-c.s * s, -c.s * s * 0.7, c.s * s * 2, c.s * s * 1.4);
    ctx.restore();
  }
}

export function drawDust(ctx: Ctx, list: Dust[], L: Layout, base: number, pv: number) {
  const sp = puff();
  if (!sp) return;
  const s = L.s;
  for (const p of list) {
    const k = p.life / p.max;
    ctx.globalAlpha = Math.max(0, (1 - k) * (k < 0.15 ? k / 0.15 : 1)) * 0.9;
    const r = p.r * s;
    ctx.drawImage(sp, L.ox + (p.x + pv) * s - r, base - p.y * s - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}
