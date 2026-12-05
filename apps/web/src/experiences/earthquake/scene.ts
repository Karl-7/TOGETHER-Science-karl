// Drawing for the earthquake tower: a calm daylight street, a ground cross-section with soil strata, one concrete
// and glass tower that sways in its first mode, base isolators in a moat, cracks and dust. Static parts are
// painted once into cached layers per canvas size; the tower is drawn with a few batched paths per frame.
import { STOREY_M, WIDTH_M, clamp, modeShape, rng, type Crack } from './model';

type Ctx = CanvasRenderingContext2D;

export interface Layout {
  w: number;
  h: number;
  portrait: boolean;
  /** Ground surface (px). */
  gy: number;
  /** Tower centre (px). */
  cx: number;
  /** Highest point the roof may reach (px). */
  top: number;
  /** Side margin baked into the ground layer so it can slide sideways. */
  margin: number;
}

/** `clearAbove`: the y (px) where overlaid controls begin; the ground line and isolator pit stay above it. */
export function layoutFor(w: number, h: number, clearAbove = h): Layout {
  const portrait = h > w * 1.05;
  const small = w < 560;
  const top = portrait ? 132 : small ? 64 : 40;
  let gy = Math.round(portrait ? h * 0.6 : h * (small ? 0.66 : 0.7));
  // On a short stage (a phone turned sideways) the control panel reaches the ground line: lift the ground so the
  // tower's foot and the isolator pit (3.2 m deep at the largest scale the tower can take) stay in view.
  const sMax = Math.max(1, Math.min((gy - top - 8) / 22, ((portrait ? w * 0.62 : w * 0.34) / WIDTH_M)));
  gy = Math.max(top + 60, Math.min(gy, Math.round(clearAbove - 6 - 3.2 * sMax)));
  return {
    w,
    h,
    portrait,
    gy,
    cx: Math.round(portrait ? w * 0.6 : w * 0.5),
    top,
    margin: Math.ceil(w * 0.08),
  };
}

/** Pixels per metre so the tower fits, never zooming in past a 22 m frame. */
export function scaleFor(L: Layout, heightM: number): number {
  const byH = (L.gy - L.top - 8) / Math.max(heightM + 3, 22);
  const byW = (L.portrait ? L.w * 0.62 : L.w * 0.34) / WIDTH_M;
  return Math.max(1, Math.min(byH, byW));
}

// ---- cached layers ----------------------------------------------------------------------------------------

interface LayerCache {
  key: string;
  sky: HTMLCanvasElement | null;
  ground: HTMLCanvasElement | null;
}
const cache: LayerCache = { key: '', sky: null, ground: null };

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function noise(ctx: Ctx, w: number, h: number, alpha: number, seed: number) {
  const tile = makeCanvas(96, 96);
  const tc = tile.getContext('2d');
  if (!tc) return;
  const img = tc.createImageData(96, 96);
  const r = rng(seed);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(r() * 255);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = alpha;
  }
  tc.putImageData(img, 0, 0);
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return;
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, w, h);
}

function paintSky(c: Ctx, L: Layout) {
  const { w, gy } = L;
  const g = c.createLinearGradient(0, 0, 0, gy);
  g.addColorStop(0, '#c9d9e8');
  g.addColorStop(0.65, '#e4ebf0');
  g.addColorStop(1, '#efece6');
  c.fillStyle = g;
  c.fillRect(0, 0, w, gy + 2);
  // Far skyline, two hazy ranks.
  const r = rng(41);
  for (const [tone, hMax, base] of [
    ['rgba(150,164,180,0.35)', 0.34, 0.0],
    ['rgba(128,140,154,0.42)', 0.22, 0.0],
  ] as const) {
    c.fillStyle = tone;
    let x = -10;
    while (x < w + 10) {
      const bw = 18 + r() * 46;
      const bh = (0.05 + r() * hMax) * gy * (L.portrait ? 0.7 : 1);
      c.fillRect(x, gy - bh - base, bw - 3, bh + 2);
      x += bw;
    }
  }
  // Mid-ground low blocks either side for scale, kept clear of the tower.
  c.fillStyle = 'rgba(112,118,124,0.55)';
  for (const [fx, fw, fh] of [
    [0.02, 0.12, 0.1],
    [0.15, 0.09, 0.16],
    [0.8, 0.1, 0.13],
    [0.9, 0.12, 0.08],
  ] as const) {
    c.fillRect(fx * w, gy - fh * gy, fw * w, fh * gy + 2);
  }
}

const STRATA = [
  { name: 'Fill', to: 0.08, top: '#6b6358', bottom: '#5d564c' },
  { name: 'Clay', to: 0.36, top: '#8c6d4f', bottom: '#7a5d42' },
  { name: 'Sand and gravel', to: 0.66, top: '#b39a74', bottom: '#a28a64' },
  { name: 'Bedrock', to: 1, top: '#7d8188', bottom: '#666a71' },
];

function paintGround(c: Ctx, L: Layout, gw: number) {
  const { h, gy } = L;
  const depth = h - gy;
  // Pavement and road surface.
  c.fillStyle = '#9a968e';
  c.fillRect(0, 0, gw, 6);
  c.fillStyle = '#5c5d60';
  c.fillRect(0, 6, gw, 4);
  let y0 = 10;
  const r = rng(77);
  for (const s of STRATA) {
    const y1 = Math.round(10 + (depth - 10) * s.to);
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, s.top);
    g.addColorStop(1, s.bottom);
    c.fillStyle = g;
    // Wavy boundary so the layers look deposited, not ruled.
    c.beginPath();
    c.moveTo(0, y0);
    for (let x = 0; x <= gw; x += 24) c.lineTo(x, y0 + (s.name === 'Fill' ? 0 : Math.sin(x * 0.013 + y0) * 3));
    c.lineTo(gw, y1 + 4);
    c.lineTo(0, y1 + 4);
    c.closePath();
    c.fill();
    if (s.name === 'Sand and gravel') {
      for (let i = 0; i < gw * (y1 - y0) * 0.004; i++) {
        c.fillStyle = r() < 0.5 ? 'rgba(90,74,54,0.45)' : 'rgba(225,212,188,0.5)';
        c.beginPath();
        c.ellipse(r() * gw, y0 + r() * (y1 - y0), 1 + r() * 2.4, 0.8 + r() * 1.6, r() * 3, 0, Math.PI * 2);
        c.fill();
      }
    } else if (s.name === 'Bedrock') {
      c.strokeStyle = 'rgba(40,44,50,0.35)';
      c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i < gw / 40; i++) {
        const x = r() * gw;
        const y = y0 + 6 + r() * (y1 - y0);
        c.moveTo(x, y);
        c.lineTo(x + 8 + r() * 16, y + (r() - 0.5) * 10);
        c.lineTo(x + 14 + r() * 24, y + (r() - 0.5) * 16);
      }
      c.stroke();
    } else if (s.name === 'Clay') {
      c.strokeStyle = 'rgba(60,44,30,0.18)';
      c.beginPath();
      for (let yy = y0 + 8; yy < y1; yy += 9) {
        c.moveTo(0, yy);
        for (let x = 0; x <= gw; x += 30) c.lineTo(x, yy + Math.sin(x * 0.02 + yy) * 1.5);
      }
      c.stroke();
    }
    y0 = y1;
  }
  noise(c, gw, depth, 16, 9);
}

/** Sky and far city, then the ground cross-section shifted by `shiftPx` (ground motion). */
export function drawBackdrop(ctx: Ctx, L: Layout, dpr: number, shiftPx: number) {
  const key = `${L.w}x${L.h}@${dpr}|${L.gy}`;
  if (cache.key !== key) {
    cache.key = key;
    const sky = makeCanvas(L.w * dpr, (L.gy + 2) * dpr);
    const sc = sky.getContext('2d');
    if (sc) {
      sc.scale(dpr, dpr);
      paintSky(sc, L);
    }
    const gw = L.w + 2 * L.margin;
    const ground = makeCanvas(gw * dpr, (L.h - L.gy) * dpr);
    const gc = ground.getContext('2d');
    if (gc) {
      gc.scale(dpr, dpr);
      paintGround(gc, L, gw);
    }
    cache.sky = sky;
    cache.ground = ground;
  }
  if (cache.sky) ctx.drawImage(cache.sky, 0, 0, L.w, L.gy + 2);
  if (cache.ground) {
    const sh = clamp(shiftPx, -L.margin, L.margin);
    ctx.drawImage(cache.ground, -L.margin + sh, L.gy, L.w + 2 * L.margin, L.h - L.gy);
  }
}

// ---- the tower --------------------------------------------------------------------------------------------

export interface TowerPose {
  floors: number;
  /** px per metre. */
  s: number;
  /** Horizontal offset of the building's base (px), and of the ground (px). */
  base: number;
  ground: number;
  /** Roof offset relative to the base (px). */
  roof: number;
  isolated: boolean;
  /** Isolator shear (px): base offset minus ground offset. */
  shear: number;
  damage: number;
  cracks: Crack[];
}

const PIT_M = 2.6;
const MOAT_M = 1.0;

/** Foundation: a moat with rubber bearings when isolated, a plain footing otherwise. Drawn under the ground line. */
export function drawFoundation(ctx: Ctx, L: Layout, P: TowerPose) {
  const { s } = P;
  const half = (WIDTH_M / 2) * s;
  const gx = L.cx + P.ground;
  const bx = L.cx + P.base;
  if (P.isolated) {
    const moat = MOAT_M * s;
    const pit = PIT_M * s;
    // Retaining walls and pit floor move with the ground.
    ctx.fillStyle = '#a7a39b';
    ctx.fillRect(gx - half - moat - 0.5 * s, L.gy, 0.5 * s, pit + 0.6 * s);
    ctx.fillRect(gx + half + moat, L.gy, 0.5 * s, pit + 0.6 * s);
    ctx.fillRect(gx - half - moat - 0.5 * s, L.gy + pit, 2 * (half + moat) + s, 0.6 * s);
    ctx.fillStyle = '#d9d5cc';
    ctx.fillRect(gx - half - moat, L.gy, 2 * (half + moat), pit);
    // Bearings: dark rubber with steel shims, sheared by the isolator displacement.
    const bh = 0.9 * s;
    const bw = Math.max(4, 1.6 * s);
    const yTop = L.gy + pit - bh;
    const n = 5;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const xb = bx - half + u * 2 * half;
      const xg = gx - half + u * 2 * half;
      ctx.fillStyle = '#2d2f33';
      ctx.beginPath();
      ctx.moveTo(xg - bw / 2, L.gy + pit);
      ctx.lineTo(xg + bw / 2, L.gy + pit);
      ctx.lineTo(xb + bw / 2, yTop);
      ctx.lineTo(xb - bw / 2, yTop);
      ctx.closePath();
      ctx.fill();
      if (bh > 6) {
        ctx.strokeStyle = 'rgba(170,176,184,0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const k of [0.33, 0.66]) {
          const xx = xg + (xb - xg) * k;
          ctx.moveTo(xx - bw / 2, L.gy + pit - bh * k);
          ctx.lineTo(xx + bw / 2, L.gy + pit - bh * k);
        }
        ctx.stroke();
      }
    }
    // Basement box riding on the bearings.
    ctx.fillStyle = '#8f8b84';
    ctx.fillRect(bx - half, L.gy - 1, 2 * half, pit - bh + 1);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(bx - half, yTop - 0.35 * s, 2 * half, 0.35 * s);
  } else {
    ctx.fillStyle = '#8f8b84';
    ctx.fillRect(gx - half - 0.6 * s, L.gy, 2 * half + 1.2 * s, 1.4 * s);
    ctx.fillStyle = 'rgba(0,0,0,0.1)';
    ctx.fillRect(gx - half - 0.6 * s, L.gy + 1.4 * s - 2, 2 * half + 1.2 * s, 2);
  }
}

const PANES = new Map<number, boolean[]>();
function brightPanes(floors: number, bays: number) {
  const key = floors * 100 + bays;
  let p = PANES.get(key);
  if (!p) {
    const r = rng(key + 5);
    p = Array.from({ length: floors * bays }, () => r() < 0.22);
    PANES.set(key, p);
  }
  return p;
}

/** The tower above ground: concrete frame, glass bays, slab edges, roof plant, cracks. */
export function drawTower(ctx: Ctx, L: Layout, P: TowerPose) {
  const { s, floors } = P;
  const half = (WIDTH_M / 2) * s;
  const H = floors * STOREY_M;
  const hp = STOREY_M * s;
  const bays = 4;
  const bayW = (2 * half) / bays;
  const off = (z: number) => L.cx + P.base + P.roof * modeShape(z / H);
  const Y = (z: number) => L.gy - z * s;

  // Soft contact shadow on the pavement.
  ctx.fillStyle = 'rgba(40,36,30,0.16)';
  ctx.beginPath();
  ctx.ellipse(L.cx + P.base, L.gy + 2, half * 1.15, Math.max(3, 0.7 * s), 0, 0, Math.PI * 2);
  ctx.fill();

  // Concrete body as one polygon up the left edge and down the right.
  const steps = Math.min(floors, 30);
  const body = ctx.createLinearGradient(L.cx - half, 0, L.cx + half, 0);
  body.addColorStop(0, '#c9c5bd');
  body.addColorStop(0.55, '#b7b3ab');
  body.addColorStop(1, '#9e9a93');
  ctx.fillStyle = body;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const z = (i / steps) * H;
    ctx.lineTo(off(z) - half, Y(z));
  }
  for (let i = steps; i >= 0; i--) {
    const z = (i / steps) * H;
    ctx.lineTo(off(z) + half, Y(z));
  }
  ctx.closePath();
  ctx.fill();

  // Glass: one pane per bay per storey, inset from the columns and above the spandrel.
  const glass = ctx.createLinearGradient(0, Y(H), 0, L.gy);
  glass.addColorStop(0, '#8fa4b6');
  glass.addColorStop(0.5, '#5e7487');
  glass.addColorStop(1, '#4a5d6e');
  const inset = Math.max(1, 0.55 * s);
  const bright = brightPanes(floors, bays);
  const paths: [Path2D, Path2D] = [new Path2D(), new Path2D()];
  for (let f = 0; f < floors; f++) {
    const z0 = f * STOREY_M + (f === 0 ? 0.25 : 0.95);
    const z1 = f * STOREY_M + 2.85;
    const o0 = off(z0);
    const o1 = off(z1);
    for (let b = 0; b < bays; b++) {
      const x0 = -half + b * bayW + inset;
      const x1 = -half + (b + 1) * bayW - inset;
      const p = paths[bright[f * bays + b] ? 1 : 0];
      p.moveTo(o0 + x0, Y(z0));
      p.lineTo(o0 + x1, Y(z0));
      p.lineTo(o1 + x1, Y(z1));
      p.lineTo(o1 + x0, Y(z1));
      p.closePath();
    }
  }
  ctx.fillStyle = glass;
  ctx.fill(paths[0]);
  ctx.fillStyle = 'rgba(178,198,214,0.95)';
  ctx.fill(paths[1]);

  // Mullions and slab edges.
  if (hp > 9) {
    ctx.strokeStyle = 'rgba(60,66,72,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let f = 0; f < floors; f++) {
      const z0 = f * STOREY_M + 0.95;
      const z1 = f * STOREY_M + 2.85;
      for (let b = 0; b < bays; b++) {
        const xm = -half + (b + 0.5) * bayW;
        ctx.moveTo(off(z0) + xm, Y(z0));
        ctx.lineTo(off(z1) + xm, Y(z1));
      }
    }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(232,229,222,0.9)';
  ctx.lineWidth = Math.max(1, 0.28 * s);
  ctx.beginPath();
  for (let f = 1; f <= floors; f++) {
    const z = f * STOREY_M;
    ctx.moveTo(off(z) - half, Y(z));
    ctx.lineTo(off(z) + half, Y(z));
  }
  ctx.stroke();

  // Roof: parapet and a plant room set back from the edge.
  const ro = off(H);
  ctx.fillStyle = '#a8a49c';
  ctx.fillRect(ro - half, Y(H) - 0.9 * s, 2 * half, 0.9 * s);
  ctx.fillStyle = '#8d8a84';
  ctx.fillRect(ro - half * 0.45, Y(H) - 3.2 * s, half * 0.7, 2.3 * s);
  ctx.fillStyle = '#6d6e70';
  ctx.fillRect(ro + half * 0.4, Y(H) - 2 * s, half * 0.28, 1.1 * s);
  // Entrance canopy.
  const eo = off(3);
  ctx.fillStyle = '#5a5c60';
  ctx.fillRect(eo - bayW * 0.6, Y(3.05), bayW * 1.2, Math.max(2, 0.3 * s));

  drawCracks(ctx, L, P, off, Y, half);
}

function drawCracks(ctx: Ctx, L: Layout, P: TowerPose, off: (z: number) => number, Y: (z: number) => number, half: number) {
  if (P.damage <= 0) return;
  const main = new Path2D();
  const lip = new Path2D();
  const lw = Math.max(1, P.s * 0.16);
  for (const c of P.cracks) {
    if (c.at > P.damage) break;
    const grow = clamp((P.damage - c.at) * 10, 0, 1);
    const n = Math.max(2, Math.ceil((c.pts.length / 2) * grow));
    for (let k = 0; k < n; k++) {
      const u = c.pts[k * 2]!;
      const v = c.pts[k * 2 + 1]!;
      const z = (c.storey + v) * STOREY_M;
      const x = off(z) - half + u * 2 * half;
      const y = Y(z);
      if (k === 0) {
        main.moveTo(x, y);
        lip.moveTo(x + lw, y + lw * 0.5);
      } else {
        main.lineTo(x, y);
        lip.lineTo(x + lw, y + lw * 0.5);
      }
    }
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(245,242,236,0.55)';
  ctx.lineWidth = lw;
  ctx.stroke(lip);
  ctx.strokeStyle = 'rgba(34,30,27,0.88)';
  ctx.lineWidth = lw;
  ctx.stroke(main);
  void L;
}

// ---- dust -------------------------------------------------------------------------------------------------

export interface Dust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  age: number;
}

let sprite: HTMLCanvasElement | null = null;
function dustSprite() {
  if (sprite) return sprite;
  sprite = makeCanvas(64, 64);
  const c = sprite.getContext('2d');
  if (c) {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(176,164,146,0.55)');
    g.addColorStop(0.5, 'rgba(176,164,146,0.22)');
    g.addColorStop(1, 'rgba(176,164,146,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }
  return sprite;
}

export const DUST_MAX = 80;

/** Add a puff at (x, y) in px. */
export function addDust(dust: Dust[], x: number, y: number, size: number, rand: () => number = Math.random) {
  if (dust.length >= DUST_MAX) dust.shift();
  dust.push({ x, y, vx: (rand() - 0.5) * 18, vy: -6 - rand() * 14, r: size * (0.6 + rand() * 0.6), life: 1.6 + rand() * 1.6, age: 0 });
}

export function stepDust(dust: Dust[], dt: number) {
  for (let i = dust.length - 1; i >= 0; i--) {
    const d = dust[i]!;
    d.age += dt;
    if (d.age >= d.life) {
      dust.splice(i, 1);
      continue;
    }
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vx *= 1 - dt * 0.8;
    d.vy *= 1 - dt * 0.6;
    d.r += dt * 9;
  }
}

export function drawDust(ctx: Ctx, dust: Dust[]) {
  if (!dust.length) return;
  const img = dustSprite();
  for (const d of dust) {
    const k = d.age / d.life;
    ctx.globalAlpha = Math.min(1, k * 6) * (1 - k);
    ctx.drawImage(img, d.x - d.r, d.y - d.r, d.r * 2, d.r * 2);
  }
  ctx.globalAlpha = 1;
}
