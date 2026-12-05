// Drawing for Thirsty plant: a cutaway pot (soil, roots, plant) in soft flat illustration.
import { roundRect } from '../../sims/kit/draw';
import { clamp, lerp, mixColor, smooth } from '../_air/util';
import { innerHalfWidth, type PlantLayout, type Pt } from './layout';
import { DRY, HAPPY_HI, HAPPY_LO, LAYERS, SOGGY, type Stage } from './model';
import { along, cumulative, plantPose, type PlantPose } from './pose';

type Ctx = CanvasRenderingContext2D;

export interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  /** 0 falling, 1 splash fragment. */
  kind: 0 | 1;
}
export interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  ph: number;
  /** Seconds since it popped, or -1. */
  pop: number;
}
export interface SoilDrop {
  x: number;
  y: number;
  vy: number;
  life: number;
}
export interface FlowDot {
  kind: 'root' | 'leaf';
  idx: number;
  s: number;
  /** Path fractions per second. */
  speed: number;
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
  m: number;
  droop: number;
  yellow: number;
  soggy: number;
  growth: number;
  progress: number;
  bloomed: boolean;
  /** Seconds since the flower opened, or -1. */
  bloomT: number;
  stage: Stage;
  can: CanState | null;
  drops: Drop[];
  bubbles: Bubble[];
  soilDrops: SoilDrop[];
  dots: FlowDot[];
}

const DRY_SOIL: [number, number, number] = [226, 190, 134];
const WET_SOIL: [number, number, number] = [88, 58, 40];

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

export function drawCan(ctx: Ctx, c: CanState, size: number, time: number) {
  const wob = c.invite ? Math.sin(time * 4) * 0.07 : 0;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.scale(-c.facing, 1);
  ctx.rotate(-c.tilt * 0.78 + wob);
  const s = size;
  // Soft shadow.
  ctx.fillStyle = 'rgba(40,60,90,0.12)';
  ctx.beginPath();
  ctx.ellipse(0, s * 0.42, s * 0.55, s * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  // Handle.
  ctx.strokeStyle = '#2f86bf';
  ctx.lineWidth = s * 0.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s * 0.34, -s * 0.28);
  ctx.bezierCurveTo(s * 0.78, -s * 0.5, s * 0.82, s * 0.16, s * 0.38, s * 0.16);
  ctx.stroke();
  // Spout.
  ctx.fillStyle = '#3d9bd8';
  ctx.beginPath();
  ctx.moveTo(-s * 0.4, s * 0.02);
  ctx.lineTo(-s * 0.4, s * 0.2);
  ctx.lineTo(-s * 1.1, -s * 0.3);
  ctx.lineTo(-s * 1.1, -s * 0.46);
  ctx.closePath();
  ctx.fill();
  // Rose.
  ctx.fillStyle = '#2f86bf';
  ctx.save();
  ctx.translate(-s * 1.12, -s * 0.4);
  ctx.rotate(-0.4);
  roundRect(ctx, -s * 0.07, -s * 0.18, s * 0.14, s * 0.36, s * 0.05);
  ctx.fill();
  ctx.restore();
  // Body.
  ctx.fillStyle = '#58b2ee';
  roundRect(ctx, -s * 0.46, -s * 0.34, s * 0.92, s * 0.72, s * 0.14);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  roundRect(ctx, -s * 0.36, -s * 0.26, s * 0.14, s * 0.5, s * 0.06);
  ctx.fill();
  ctx.fillStyle = '#2f86bf';
  roundRect(ctx, -s * 0.46, s * 0.18, s * 0.92, s * 0.1, s * 0.04);
  ctx.fill();
  // Lid.
  ctx.fillStyle = '#3d9bd8';
  roundRect(ctx, -s * 0.3, -s * 0.4, s * 0.6, s * 0.1, s * 0.05);
  ctx.fill();
  ctx.restore();
}

function drawBackdropStatic(ctx: Ctx, L: PlantLayout) {
  const { w, h } = L;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#fff7e4');
  g.addColorStop(1, '#e5f4ec');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Spotlight behind the plant.
  const sp = ctx.createRadialGradient(L.pot.cx, L.stemBase.y - L.plantH * 0.4, 0, L.pot.cx, L.stemBase.y - L.plantH * 0.4, L.pot.w * 1.5);
  sp.addColorStop(0, 'rgba(255,255,255,0.85)');
  sp.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sp;
  ctx.fillRect(0, 0, w, h);
  // Shelf.
  const t = Math.max(10, L.pot.w * 0.05);
  ctx.fillStyle = 'rgba(90,60,30,0.14)';
  roundRect(ctx, 10, L.shelfY + 6, w - 20, t, t / 2);
  ctx.fill();
  const sg = ctx.createLinearGradient(0, L.shelfY, 0, L.shelfY + t);
  sg.addColorStop(0, '#e6b27a');
  sg.addColorStop(1, '#cf9459');
  ctx.fillStyle = sg;
  roundRect(ctx, 6, L.shelfY, w - 12, t, t / 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(14, L.shelfY + 2, w - 28, 2);
  drawPot(ctx, L);
}

function drawBackdropSky(ctx: Ctx, L: PlantLayout, time: number) {
  const { w } = L;
  // Sun.
  const sx = w - L.u * 4.2;
  const sy = 64 + L.u * 2.6;
  const sr = L.u * 1.7;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(time * 0.08);
  ctx.strokeStyle = 'rgba(255,200,70,0.55)';
  ctx.lineWidth = L.u * 0.28;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    ctx.moveTo(Math.cos(a) * sr * 1.35, Math.sin(a) * sr * 1.35);
    ctx.lineTo(Math.cos(a) * sr * 1.75, Math.sin(a) * sr * 1.75);
  }
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#ffd25a';
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(sx - sr * 0.3, sy - sr * 0.3, sr * 0.45, 0, Math.PI * 2);
  ctx.fill();
  // Clouds.
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 2; i++) {
    const cx = ((time * (6 + i * 3) + i * w * 0.55) % (w + 200)) - 100;
    const cy = 64 + L.u * (2 + i * 2.6);
    const r = L.u * (0.8 + i * 0.25);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.arc(cx + r * 1.1, cy + r * 0.2, r * 0.8, 0, Math.PI * 2);
    ctx.arc(cx - r * 1.0, cy + r * 0.25, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
}

let staticLayer: { c: HTMLCanvasElement; key: string } | null = null;

function drawBackdrop(ctx: Ctx, L: PlantLayout, time: number) {
  const m = ctx.getTransform();
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const key = `${cw}x${ch}|${m.a}|${L.w}|${L.h}|${L.u}|${L.pot.cx}|${L.pot.w}|${L.pot.top}|${L.shelfY}|${L.stemBase.y}`;
  if (!staticLayer || staticLayer.key !== key) {
    const c = staticLayer?.c ?? document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const sc = c.getContext('2d');
    if (sc) {
      sc.setTransform(m);
      drawBackdropStatic(sc, L);
    }
    staticLayer = { c, key };
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(staticLayer.c, 0, 0);
  ctx.restore();
  drawBackdropSky(ctx, L, time);
}

function soilPath(ctx: Ctx, L: PlantLayout, y0: number, y1: number) {
  const hw0 = innerHalfWidth(L, y0);
  const hw1 = innerHalfWidth(L, y1);
  const r = L.pot.w * 0.04;
  ctx.beginPath();
  ctx.moveTo(L.pot.cx - hw0, y0);
  ctx.lineTo(L.pot.cx + hw0, y0);
  ctx.lineTo(L.pot.cx + hw1, y1 - r);
  ctx.quadraticCurveTo(L.pot.cx + hw1, y1, L.pot.cx + hw1 - r, y1);
  ctx.lineTo(L.pot.cx - hw1 + r, y1);
  ctx.quadraticCurveTo(L.pot.cx - hw1, y1, L.pot.cx - hw1, y1 - r);
  ctx.closePath();
}

function drawPot(ctx: Ctx, L: PlantLayout) {
  const { pot } = L;
  const r = pot.w * 0.06;
  ctx.fillStyle = 'rgba(90,60,30,0.16)';
  ctx.beginPath();
  ctx.ellipse(pot.cx, pot.bottom + 4, pot.w * 0.5, pot.w * 0.04, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createLinearGradient(pot.cx - pot.w / 2, 0, pot.cx + pot.w / 2, 0);
  g.addColorStop(0, '#d9693f');
  g.addColorStop(0.35, '#ea8458');
  g.addColorStop(1, '#cf5f36');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(pot.cx - pot.w / 2, pot.top);
  ctx.lineTo(pot.cx + pot.w / 2, pot.top);
  ctx.lineTo(pot.cx + pot.bottomW / 2, pot.bottom - r);
  ctx.quadraticCurveTo(pot.cx + pot.bottomW / 2, pot.bottom, pot.cx + pot.bottomW / 2 - r, pot.bottom);
  ctx.lineTo(pot.cx - pot.bottomW / 2 + r, pot.bottom);
  ctx.quadraticCurveTo(pot.cx - pot.bottomW / 2, pot.bottom, pot.cx - pot.bottomW / 2, pot.bottom - r);
  ctx.closePath();
  ctx.fill();
}

function drawSoil(ctx: Ctx, L: PlantLayout, S: PlantScene, time: number) {
  const { soil, pot } = L;
  ctx.save();
  soilPath(ctx, L, soil.y0, soil.y1);
  ctx.clip();
  // Cutaway back: soil colour follows how wet each layer is.
  const g = ctx.createLinearGradient(0, soil.y0, 0, soil.y1);
  for (let i = 0; i < LAYERS; i++) {
    const w = clamp(S.layers[i] ?? 0);
    g.addColorStop(clamp((i + 0.5) / LAYERS), mixColor(DRY_SOIL, WET_SOIL, smooth(w * 1.05)));
  }
  ctx.fillStyle = g;
  ctx.fillRect(pot.cx - pot.w, soil.y0, pot.w * 2, soil.y1 - soil.y0);
  // Mottling: darker patches where it is wetter, so the wet front looks organic.
  for (let k = 0; k < 46; k++) {
    const fx = (Math.sin(k * 91.7) * 0.5 + 0.5) * 2 - 1;
    const fy = (Math.sin(k * 37.3 + 1.1) * 0.5 + 0.5);
    const y = soil.y0 + fy * (soil.y1 - soil.y0);
    const layer = Math.min(LAYERS - 1, Math.floor(fy * LAYERS));
    const w = S.layers[layer] ?? 0;
    const r = pot.w * (0.03 + 0.05 * ((k * 7) % 5) / 5);
    ctx.fillStyle = `rgba(52,30,18,${0.05 + 0.2 * w})`;
    ctx.beginPath();
    ctx.ellipse(pot.cx + fx * pot.w * 0.42, y, r * 1.6, r, Math.sin(k) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Grains and tiny stones.
  for (let k = 0; k < 90; k++) {
    const fx = (Math.sin(k * 12.9898) * 0.5 + 0.5) * 2 - 1;
    const fy = Math.sin(k * 78.233) * 0.5 + 0.5;
    const y = soil.y0 + fy * (soil.y1 - soil.y0);
    const x = pot.cx + fx * pot.w * 0.45;
    const stone = k % 9 === 0;
    ctx.fillStyle = stone ? 'rgba(235,225,205,0.7)' : k % 2 ? 'rgba(255,240,210,0.28)' : 'rgba(60,36,20,0.22)';
    ctx.beginPath();
    ctx.ellipse(x, y, stone ? pot.w * 0.012 : pot.w * 0.007, stone ? pot.w * 0.009 : pot.w * 0.005, k, 0, Math.PI * 2);
    ctx.fill();
  }
  // Dry cracks across the surface.
  const crack = clamp((DRY + 0.1 - S.m) / (DRY + 0.1));
  if (crack > 0.02) {
    ctx.strokeStyle = `rgba(110,72,40,${0.55 * crack})`;
    ctx.lineWidth = Math.max(1.5, pot.w * 0.008);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let k = 0; k < 5; k++) {
      let x = pot.cx + (k - 2) * pot.w * 0.17 + Math.sin(k * 3) * pot.w * 0.03;
      let y = soil.y0;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 4; s++) {
        x += Math.sin(k * 5 + s * 2) * pot.w * 0.035;
        y += (soil.band * (1.2 + 0.4 * ((k + s) % 3))) * crack;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // Roots.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const r of L.roots) {
    ctx.strokeStyle = 'rgba(150,115,70,0.9)';
    ctx.lineWidth = r.width + 1.6;
    ctx.beginPath();
    r.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }
  for (const r of L.roots) {
    ctx.strokeStyle = '#f8efd6';
    ctx.lineWidth = r.width;
    ctx.beginPath();
    r.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }

  // A little worm that wriggles when the soil is damp.
  const wy = soil.y1 - soil.band * 1.6;
  const wx = pot.cx + innerHalfWidth(L, wy) * 0.45;
  const damp = clamp(S.m * 1.6);
  ctx.strokeStyle = '#f0a09c';
  ctx.lineWidth = pot.w * 0.022;
  ctx.beginPath();
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const x = wx - t * pot.w * 0.17;
    const y = wy + Math.sin(t * 7 + time * (1 + damp * 4)) * pot.w * 0.016 * (0.4 + damp);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = '#7a3b3b';
  ctx.beginPath();
  ctx.arc(wx + pot.w * 0.004, wy - pot.w * 0.004, pot.w * 0.005, 0, Math.PI * 2);
  ctx.fill();

  // Water drawn up the roots as flowing dots.
  const rootLens = L.roots.map((r) => cumulative(r.pts));
  for (const d of S.dots) {
    if (d.kind !== 'root') continue;
    const r = L.roots[d.idx];
    if (!r) continue;
    const p = along(r.pts, d.s, rootLens[d.idx]);
    const a = Math.sin(clamp(d.s) * Math.PI) ** 0.5;
    ctx.fillStyle = `rgba(110,200,255,${0.35 * a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, pot.w * 0.016, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(30,140,240,${0.95 * a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, pot.w * 0.0085, 0, Math.PI * 2);
    ctx.fill();
  }

  // Droplets sinking through the soil.
  ctx.fillStyle = 'rgba(150,215,255,0.85)';
  for (const d of S.soilDrops) {
    ctx.globalAlpha = clamp(d.life * 2);
    ctx.beginPath();
    ctx.arc(d.x, d.y, pot.w * 0.0075, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Standing water on top when it is soggy.
  const soggy = clamp((S.m - (SOGGY - 0.03)) / 0.17);
  if (soggy > 0.01) {
    const ph = soil.band * (0.35 + 0.9 * soggy);
    const wg = ctx.createLinearGradient(0, soil.y0 - ph * 0.3, 0, soil.y0 + ph);
    wg.addColorStop(0, 'rgba(140,195,228,0.82)');
    wg.addColorStop(1, 'rgba(96,150,192,0.7)');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(pot.cx - pot.w, soil.y0 + ph);
    ctx.lineTo(pot.cx - pot.w, soil.y0 - ph * 0.2);
    for (let x = -pot.w; x <= pot.w; x += 8) ctx.lineTo(pot.cx + x, soil.y0 - ph * 0.2 + Math.sin(x * 0.07 + time * 2.4) * 1.6);
    ctx.lineTo(pot.cx + pot.w, soil.y0 + ph);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pot.cx - pot.w * 0.3, soil.y0 + ph * 0.1);
    ctx.lineTo(pot.cx - pot.w * 0.12, soil.y0 + ph * 0.1);
    ctx.stroke();
  }

  // Bubbles of air escaping the soggy soil.
  for (const b of S.bubbles) {
    if (b.pop >= 0) {
      const t = b.pop / 0.25;
      ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - t)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * (1 + t * 1.2), 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(b.x + Math.sin(b.ph) * b.r * 0.6, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(b.x + Math.sin(b.ph) * b.r * 0.6 - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Inner shading on the pot walls for depth.
  const sh = ctx.createLinearGradient(pot.cx - pot.w / 2, 0, pot.cx + pot.w / 2, 0);
  sh.addColorStop(0, 'rgba(40,20,10,0.34)');
  sh.addColorStop(0.12, 'rgba(40,20,10,0)');
  sh.addColorStop(0.88, 'rgba(40,20,10,0)');
  sh.addColorStop(1, 'rgba(40,20,10,0.3)');
  ctx.fillStyle = sh;
  ctx.fillRect(pot.cx - pot.w, soil.y0, pot.w * 2, soil.y1 - soil.y0);
  ctx.restore();

  // Rim.
  ctx.fillStyle = '#f0956a';
  roundRect(ctx, pot.cx - pot.w * 0.545, pot.top - pot.rimH * 0.1, pot.w * 1.09, pot.rimH * 0.95, pot.rimH * 0.35);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  roundRect(ctx, pot.cx - pot.w * 0.5, pot.top + pot.rimH * 0.02, pot.w * 0.5, pot.rimH * 0.16, pot.rimH * 0.08);
  ctx.fill();
  // Shine on the pot body.
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  roundRect(ctx, pot.cx - pot.w * 0.45, pot.top + pot.rimH * 1.2, pot.w * 0.05, (pot.bottom - pot.top) * 0.5, pot.w * 0.025);
  ctx.fill();
}

function leafColor(S: PlantScene, slot: number, lift = 0): string {
  const healthy: [number, number, number] = [84 + slot * 3, 178 - slot * 2, 94];
  const yellow: [number, number, number] = [228, 198, 70];
  const soggy: [number, number, number] = [110, 156, 128];
  const a = mixColor(healthy, yellow, S.yellow);
  // Mix in the soggy tone manually on top of the rgb string.
  const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(a);
  const base: [number, number, number] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : healthy;
  const c = mixColor(base, soggy, S.soggy * 0.7);
  if (lift === 0) return c;
  const mm = /rgb\((\d+),(\d+),(\d+)\)/.exec(c)!;
  return mixColor([Number(mm[1]), Number(mm[2]), Number(mm[3])], lift > 0 ? [255, 255, 255] : [20, 60, 30], Math.abs(lift));
}

function drawFlower(ctx: Ctx, L: PlantLayout, S: PlantScene, pose: PlantPose, time: number) {
  const { stage } = S;
  if (stage.bud <= 0) return;
  const R = L.u * 1.55;
  ctx.save();
  ctx.translate(pose.head.x, pose.head.y);
  ctx.rotate(pose.headAngle + Math.PI / 2);
  const bounce = S.bloomT >= 0 && S.bloomT < 0.8 ? 1 + Math.sin(S.bloomT * Math.PI * 2.5) * 0.12 * (1 - S.bloomT / 0.8) : 1;
  ctx.scale(bounce, bounce);
  if (stage.bloom <= 0.02) {
    // Bud.
    const b = R * 0.55 * smooth(stage.bud);
    ctx.fillStyle = leafColor(S, 1, -0.05);
    ctx.beginPath();
    ctx.ellipse(0, -b * 0.8, b * 0.65, b * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff9bbb';
    ctx.beginPath();
    ctx.ellipse(0, -b * 1.35, b * 0.38, b * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const k = stage.bloom;
    const open = smooth(k);
    const pr = R * (0.55 + 0.45 * open);
    ctx.translate(0, -R * 0.9);
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + time * 0.05;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = i % 2 ? '#ff86ad' : '#ff9fc0';
      ctx.beginPath();
      ctx.ellipse(0, -pr * 0.62, pr * 0.3, pr * 0.52 * (0.35 + 0.65 * open), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.ellipse(-pr * 0.07, -pr * 0.72, pr * 0.08, pr * 0.28 * open, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#ffd14d';
    ctx.beginPath();
    ctx.arc(0, 0, pr * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2a81d';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * pr * 0.15, Math.sin(a) * pr * 0.15, pr * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  // Sparkles on the day it blooms.
  if (S.bloomT >= 0 && S.bloomT < 2.2) {
    const a = 1 - S.bloomT / 2.2;
    ctx.strokeStyle = `rgba(255,214,90,${a})`;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const cx = pose.head.x;
    const cy = pose.head.y - R * 0.9;
    for (let i = 0; i < 10; i++) {
      const an = (i / 10) * Math.PI * 2 + 0.3;
      const r0 = R * (1 + S.bloomT * 0.9);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(an) * r0, cy + Math.sin(an) * r0);
      ctx.lineTo(cx + Math.cos(an) * (r0 + R * 0.35), cy + Math.sin(an) * (r0 + R * 0.35));
      ctx.stroke();
    }
  }
}

function drawGauge(ctx: Ctx, L: PlantLayout, S: PlantScene, time: number) {
  const { gauge } = L;
  const x = gauge.x - gauge.w / 2;
  const h = gauge.y1 - gauge.y0;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.shadowColor = 'rgba(60,70,40,0.18)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  roundRect(ctx, x, gauge.y0, gauge.w, h, gauge.w / 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const pad = 3;
  ctx.save();
  roundRect(ctx, x + pad, gauge.y0 + pad, gauge.w - pad * 2, h - pad * 2, (gauge.w - pad * 2) / 2);
  ctx.clip();
  const inner0 = gauge.y0 + pad;
  const innerH = h - pad * 2;
  const yAt = (v: number) => inner0 + innerH * (1 - clamp(v));
  // Happy zone.
  ctx.fillStyle = 'rgba(96,200,130,0.4)';
  ctx.fillRect(x, yAt(HAPPY_HI), gauge.w, yAt(HAPPY_LO) - yAt(HAPPY_HI));
  // Water level.
  const wg = ctx.createLinearGradient(0, inner0, 0, inner0 + innerH);
  wg.addColorStop(0, '#7cc8ff');
  wg.addColorStop(1, '#3d9be9');
  ctx.fillStyle = wg;
  ctx.fillRect(x, yAt(S.m), gauge.w, inner0 + innerH - yAt(S.m));
  ctx.restore();
  // Happy-zone edges and a smile.
  ctx.strokeStyle = '#2f9e5b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - 3, yAt(HAPPY_HI));
  ctx.lineTo(x + gauge.w + 3, yAt(HAPPY_HI));
  ctx.moveTo(x - 3, yAt(HAPPY_LO));
  ctx.lineTo(x + gauge.w + 3, yAt(HAPPY_LO));
  ctx.stroke();
  const mid = (yAt(HAPPY_HI) + yAt(HAPPY_LO)) / 2;
  ctx.strokeStyle = '#1f7a45';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(gauge.x, mid - 1, gauge.w * 0.24, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = '#1f7a45';
  ctx.beginPath();
  ctx.arc(gauge.x - gauge.w * 0.17, mid - gauge.w * 0.17, 1.6, 0, Math.PI * 2);
  ctx.arc(gauge.x + gauge.w * 0.17, mid - gauge.w * 0.17, 1.6, 0, Math.PI * 2);
  ctx.fill();
  // Pointer: a drop on the right edge at the current level.
  const py = yAt(S.m);
  const good = S.m >= HAPPY_LO && S.m <= HAPPY_HI;
  ctx.fillStyle = good ? '#2f9e5b' : S.m > HAPPY_HI ? '#e0643c' : '#3d8fe0';
  ctx.beginPath();
  ctx.moveTo(x + gauge.w + 3, py);
  ctx.lineTo(x + gauge.w + 13, py - 6);
  ctx.lineTo(x + gauge.w + 13, py + 6);
  ctx.closePath();
  ctx.fill();

  // Progress ring toward the flower.
  const rr = Math.max(15, gauge.w * 0.95);
  const cy = gauge.y0 - rr - 12;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(gauge.x, cy, rr + 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#dcebe0';
  ctx.beginPath();
  ctx.arc(gauge.x, cy, rr - 1, 0, Math.PI * 2);
  ctx.stroke();
  if (S.progress > 0.005) {
    ctx.strokeStyle = '#ff7fa8';
    ctx.beginPath();
    ctx.arc(gauge.x, cy, rr - 1, -Math.PI / 2, -Math.PI / 2 + S.progress * Math.PI * 2);
    ctx.stroke();
  }
  // Tiny flower in the ring.
  const fr = rr * 0.5 * (0.55 + 0.45 * S.progress);
  ctx.fillStyle = S.progress > 0.02 ? '#ff9bbb' : '#cfdcd2';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2 + time * 0.0;
    ctx.beginPath();
    ctx.arc(gauge.x + Math.cos(a) * fr * 0.7, cy + Math.sin(a) * fr * 0.7, fr * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = S.progress > 0.02 ? '#ffd14d' : '#b7c7bb';
  ctx.beginPath();
  ctx.arc(gauge.x, cy, fr * 0.32, 0, Math.PI * 2);
  ctx.fill();
}

function bubbleOf(ctx: Ctx, x: number, y: number, r: number, drop: boolean, time: number) {
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.shadowColor = 'rgba(60,60,40,0.2)';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - r * 1.2, y + r * 1.15, r * 0.2, 0, Math.PI * 2);
  ctx.arc(x - r * 0.85, y + r * 0.82, r * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  if (drop) {
    const s = r * (0.55 + 0.06 * Math.sin(time * 5));
    ctx.fillStyle = '#3d9be9';
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.bezierCurveTo(x + s * 0.9, y - s * 0.1, x + s * 0.8, y + s * 0.8, x, y + s * 0.8);
    ctx.bezierCurveTo(x - s * 0.8, y + s * 0.8, x - s * 0.9, y - s * 0.1, x, y - s);
    ctx.fill();
  }
}

export function drawPlantScene(ctx: Ctx, L: PlantLayout, S: PlantScene, time: number): PlantPose {
  drawBackdrop(ctx, L, time);
  drawSoil(ctx, L, S, time);

  const dir = 1;
  const pose = plantPose(L, S.droop, S.stage, time, dir);

  // Stem.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stemCol = leafColor(S, 0, -0.1);
  ctx.strokeStyle = stemCol;
  ctx.lineWidth = pose.stemW;
  ctx.beginPath();
  pose.stem.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();

  // Leaves, back to front.
  for (const lf of pose.leaves) {
    ctx.fillStyle = leafColor(S, lf.slot);
    ctx.beginPath();
    lf.outline.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
    // Lighter half for a flat-illustration fold.
    const half = lf.outline.length / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    for (let i = 0; i < half; i++) {
      const p = lf.outline[i]!;
      if (i) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
    }
    for (let i = half - 1; i >= 0; i--) {
      const q = lf.outline[lf.outline.length - 1 - i]!;
      const p = lf.outline[i]!;
      ctx.lineTo((p.x + q.x) / 2, (p.y + q.y) / 2);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = leafColor(S, lf.slot, 0.28);
    ctx.lineWidth = Math.max(1, L.u * 0.1);
    ctx.beginPath();
    const mid = lf.path.slice(lf.path.length - 10);
    mid.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }

  // Water travelling up the stem and into the leaves.
  const lens = pose.leaves.map((l) => cumulative(l.path));
  for (const d of S.dots) {
    if (d.kind !== 'leaf') continue;
    const lf = pose.leaves[d.idx];
    if (!lf) continue;
    const p = along(lf.path, d.s, lens[d.idx]);
    const a = Math.sin(clamp(d.s) * Math.PI) ** 0.5;
    ctx.fillStyle = `rgba(190,235,255,${0.5 * a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, L.u * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(40,150,245,${0.95 * a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, L.u * 0.21, 0, Math.PI * 2);
    ctx.fill();
  }

  drawFlower(ctx, L, S, pose, time);

  // A thirsty plant dreams of a drop; a drowning one sweats.
  const thirst = clamp(S.yellow * 1.5) * (S.bloomed ? 0 : 1);
  if (thirst > 0.05) {
    const r = L.u * 1.55;
    const bx = Math.min(L.w - r - 8, pose.head.x + L.u * 4);
    const by = Math.max(r + 8, pose.head.y - L.u * 1.2) + Math.sin(time * 2) * 3;
    ctx.globalAlpha = thirst;
    bubbleOf(ctx, bx, by, r, true, time);
    ctx.globalAlpha = 1;
  }
  if (S.soggy > 0.15) {
    ctx.fillStyle = `rgba(110,190,250,${clamp(S.soggy * 1.5)})`;
    for (let i = 0; i < 2; i++) {
      const t = (time * 0.9 + i * 0.5) % 1;
      const x = pose.head.x - L.u * (1.6 + i * 0.9);
      const y = pose.head.y - L.u * 0.4 + t * L.u * 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y - L.u * 0.5);
      ctx.bezierCurveTo(x + L.u * 0.38, y - L.u * 0.05, x + L.u * 0.32, y + L.u * 0.32, x, y + L.u * 0.32);
      ctx.bezierCurveTo(x - L.u * 0.32, y + L.u * 0.32, x - L.u * 0.38, y - L.u * 0.05, x, y - L.u * 0.5);
      ctx.fill();
    }
  }

  // Falling drops and splashes.
  for (const d of S.drops) {
    const a = clamp(d.life * 3);
    ctx.fillStyle = `rgba(70,170,250,${0.9 * a})`;
    ctx.beginPath();
    if (d.kind === 0) ctx.ellipse(d.x, d.y, L.u * 0.17, L.u * 0.3, 0, 0, Math.PI * 2);
    else ctx.arc(d.x, d.y, L.u * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }

  drawGauge(ctx, L, S, time);
  if (S.can) drawCan(ctx, S.can, L.can.size, time);
  return pose;
}
