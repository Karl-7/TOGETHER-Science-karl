// Drawing for Thirsty plant: a terracotta pot cut in half on a table, showing potting soil, roots and the
// water moving through them, with a leafy plant above that holds its leaves out or wilts with the water it gets.
// Everything that never changes (wall, table, saucer, the pot's cut walls, soil grain) is drawn once per size.
import { roundRect } from '../../sims/kit/draw';
import { clamp, lerp, mixColor, rng } from '../_air/util';
import { innerHalfWidth, type PlantLayout, type Pt } from './layout';
import { plantPose, type LeafPose } from './pose';

type Ctx = CanvasRenderingContext2D;
type RGB = [number, number, number];

export interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  /** 0 falling, 1 splash fragment. */
  kind: 0 | 1;
}
/** A finger of water soaking down through the soil. */
export interface SoilDrop {
  x: number;
  y: number;
  vy: number;
  life: number;
}
/** A wisp of water vapour leaving the soil surface. */
export interface Vapour {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  r: number;
}
export interface CanState {
  x: number;
  y: number;
  /** 0 upright .. 1 fully tipped. */
  tilt: number;
  /** -1: spout points left, 1: spout points right. */
  facing: -1 | 1;
  /** Gentle wobble that invites a drag. */
  invite: boolean;
}

export interface PlantScene {
  layers: number[];
  /** 0..1 turgor: leaves held out at 1, wilted at 0. */
  turgor: number;
  /** 0..1 yellowing from waterlogged roots. */
  yellow: number;
  /** 0..1 dull, browning leaves from dry soil. */
  parched: number;
  /** 0..1 how hard the roots are drinking. */
  drink: number;
  /** 0..1 water standing in the saucer. */
  saucer: number;
  can: CanState | null;
  drops: Drop[];
  soilDrops: SoilDrop[];
  vapour: Vapour[];
}

/* ------------------------------------------------------------ geometry */

const outerHalf = (L: PlantLayout, y: number) => {
  const { pot } = L;
  const f = clamp((y - pot.top) / (pot.bottom - pot.top));
  return lerp(pot.w / 2, pot.bottomW / 2, f);
};

/** The pot's inside, from the rim down to the floor of the pot. */
function innerPath(ctx: Ctx, L: PlantLayout, yTop: number, yBot: number) {
  const { cx } = L.pot;
  const a = innerHalfWidth(L, yTop);
  const b = innerHalfWidth(L, yBot);
  ctx.beginPath();
  ctx.moveTo(cx - a, yTop);
  ctx.lineTo(cx + a, yTop);
  ctx.lineTo(cx + b, yBot);
  ctx.lineTo(cx - b, yBot);
  ctx.closePath();
}

/** Tip position of the can's spout in stage pixels, for starting the stream. */
export function spoutTip(c: Pick<CanState, 'x' | 'y' | 'tilt' | 'facing'>, size: number): Pt {
  const a = -c.tilt * 0.78;
  const lx = -1.12 * size;
  const ly = -0.4 * size;
  const sx = -c.facing;
  return {
    x: c.x + sx * (lx * Math.cos(a) - ly * Math.sin(a)),
    y: c.y + (lx * Math.sin(a) + ly * Math.cos(a)),
  };
}

/* ------------------------------------------------------------ cached layers */

interface Layers {
  back: HTMLCanvasElement;
  /** The pot's cut walls, cropped to the pot so only that area is composited each frame. */
  front: HTMLCanvasElement;
  fx: number;
  fy: number;
  fw: number;
  fh: number;
  dry: HTMLCanvasElement;
  wet: HTMLCanvasElement;
  /** Soil texture origin and size in stage px. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dpr: number;
  /** Soil with its roots, redrawn only when the moisture profile has moved. */
  soil: HTMLCanvasElement | null;
  soilFor: number[] | null;
  /** Frames since the soil was last redrawn. */
  soilAge: number;
  /** Cumulative lengths along each main root, for the water moving up them. */
  rootLens: number[][];
}

const cache = new Map<string, Layers>();

function offscreen(w: number, h: number, dpr: number): [HTMLCanvasElement, Ctx] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w * dpr));
  c.height = Math.max(1, Math.ceil(h * dpr));
  const g = c.getContext('2d');
  if (!g) return null;
  g.scale(dpr, dpr);
  return [c, g];
}

function layersFor(L: PlantLayout, dpr: number): Layers | null {
  const key = `${Math.round(L.w)}x${Math.round(L.h)}@${dpr}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const back = offscreen(L.w, L.h, dpr);
  const pad = L.pot.wall * 1.05 + 4;
  const fx = Math.floor(L.pot.cx - L.pot.w / 2 - pad);
  const fy = Math.floor(L.pot.top - 4);
  const fw = Math.ceil(L.pot.w + pad * 2);
  const fh = Math.ceil(L.pot.bottom - L.pot.top + 8);
  const front = offscreen(fw, fh, dpr);
  const sx = L.opening.x0 - 2;
  const sy = L.soil.y0 - 2;
  const sw = L.opening.x1 - L.opening.x0 + 4;
  const sh = L.soil.y1 - L.soil.y0 + 4;
  const dry = offscreen(sw, sh, dpr);
  const wet = offscreen(sw, sh, dpr);
  if (!back || !front || !dry || !wet) return null;
  drawBack(back[1], L);
  front[1].translate(-fx, -fy);
  drawFront(front[1], L);
  for (const [g, isWet] of [[dry[1], false], [wet[1], true]] as const) {
    drawSoilTexture(g, sw, sh, L.u, isWet);
    // Trim the texture to the inside of the pot once, so it never needs clipping per frame.
    g.globalCompositeOperation = 'destination-in';
    g.translate(-sx, -sy);
    innerPath(g, L, L.soil.y0, L.soil.y1);
    g.fill();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
  }
  const out: Layers = { back: back[0], front: front[0], fx, fy, fw, fh, dry: dry[0], wet: wet[0], sx, sy, sw, sh, dpr, soil: null, soilFor: null, soilAge: 0, rootLens: L.roots.map((r) => cumulative(r.pts)) };
  if (cache.size > 3) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return out;
}

function drawBack(ctx: Ctx, L: PlantLayout) {
  const { w, h, pot, u } = L;
  // Wall, lit from a window to the upper left.
  const wall = ctx.createLinearGradient(0, 0, 0, L.shelfY);
  wall.addColorStop(0, '#ece8e1');
  wall.addColorStop(1, '#dcd5ca');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, w, L.shelfY);
  const light = ctx.createRadialGradient(w * 0.18, h * 0.05, 0, w * 0.18, h * 0.05, Math.max(w, h) * 0.75);
  light.addColorStop(0, 'rgba(255,253,246,0.55)');
  light.addColorStop(1, 'rgba(255,253,246,0)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, L.shelfY);

  // Oak table: top surface in perspective, then the front edge.
  const topH = Math.max(14, pot.w * 0.16);
  const tabTop = L.shelfY - topH * 0.55;
  const tg = ctx.createLinearGradient(0, tabTop, 0, tabTop + topH);
  tg.addColorStop(0, '#cdb08b');
  tg.addColorStop(1, '#dcc29f');
  ctx.fillStyle = tg;
  ctx.fillRect(0, tabTop, w, topH);
  const fg = ctx.createLinearGradient(0, tabTop + topH, 0, h);
  fg.addColorStop(0, '#a88660');
  fg.addColorStop(1, '#8a6a4a');
  ctx.fillStyle = fg;
  ctx.fillRect(0, tabTop + topH, w, h - tabTop - topH);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(0, tabTop + topH, w, 1.2);
  const r = rng(21);
  ctx.strokeStyle = 'rgba(110,80,50,0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const y = tabTop + topH + 6 + r() * (h - tabTop - topH);
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 8, w * 0.6, y + (r() - 0.5) * 8, w, y + (r() - 0.5) * 6);
  }
  ctx.stroke();

  // Saucer and its soft contact shadow.
  const sTop = pot.bottom - pot.w * 0.03;
  const sHalfT = pot.bottomW / 2 + pot.w * 0.11;
  const sHalfB = pot.bottomW / 2 + pot.w * 0.07;
  const sh = ctx.createRadialGradient(pot.cx, L.shelfY, 0, pot.cx, L.shelfY, sHalfT * 1.5);
  sh.addColorStop(0, 'rgba(60,40,25,0.28)');
  sh.addColorStop(1, 'rgba(60,40,25,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(pot.cx, L.shelfY, sHalfT * 1.5, topH * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = terracottaSide(ctx, pot.cx, sHalfT);
  ctx.beginPath();
  ctx.moveTo(pot.cx - sHalfT, sTop);
  ctx.lineTo(pot.cx + sHalfT, sTop);
  ctx.lineTo(pot.cx + sHalfB, L.shelfY);
  ctx.lineTo(pot.cx - sHalfB, L.shelfY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,230,210,0.25)';
  ctx.fillRect(pot.cx - sHalfT, sTop, sHalfT * 2, Math.max(1.5, u * 0.12));

  // Inside of the pot behind the cut: the far wall, in shadow under the rim.
  const ig = ctx.createLinearGradient(0, pot.top, 0, L.soil.y0 + u);
  ig.addColorStop(0, '#7e3f25');
  ig.addColorStop(1, '#a35a37');
  ctx.fillStyle = ig;
  innerPath(ctx, L, pot.top + pot.rimH * 0.5, L.soil.y1);
  ctx.fill();
  // The far side of the rim, seen across the cut.
  const ri = innerHalfWidth(L, pot.top) - pot.wall * 0.35;
  const rg = ctx.createLinearGradient(0, pot.top, 0, pot.top + pot.rimH);
  rg.addColorStop(0, '#b86640');
  rg.addColorStop(1, '#8e4529');
  ctx.fillStyle = rg;
  ctx.fillRect(pot.cx - ri, pot.top, ri * 2, pot.rimH);
  ctx.fillStyle = 'rgba(255,220,190,0.35)';
  ctx.fillRect(pot.cx - ri, pot.top, ri * 2, Math.max(1.5, u * 0.12));
  const ib = ctx.createLinearGradient(pot.cx - pot.w / 2, 0, pot.cx + pot.w / 2, 0);
  ib.addColorStop(0, 'rgba(40,15,5,0.35)');
  ib.addColorStop(0.5, 'rgba(40,15,5,0)');
  ib.addColorStop(1, 'rgba(40,15,5,0.25)');
  ctx.fillStyle = ib;
  ctx.fill();
}

function terracottaSide(ctx: Ctx, cx: number, half: number) {
  const g = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
  g.addColorStop(0, '#9c4c2b');
  g.addColorStop(0.3, '#c66f45');
  g.addColorStop(0.55, '#b9623c');
  g.addColorStop(1, '#8a4126');
  return g;
}

/** The pot's walls where the cut passes through them: fired clay, with grain. */
function drawFront(ctx: Ctx, L: PlantLayout) {
  const { pot, u } = L;
  const { cx } = pot;
  const yRim = pot.top + pot.rimH;
  const over = pot.wall * 1.05;
  const floorTop = L.soil.y1;
  const hole = pot.w * 0.045;
  ctx.save();
  ctx.beginPath();
  for (const s of [-1, 1]) {
    // Wall from under the rim down to the floor.
    ctx.moveTo(cx + s * outerHalf(L, yRim), yRim);
    ctx.lineTo(cx + s * outerHalf(L, pot.bottom), pot.bottom);
    ctx.lineTo(cx + s * hole, pot.bottom);
    ctx.lineTo(cx + s * hole, floorTop);
    ctx.lineTo(cx + s * innerHalfWidth(L, floorTop), floorTop);
    ctx.lineTo(cx + s * innerHalfWidth(L, yRim), yRim);
    ctx.closePath();
    // Rim: a thick rolled lip.
    const ro = pot.w / 2 + over;
    const ri = innerHalfWidth(L, pot.top) - pot.wall * 0.35;
    if (s < 0) roundRectPath(ctx, cx - ro, pot.top, ro - ri, pot.rimH, u * 0.25);
    else roundRectPath(ctx, cx + ri, pot.top, ro - ri, pot.rimH, u * 0.25);
  }
  const cut = ctx.createLinearGradient(0, pot.top, 0, pot.bottom);
  cut.addColorStop(0, '#d27c50');
  cut.addColorStop(1, '#b8653f');
  ctx.fillStyle = cut;
  ctx.fill();
  ctx.clip();
  // Clay grain on the cut face.
  const r = rng(33);
  const area = pot.w * pot.w;
  const n = Math.min(1600, Math.floor(area / 40));
  for (let i = 0; i < n; i++) {
    const x = cx - pot.w / 2 - over + r() * (pot.w + over * 2);
    const y = pot.top + r() * (pot.bottom - pot.top);
    ctx.fillStyle = r() < 0.5 ? 'rgba(120,50,25,0.22)' : 'rgba(255,215,180,0.22)';
    const s = 0.6 + r() * 1.2;
    ctx.fillRect(x, y, s, s);
  }
  // Shadow under the lip, light on top of it.
  ctx.fillStyle = 'rgba(70,25,10,0.25)';
  ctx.fillRect(cx - pot.w, yRim, pot.w * 2, Math.max(2, u * 0.3));
  ctx.fillStyle = 'rgba(255,225,195,0.4)';
  ctx.fillRect(cx - pot.w, pot.top, pot.w * 2, Math.max(1.5, u * 0.14));
  ctx.restore();
  ctx.strokeStyle = 'rgba(95,40,20,0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

/** Potting mix: fine crumbs, bark flecks and white perlite. The wet copy is darker with glints of water. */
function drawSoilTexture(ctx: Ctx, w: number, h: number, u: number, wet: boolean) {
  ctx.fillStyle = wet ? '#3d2a1d' : '#9a7854';
  ctx.fillRect(0, 0, w, h);
  const r = rng(77);
  const n = Math.min(9000, Math.floor((w * h) / 9));
  for (let i = 0; i < n; i++) {
    const x = r() * w;
    const y = r() * h;
    const k = r();
    const s = 0.7 + r() * 1.8;
    if (k < 0.45) ctx.fillStyle = wet ? 'rgba(20,12,8,0.5)' : 'rgba(95,68,44,0.6)';
    else if (k < 0.85) ctx.fillStyle = wet ? 'rgba(92,66,46,0.45)' : 'rgba(196,164,122,0.5)';
    else ctx.fillStyle = wet ? 'rgba(120,80,50,0.4)' : 'rgba(120,82,50,0.55)';
    ctx.fillRect(x, y, s, s * (0.6 + r() * 0.8));
  }
  // Bark flecks.
  const bark = Math.floor((w * h) / 900);
  for (let i = 0; i < bark; i++) {
    const x = r() * w;
    const y = r() * h;
    ctx.fillStyle = wet ? 'rgba(70,40,22,0.9)' : 'rgba(128,84,52,0.9)';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(r() * Math.PI);
    ctx.fillRect(-u * 0.25, -u * 0.07, u * (0.3 + r() * 0.35), u * (0.1 + r() * 0.08));
    ctx.restore();
  }
  // Perlite.
  const perl = Math.floor((w * h) / 900);
  for (let i = 0; i < perl; i++) {
    const x = r() * w;
    const y = r() * h;
    const s = u * (0.05 + r() * 0.08);
    ctx.fillStyle = wet ? 'rgba(178,176,166,0.85)' : 'rgba(232,229,220,0.9)';
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * (0.7 + r() * 0.3), r() * 3, 0, Math.PI * 2);
    ctx.fill();
    if (wet) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(x - s * 0.3, y - s * 0.4, s * 0.35, s * 0.3);
    }
  }
}

/* ------------------------------------------------------------ dynamic parts */

const wetLook = (v: number) => {
  const x = clamp(v / 0.72);
  return x * x * (3 - 2 * x);
};

function cumulative(pts: Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  return out;
}

/** Largest change in any layer since the soil was last drawn. */
function soilMoved(a: number[] | null, b: number[]): number {
  if (!a || a.length !== b.length) return 1;
  let m = 0;
  for (let i = 0; i < b.length; i++) m = Math.max(m, Math.abs(a[i]! - b[i]!));
  return m;
}

/** Dry soil, the wet copy laid over in strips blended between layers (a soft wetting front), and the roots. */
function renderSoil(L: PlantLayout, C: Layers, layers: number[]) {
  if (!C.soil) {
    const o = offscreen(C.sw, C.sh, C.dpr);
    if (!o) return;
    C.soil = o[0];
  }
  const g = C.soil.getContext('2d')!;
  const { soil } = L;
  const n = layers.length;
  g.setTransform(C.dpr, 0, 0, C.dpr, 0, 0);
  g.clearRect(0, 0, C.sw, C.sh);
  g.save();
  g.translate(-C.sx, -C.sy);
  g.drawImage(C.dry, C.sx, C.sy, C.sw, C.sh);
  const SUB = 3;
  const sub = soil.band / SUB;
  const sc = C.dpr;
  for (let i = 0; i < n; i++) {
    const a = layers[i] ?? 0;
    const b = layers[Math.min(n - 1, i + 1)] ?? a;
    for (let k = 0; k < SUB; k++) {
      const alpha = wetLook(lerp(a, b, k / SUB));
      if (alpha < 0.02) continue;
      const y = soil.y0 + i * soil.band + k * sub;
      g.globalAlpha = alpha;
      g.drawImage(C.wet, 0, (y - C.sy) * sc, C.wet.width, sub * sc + 1, C.sx, y, C.sw, sub + 1 / sc);
    }
  }
  g.globalAlpha = 1;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const r of L.roots) {
    const v = layers[Math.min(n - 1, Math.floor(r.tipDepth * n))] ?? 0;
    const moist = clamp(v / 0.45);
    g.strokeStyle = mixColor([150, 118, 82], [236, 224, 200], moist);
    g.lineWidth = r.width * (0.75 + 0.25 * moist);
    g.beginPath();
    r.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
  }
  g.restore();
  C.soilFor = layers.slice();
}

function drawSoil(ctx: Ctx, L: PlantLayout, C: Layers, S: PlantScene, time: number) {
  const { soil } = L;
  // Moisture creeps; redrawing the soil a few times a second is enough unless it jumps.
  const moved = soilMoved(C.soilFor, S.layers);
  C.soilAge++;
  if (moved > 0.05 || (moved > 0.003 && C.soilAge >= 6)) {
    renderSoil(L, C, S.layers);
    C.soilAge = 0;
  }
  if (C.soil) ctx.drawImage(C.soil, C.sx, C.sy, C.sw, C.sh);
  ctx.save();
  innerPath(ctx, L, soil.y0, soil.y1);
  ctx.clip();

  // Fingers of water soaking down ahead of the front.
  if (S.soilDrops.length) {
    ctx.strokeStyle = 'rgba(30,18,10,0.28)';
    ctx.lineWidth = Math.max(1.5, L.u * 0.26);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const d of S.soilDrops) {
      const len = L.u * 1.4 * d.life;
      ctx.moveTo(d.x, Math.max(soil.y0, d.y - len));
      ctx.lineTo(d.x + Math.sin(d.y * 0.08) * L.u * 0.15, d.y);
    }
    ctx.stroke();
  }

  drawRootFlow(ctx, L, C, S, time);
  ctx.restore();

  // Surface: a crumbly top line; standing water when the soil is saturated.
  const top = S.layers[0] ?? 0;
  const hw = innerHalfWidth(L, soil.y0);
  ctx.fillStyle = mixColor([150, 118, 84], [58, 40, 28], wetLook(top));
  ctx.beginPath();
  ctx.moveTo(L.pot.cx - hw, soil.y0 + 1);
  for (let i = 0; i <= 24; i++) {
    const x = L.pot.cx - hw + (i / 24) * hw * 2;
    ctx.lineTo(x, soil.y0 - Math.abs(Math.sin(i * 2.3)) * L.u * 0.18);
  }
  ctx.lineTo(L.pot.cx + hw, soil.y0 + 1);
  ctx.closePath();
  ctx.fill();
  const pool = clamp((top - 0.86) / 0.12);
  if (pool > 0) {
    ctx.fillStyle = `rgba(150,180,200,${0.55 * pool})`;
    ctx.fillRect(L.pot.cx - hw, soil.y0 - L.u * 0.28 * pool, hw * 2, L.u * 0.32 * pool);
    ctx.fillStyle = `rgba(255,255,255,${0.6 * pool})`;
    const gx = L.pot.cx - hw * 0.5 + Math.sin(time * 0.7) * hw * 0.08;
    ctx.fillRect(gx, soil.y0 - L.u * 0.24 * pool, hw * 0.5, Math.max(1, L.u * 0.06));
  }
}

/** Water drawn up the main roots toward the stem, as beads moving along each root. */
function drawRootFlow(ctx: Ctx, L: PlantLayout, C: Layers, S: PlantScene, time: number) {
  if (S.drink < 0.05) return;
  ctx.fillStyle = `rgba(150,198,235,${(0.6 * S.drink).toFixed(3)})`;
  ctx.beginPath();
  const rr = Math.max(0.9, L.u * 0.07);
  L.roots.forEach((r, ri) => {
    if (r.width < L.u * 0.1) return;
    const cum = C.rootLens[ri]!;
    const total = cum[cum.length - 1]!;
    const gap = L.u * 1.3;
    const shift = (time * L.u * 2.4 + ri * 7) % gap;
    for (let d = gap - shift; d < total; d += gap) {
      let i = 1;
      while (i < cum.length - 1 && cum[i]! < d) i++;
      const a = r.pts[i - 1]!;
      const b = r.pts[i]!;
      const k = (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1);
      const x = lerp(a.x, b.x, k);
      const y = lerp(a.y, b.y, k);
      ctx.moveTo(x + rr, y);
      ctx.arc(x, y, rr, 0, Math.PI * 2);
    }
  });
  ctx.fill();
}

/** Fired clay wicks water: the cut walls darken next to wet soil. */
function drawWallDamp(ctx: Ctx, L: PlantLayout, S: PlantScene) {
  const { pot, soil } = L;
  const n = S.layers.length;
  const g = ctx.createLinearGradient(0, soil.y0, 0, soil.y1);
  for (let i = 0; i < n; i++) g.addColorStop((i + 0.5) / n, `rgba(90,35,15,${(0.3 * wetLook(S.layers[i] ?? 0)).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(pot.cx + s * outerHalf(L, soil.y0), soil.y0);
    ctx.lineTo(pot.cx + s * outerHalf(L, soil.y1), soil.y1);
    ctx.lineTo(pot.cx + s * innerHalfWidth(L, soil.y1), soil.y1);
    ctx.lineTo(pot.cx + s * innerHalfWidth(L, soil.y0), soil.y0);
    ctx.closePath();
  }
  ctx.fill();
}

function drawSaucerWater(ctx: Ctx, L: PlantLayout, level: number) {
  if (level < 0.02) return;
  const { pot } = L;
  // Drained water sits in the saucer: seen as a bright film at its lip.
  const y = pot.bottom - pot.w * 0.03;
  const half = pot.bottomW / 2 + pot.w * 0.105;
  const a = clamp(level * 3);
  ctx.fillStyle = `rgba(120,160,185,${0.7 * a})`;
  ctx.fillRect(pot.cx - half, y - L.u * 0.12, half * 2, L.u * 0.22);
  ctx.fillStyle = `rgba(255,255,255,${0.75 * a})`;
  ctx.fillRect(pot.cx - half, y - L.u * 0.12, half * 2, Math.max(1, L.u * 0.05));
}

/* ------------------------------------------------------------ plant */

const GREEN: RGB = [52, 104, 50];
const GREEN_LIGHT: RGB = [104, 152, 78];
const YELLOW: RGB = [196, 178, 78];
const YELLOW_LIGHT: RGB = [224, 208, 116];
const PARCHED: RGB = [108, 112, 62];
const PARCHED_LIGHT: RGB = [146, 142, 86];
const BROWN: RGB = [128, 92, 50];

const mix3 = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgb = (c: RGB, k = 1) => `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`;

/** Colour steps per unit of yellowing or parching, so colour strings repeat between frames. */
const STEPS = 40;

function leafColors(lp: LeafPose, S: PlantScene) {
  const age = lp.spec.age;
  const yl = Math.round(clamp(S.yellow * 1.6 - (1 - age) * 0.7) * STEPS) / STEPS;
  const pr = Math.round(clamp(S.parched * 1.25 - (1 - age) * 0.25) * STEPS) / STEPS;
  const shade = lp.spec.depth < 0 ? 0.82 : lp.spec.depth > 0 ? 1.04 : 0.93;
  const base = mix3(mix3(GREEN, YELLOW, yl), PARCHED, pr * (1 - yl));
  const light = mix3(mix3(GREEN_LIGHT, YELLOW_LIGHT, yl), PARCHED_LIGHT, pr * (1 - yl));
  return { base, light, shade, tip: pr };
}

function drawLeaf(ctx: Ctx, L: PlantLayout, lp: LeafPose, S: PlantScene) {
  const col = leafColors(lp, S);
  // Stalk.
  ctx.strokeStyle = rgb(mix3(col.base, col.light, 0.45), col.shade);
  ctx.lineWidth = Math.max(1.4, L.u * 0.17);
  ctx.lineCap = 'round';
  ctx.beginPath();
  lp.stalk.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();

  // Blade, in its own frame: x along the midrib, y across. Two flat fills (shade side, lit side) and one
  // stroke for the veins: cheap enough to pose every leaf every frame, even on slow phones.
  const len = lp.length;
  const W = lp.half;
  const side = lp.spec.side;
  ctx.save();
  ctx.translate(lp.base.x, lp.base.y);
  ctx.rotate(lp.angle);
  ctx.fillStyle = rgb(col.base, col.shade);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.12, -W * 1.05, len * 0.62, -W * 1.02, len, 0);
  ctx.bezierCurveTo(len * 0.62, W * 1.02, len * 0.12, W * 1.05, 0, 0);
  ctx.fill();
  ctx.fillStyle = rgb(mix3(col.base, col.light, 0.55), col.shade);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.12, -side * W * 1.05, len * 0.62, -side * W * 1.02, len, 0);
  ctx.quadraticCurveTo(len * 0.5, side * W * 0.08, 0, 0);
  ctx.fill();
  if (col.tip > 0.05) {
    ctx.fillStyle = rgb(mix3(col.base, BROWN, Math.min(1, col.tip)), col.shade);
    ctx.beginPath();
    ctx.moveTo(len * 0.8, -W * 0.5);
    ctx.quadraticCurveTo(len * 0.93, -W * 0.25, len, 0);
    ctx.quadraticCurveTo(len * 0.93, W * 0.25, len * 0.8, W * 0.5);
    ctx.quadraticCurveTo(len * 0.86, 0, len * 0.8, -W * 0.5);
    ctx.fill();
  }
  ctx.strokeStyle = rgb(mix3(col.light, [232, 238, 196], 0.35), col.shade);
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = Math.max(0.6, L.u * 0.04);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(len * 0.94, 0);
  for (let k = 1; k <= 5; k++) {
    const x0 = len * (k / 6.4);
    const reach = W * 0.8 * Math.sin(Math.PI * Math.min(0.95, k / 6 + 0.12));
    for (const sgn of [-1, 1]) {
      ctx.moveTo(x0, 0);
      ctx.quadraticCurveTo(x0 + len * 0.07, sgn * reach * 0.6, x0 + len * 0.16, sgn * reach);
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawPlant(ctx: Ctx, L: PlantLayout, S: PlantScene, time: number) {
  const pose = plantPose(L, S.turgor, time);
  for (const lp of pose.leaves) drawLeaf(ctx, L, lp, S);
  // Crown where the stalks leave the soil.
  ctx.fillStyle = '#4c6b34';
  ctx.beginPath();
  ctx.ellipse(L.stemBase.x, L.stemBase.y, L.u * 0.5, L.u * 0.22, 0, Math.PI, 0);
  ctx.fill();
}

/* ------------------------------------------------------------ water */

function drawDrops(ctx: Ctx, L: PlantLayout, drops: Drop[]) {
  if (!drops.length) return;
  const r = Math.max(1.6, L.u * 0.15);
  ctx.fillStyle = 'rgba(132,182,222,0.9)';
  ctx.beginPath();
  for (const d of drops) {
    if (d.kind === 1) {
      const rr = r * 0.6 * Math.max(0.2, d.life);
      ctx.moveTo(d.x + rr, d.y);
      ctx.arc(d.x, d.y, rr, 0, Math.PI * 2);
      continue;
    }
    const v = Math.hypot(d.vx, d.vy);
    const stretch = 1 + Math.min(1.4, v / (L.u * 70));
    ctx.moveTo(d.x + r * stretch, d.y);
    ctx.ellipse(d.x, d.y, r * stretch, r * 0.85, Math.atan2(d.vy, d.vx), 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  for (const d of drops) {
    if (d.kind === 1) continue;
    const hr = r * 0.32;
    ctx.moveTo(d.x - r * 0.25 + hr, d.y - r * 0.3);
    ctx.arc(d.x - r * 0.25, d.y - r * 0.3, hr, 0, Math.PI * 2);
  }
  ctx.fill();
}

/** Vapour: faint soft puffs in one fill, brightest mid-life. */
function drawVapour(ctx: Ctx, vapour: Vapour[]) {
  if (!vapour.length) return;
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.beginPath();
  for (const v of vapour) {
    const a = Math.sin(Math.PI * clamp(v.life));
    if (a < 0.15) continue;
    const r = v.r * (1.6 - v.life * 0.6) * a;
    ctx.moveTo(v.x + r, v.y);
    ctx.arc(v.x, v.y, r, 0, Math.PI * 2);
    ctx.moveTo(v.x + r * 0.55, v.y);
    ctx.arc(v.x, v.y, r * 0.55, 0, Math.PI * 2);
  }
  ctx.fill();
}

/** A galvanised steel watering can with a long spout and a rose. */
export function drawCan(ctx: Ctx, c: CanState, size: number, time: number) {
  const wob = c.invite ? Math.sin(time * 3.2) * 0.05 : 0;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.scale(-c.facing, 1);
  ctx.rotate(-c.tilt * 0.78 + wob);
  const s = size;
  const steel = (x0: number, x1: number) => {
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, '#8d979c');
    g.addColorStop(0.35, '#d5dbdd');
    g.addColorStop(0.6, '#a9b2b6');
    g.addColorStop(1, '#727c81');
    return g;
  };
  // Handle.
  ctx.strokeStyle = '#7f898e';
  ctx.lineWidth = s * 0.08;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s * 0.3, -s * 0.36);
  ctx.bezierCurveTo(s * 0.8, -s * 0.56, s * 0.86, s * 0.12, s * 0.42, s * 0.14);
  ctx.stroke();
  // Spout.
  ctx.fillStyle = steel(-s * 1.1, -s * 0.4);
  ctx.beginPath();
  ctx.moveTo(-s * 0.4, s * 0.04);
  ctx.lineTo(-s * 0.4, s * 0.18);
  ctx.lineTo(-s * 1.08, -s * 0.33);
  ctx.lineTo(-s * 1.08, -s * 0.43);
  ctx.closePath();
  ctx.fill();
  // Rose.
  ctx.save();
  ctx.translate(-s * 1.12, -s * 0.4);
  ctx.rotate(-0.4);
  ctx.fillStyle = '#7b8489';
  roundRect(ctx, -s * 0.06, -s * 0.17, s * 0.12, s * 0.34, s * 0.04);
  ctx.fill();
  ctx.restore();
  // Body.
  ctx.fillStyle = steel(-s * 0.46, s * 0.46);
  roundRect(ctx, -s * 0.46, -s * 0.36, s * 0.92, s * 0.74, s * 0.08);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,70,75,0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(80,90,95,0.25)';
  ctx.fillRect(-s * 0.46, s * 0.12, s * 0.92, s * 0.05);
  ctx.fillRect(-s * 0.46, -s * 0.2, s * 0.92, s * 0.04);
  // Rim.
  ctx.fillStyle = '#9aa3a7';
  roundRect(ctx, -s * 0.5, -s * 0.42, s * 1, s * 0.08, s * 0.04);
  ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------ frame */

/** Paint the unchanging backdrop (wall, table, saucer, inside of the pot) once, e.g. onto a canvas behind the stage. */
export function drawPlantBackdrop(ctx: Ctx, L: PlantLayout, dpr = 1) {
  const C = layersFor(L, dpr);
  if (C) ctx.drawImage(C.back, 0, 0, L.w, L.h);
}

/** One frame. Pass `backdrop: false` when the backdrop is already painted behind this canvas. */
export function drawPlantScene(ctx: Ctx, L: PlantLayout, S: PlantScene, time: number, dpr = 1, backdrop = true) {
  const C = layersFor(L, dpr);
  if (!C) return;
  if (backdrop) ctx.drawImage(C.back, 0, 0, L.w, L.h);
  drawSaucerWater(ctx, L, S.saucer);
  drawSoil(ctx, L, C, S, time);
  ctx.drawImage(C.front, C.fx, C.fy, C.fw, C.fh);
  drawWallDamp(ctx, L, S);
  drawPlant(ctx, L, S, time);
  drawVapour(ctx, S.vapour);
  drawDrops(ctx, L, S.drops);
  if (S.can) drawCan(ctx, S.can, L.can.size, time);
}
