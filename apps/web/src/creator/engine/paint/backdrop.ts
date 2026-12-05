// The stage behind a lab: a background (wall, sky, water, space, paper) and a backdrop surface (a lab bench,
// a floor, a measuring grid). Painted once per size and theme into an offscreen canvas, never per frame.
import { SCENE_H, SCENE_W, type Backdrop, type LabBackground } from '@together/labspec';
import { seeded } from './color';

type Ctx = CanvasRenderingContext2D;

export interface Stage {
  w: number;
  h: number;
  /** CSS pixels per scene unit. */
  u: number;
  ox: number;
  oy: number;
}

/** Scene y where a floor or bench top meets the wall; its front edge is the stage floor (SCENE_H). */
export const FLOOR_BACK = SCENE_H * 0.86;

/** Backgrounds that are dark whatever the app theme. */
/**
 * Every lab is shown on the blueprint stage (navy wall, blue measuring grid) so 2D previews match the 3D studio.
 * Water and space keep their own scenery, which is already dark.
 */
export function blueprintBackground(bg: LabBackground): LabBackground {
  return bg === 'water' || bg === 'space' ? bg : 'dark';
}
export function blueprintBackdrop(bg: LabBackground, backdrop: Backdrop | undefined): Backdrop {
  if (bg !== 'dark') return resolveBackdrop(bg, backdrop);
  return backdrop === 'none' ? 'none' : 'grid';
}

export function isDarkStage(bg: LabBackground, appDark: boolean) {
  return bg === 'dark' || bg === 'space' || bg === 'water' || (bg === 'lab' && appDark);
}

/** The backdrop a scene gets when it does not name one. */
export function resolveBackdrop(bg: LabBackground, backdrop: Backdrop | undefined): Backdrop {
  if (backdrop) return backdrop;
  switch (bg) {
    case 'lab':
    case 'dark':
      return 'bench';
    case 'paper':
      return 'grid';
    case 'sky':
    case 'water':
      return 'floor';
    default:
      return 'none';
  }
}

/** True when the backdrop gives objects a surface to stand on and cast shadows onto. */
export const hasFloor = (b: Backdrop) => b === 'bench' || b === 'floor';

// ---------- film grain (breaks up gradient banding, reads as a real surface) ----------
let grain: HTMLCanvasElement | null = null;
function grainTile(): HTMLCanvasElement | null {
  if (grain || typeof document === 'undefined') return grain;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  if (!x) return null;
  const img = x.createImageData(128, 128);
  const rnd = seeded(91);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = rnd() < 0.5 ? 0 : 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = Math.round(rnd() * 255);
  }
  x.putImageData(img, 0, 0);
  grain = c;
  return c;
}
function paintGrain(ctx: Ctx, w: number, h: number, alpha: number) {
  const t = grainTile();
  if (!t) return;
  const p = ctx.createPattern(t, 'repeat');
  if (!p) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = p;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function vignette(ctx: Ctx, w: number, h: number, strength: number, cy = 0.42) {
  const g = ctx.createRadialGradient(w / 2, h * cy, Math.min(w, h) * 0.3, w / 2, h * 0.5, Math.hypot(w, h) * 0.66);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function keyLight(ctx: Ctx, w: number, h: number, alpha: number, color = '255,255,255') {
  const x = w * 0.3;
  const y = -h * 0.25;
  const g = ctx.createRadialGradient(x, y, 0, x, y, Math.hypot(w, h) * 0.85);
  g.addColorStop(0, `rgba(${color},${alpha})`);
  g.addColorStop(0.5, `rgba(${color},${alpha * 0.35})`);
  g.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Lines every `step` scene units, aligned to the stage, across the whole canvas. */
function gridLines(ctx: Ctx, s: Stage, step: number, color: string, yMax = s.h) {
  const px = step * s.u;
  if (px < 5) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const x0 = s.ox - Math.ceil(s.ox / px) * px;
  for (let x = x0; x <= s.w; x += px) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, yMax);
  }
  const y0 = s.oy - Math.ceil(s.oy / px) * px;
  for (let y = y0; y <= yMax; y += px) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(s.w, Math.round(y) + 0.5);
  }
  ctx.stroke();
}

// ---------- walls ----------
function paintWall(ctx: Ctx, s: Stage, bg: LabBackground, dark: boolean, backdrop: Backdrop) {
  const { w, h } = s;
  if (bg === 'lab' || bg === 'dark') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    if (dark) {
      g.addColorStop(0, '#0a1630');
      g.addColorStop(0.7, '#060d20');
      g.addColorStop(1, '#03050d');
    } else {
      g.addColorStop(0, '#f7f8fa');
      g.addColorStop(0.7, '#eceef2');
      g.addColorStop(1, '#e3e6eb');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    keyLight(ctx, w, h, dark ? 0.07 : 0.85);
    // Wall tiles: a quiet 10-unit grid with a finer 2.5-unit one, like a lab's measuring board.
    if (backdrop !== 'grid' && backdrop !== 'none') {
      if (s.u >= 6) gridLines(ctx, s, 2.5, dark ? 'rgba(255,255,255,0.014)' : 'rgba(30,45,70,0.018)');
      gridLines(ctx, s, 10, dark ? 'rgba(255,255,255,0.028)' : 'rgba(30,45,70,0.04)');
    }
    return;
  }
  if (bg === 'sky') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2c6bb3');
    g.addColorStop(0.55, '#79b4e6');
    g.addColorStop(1, '#d8ecfb');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const sx = w * 0.82;
    const sy = h * 0.14;
    const sun = ctx.createRadialGradient(sx, sy, 0, sx, sy, h * 0.65);
    sun.addColorStop(0, 'rgba(255,251,230,1)');
    sun.addColorStop(0.05, 'rgba(255,246,210,0.75)');
    sun.addColorStop(0.2, 'rgba(255,240,200,0.18)');
    sun.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(7);
    for (let i = 0; i < 7; i++) {
      const cx = rnd() * w;
      const cy = h * (0.12 + rnd() * 0.4);
      const r = h * (0.05 + rnd() * 0.07);
      for (let j = 0; j < 7; j++) {
        const px = cx + (j - 3) * r * 0.55;
        const py = cy + Math.sin(j * 1.7 + i) * r * 0.22;
        const rr = r * (0.7 + 0.5 * Math.sin(j * 2.3 + i * 1.1) ** 2);
        const c = ctx.createRadialGradient(px, py - rr * 0.2, 0, px, py, rr);
        c.addColorStop(0, 'rgba(255,255,255,0.42)');
        c.addColorStop(0.6, 'rgba(250,252,255,0.18)');
        c.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = c;
        ctx.fillRect(px - rr, py - rr, rr * 2, rr * 2);
      }
    }
    return;
  }
  if (bg === 'water') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#13708f');
    g.addColorStop(0.45, '#0a4560');
    g.addColorStop(1, '#03192a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Sun shafts from the surface.
    const rnd = seeded(11);
    for (let i = 0; i < 8; i++) {
      const x = rnd() * w;
      const spread = w * (0.03 + rnd() * 0.05);
      const ray = ctx.createLinearGradient(0, 0, 0, h * 0.85);
      ray.addColorStop(0, `rgba(170,230,255,${0.07 + rnd() * 0.05})`);
      ray.addColorStop(1, 'rgba(170,230,255,0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(x - spread * 0.3, 0);
      ctx.lineTo(x + spread * 0.3, 0);
      ctx.lineTo(x + spread * 1.5 + w * 0.07, h * 0.85);
      ctx.lineTo(x - spread * 0.5 + w * 0.07, h * 0.85);
      ctx.closePath();
      ctx.fill();
    }
    // Light rippling under the surface.
    const sl = ctx.createLinearGradient(0, 0, 0, h * 0.18);
    sl.addColorStop(0, 'rgba(190,240,255,0.12)');
    sl.addColorStop(1, 'rgba(190,240,255,0)');
    ctx.fillStyle = sl;
    ctx.fillRect(0, 0, w, h * 0.18);
    ctx.restore();
    return;
  }
  if (bg === 'space') {
    ctx.fillStyle = '#03040a';
    ctx.fillRect(0, 0, w, h);
    const neb = (x: number, y: number, r: number, c: string) => {
      const n = ctx.createRadialGradient(x, y, 0, x, y, r);
      n.addColorStop(0, c);
      n.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = n;
      ctx.fillRect(0, 0, w, h);
    };
    neb(w * 0.2, h * 0.28, h * 0.75, 'rgba(96,64,176,0.18)');
    neb(w * 0.82, h * 0.78, h * 0.65, 'rgba(32,112,176,0.15)');
    neb(w * 0.55, h * 0.45, h * 0.4, 'rgba(176,80,120,0.06)');
    const rnd = seeded(3);
    const n = Math.round((w * h) / 2200);
    for (let i = 0; i < n; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const big = rnd();
      const r = big > 0.99 ? 1.5 : big > 0.92 ? 0.9 : 0.5;
      const warm = rnd();
      ctx.fillStyle = warm > 0.85 ? `rgba(255,220,190,${0.35 + rnd() * 0.5})` : `rgba(220,232,255,${0.25 + rnd() * 0.6})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (r > 1.2) {
        const gl = ctx.createRadialGradient(x, y, 0, x, y, 6);
        gl.addColorStop(0, 'rgba(220,232,255,0.35)');
        gl.addColorStop(1, 'rgba(220,232,255,0)');
        ctx.fillStyle = gl;
        ctx.fillRect(x - 6, y - 6, 12, 12);
      }
    }
    return;
  }
  // paper
  ctx.fillStyle = dark ? '#1d1c19' : '#fbf9f4';
  ctx.fillRect(0, 0, w, h);
  keyLight(ctx, w, h, dark ? 0.04 : 0.5);
}

// ---------- backdrops ----------
function paintBench(ctx: Ctx, s: Stage, dark: boolean) {
  const { w, h, u } = s;
  const back = s.oy + FLOOR_BACK * u;
  const front = s.oy + SCENE_H * u;
  const lip = Math.max(3, u * 1.3);
  // Worktop: grey phenolic in light, black epoxy resin in dark.
  const top = ctx.createLinearGradient(0, back, 0, front);
  if (dark) {
    top.addColorStop(0, '#0e0f11');
    top.addColorStop(0.35, '#17181b');
    top.addColorStop(1, '#202125');
  } else {
    top.addColorStop(0, '#c9ced6');
    top.addColorStop(0.25, '#d8dce2');
    top.addColorStop(1, '#e6e9ed');
  }
  ctx.fillStyle = top;
  ctx.fillRect(0, back, w, front - back);
  // Soft reflection of the room light across the worktop.
  const ref = ctx.createRadialGradient(w * 0.4, front, 0, w * 0.4, front, w * 0.6);
  ref.addColorStop(0, dark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.55)');
  ref.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, back, w, front - back);
  ctx.clip();
  ctx.fillStyle = ref;
  ctx.fillRect(0, back, w, front - back);
  ctx.restore();
  // Contact shadow where the worktop meets the wall.
  const ao = ctx.createLinearGradient(0, back - u * 2.2, 0, back + u * 1.4);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(0.6, dark ? 'rgba(0,0,0,0.35)' : 'rgba(20,32,50,0.12)');
  ao.addColorStop(0.62, dark ? 'rgba(0,0,0,0.5)' : 'rgba(20,32,50,0.22)');
  ao.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ao;
  ctx.fillRect(0, back - u * 2.2, w, u * 3.6);
  // Front edge: highlight on the arris, then the lip face.
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.95)';
  ctx.fillRect(0, front, w, 1);
  const lf = ctx.createLinearGradient(0, front + 1, 0, front + lip);
  lf.addColorStop(0, dark ? '#2a2b2f' : '#c9ced5');
  lf.addColorStop(1, dark ? '#111214' : '#b3b9c2');
  ctx.fillStyle = lf;
  ctx.fillRect(0, front + 1, w, lip);
  // Cabinet face below the worktop, in the worktop's own shadow.
  if (front + lip < h) {
    const cab = ctx.createLinearGradient(0, front + lip, 0, h);
    cab.addColorStop(0, dark ? '#0d0e10' : '#c0c5cc');
    cab.addColorStop(Math.min(1, (u * 5) / Math.max(1, h - front - lip)), dark ? '#1b1c1f' : '#dcdfe4');
    cab.addColorStop(1, dark ? '#1f2023' : '#e4e7eb');
    ctx.fillStyle = cab;
    ctx.fillRect(0, front + lip, w, h - front - lip);
    // Cabinet doors: faint seams every quarter of the stage, each with a lit edge.
    if (h - front - lip > u * 4) {
      const step = 25 * u;
      for (let x = s.ox - Math.ceil(s.ox / step) * step; x <= w; x += step) {
        const px = Math.round(x) + 0.5;
        ctx.fillStyle = dark ? 'rgba(0,0,0,0.45)' : 'rgba(40,52,70,0.12)';
        ctx.fillRect(px - 0.5, front + lip + u * 0.8, 1, h - front - lip);
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.6)';
        ctx.fillRect(px + 0.5, front + lip + u * 0.8, 1, h - front - lip);
      }
    }
  }
}

function paintFloor(ctx: Ctx, s: Stage, bg: LabBackground, dark: boolean) {
  const { w, h, u } = s;
  const back = s.oy + FLOOR_BACK * u;
  let c0: string, c1: string, line: string, haze: string;
  switch (bg) {
    case 'sky':
      c0 = '#86a95a';
      c1 = '#4f7a35';
      line = 'rgba(40,70,20,0.10)';
      haze = 'rgba(220,236,250,0.55)';
      break;
    case 'water':
      c0 = '#5d6a5f';
      c1 = '#2c3530';
      line = 'rgba(210,230,220,0.05)';
      haze = 'rgba(16,92,120,0.55)';
      break;
    case 'space':
      c0 = '#3a3b40';
      c1 = '#16171a';
      line = 'rgba(255,255,255,0.04)';
      haze = 'rgba(0,0,0,0)';
      break;
    case 'paper':
      c0 = dark ? '#26241f' : '#f1ece0';
      c1 = dark ? '#1b1a17' : '#e6dfcf';
      line = dark ? 'rgba(255,240,210,0.07)' : 'rgba(120,96,60,0.12)';
      haze = 'rgba(0,0,0,0)';
      break;
    default:
      c0 = dark ? '#1a1b1e' : '#dfe2e7';
      c1 = dark ? '#111214' : '#edf0f3';
      line = dark ? 'rgba(255,255,255,0.05)' : 'rgba(30,45,70,0.07)';
      haze = dark ? 'rgba(38,39,43,0.8)' : 'rgba(240,242,245,0.9)';
  }
  const g = ctx.createLinearGradient(0, back, 0, h);
  g.addColorStop(0, c0);
  g.addColorStop(1, c1);
  ctx.fillStyle = g;
  ctx.fillRect(0, back, w, h - back);
  // Receding floor lines toward a vanishing point above the stage centre (built floors only).
  const vx = w / 2;
  const depth = h - back;
  const natural = bg === 'sky' || bg === 'water';
  ctx.strokeStyle = natural ? 'rgba(0,0,0,0)' : line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 9; i++) {
    const y = back + depth * Math.pow(i / 9, 1.8);
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
  }
  const spread = 10 * u;
  for (let k = -16; k <= 16; k++) {
    const xb = vx + k * spread * 0.45;
    const xf = vx + k * spread * 1.35;
    ctx.moveTo(xb, back);
    ctx.lineTo(xf, h);
  }
  ctx.stroke();
  if (bg === 'sky') {
    // Grass: fine blades of light and shade.
    const rnd = seeded(23);
    for (let i = 0; i < Math.round(w / 3); i++) {
      const x = rnd() * w;
      const y = back + Math.pow(rnd(), 0.8) * depth;
      const L = u * (0.3 + rnd() * 0.6) * (0.5 + (y - back) / depth);
      ctx.strokeStyle = rnd() < 0.5 ? 'rgba(30,60,15,0.18)' : 'rgba(190,220,120,0.16)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * L * 0.6, y - L);
      ctx.stroke();
    }
  }
  if (bg === 'water') {
    // Sand ripples.
    const rnd = seeded(17);
    ctx.strokeStyle = 'rgba(230,240,225,0.07)';
    for (let i = 0; i < 70; i++) {
      const y = back + rnd() * depth;
      const x = rnd() * w;
      const L = u * (3 + rnd() * 6);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + L / 2, y - u * 0.4, x + L, y);
      ctx.stroke();
    }
  }
  const hz = ctx.createLinearGradient(0, back - u * 3, 0, back + u * 3);
  hz.addColorStop(0, 'rgba(0,0,0,0)');
  hz.addColorStop(0.5, haze);
  hz.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hz;
  ctx.fillRect(0, back - u * 3, w, u * 6);
}

function paintGrid(ctx: Ctx, s: Stage, bg: LabBackground, dark: boolean) {
  const onDark = isDarkStage(bg, dark);
  const warm = bg === 'paper';
  const minor = warm ? (dark ? 'rgba(255,240,210,0.05)' : 'rgba(120,96,60,0.09)') : onDark ? 'rgba(76,141,255,0.09)' : 'rgba(30,60,110,0.05)';
  const major = warm ? (dark ? 'rgba(255,240,210,0.11)' : 'rgba(120,96,60,0.2)') : onDark ? 'rgba(76,141,255,0.22)' : 'rgba(30,60,110,0.11)';
  gridLines(ctx, s, onDark && !warm ? 5 : s.u >= 6 ? 1 : 2.5, minor);
  gridLines(ctx, s, 10, major);
  // Scale ticks along the stage's left and bottom edges.
  const { u, ox, oy } = s;
  ctx.strokeStyle = major;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= SCENE_W; x += 2.5) {
    const L = x % 10 === 0 ? u * 1.4 : u * 0.7;
    const px = Math.round(ox + x * u) + 0.5;
    ctx.moveTo(px, oy + SCENE_H * u);
    ctx.lineTo(px, oy + SCENE_H * u - L);
  }
  for (let y = 0; y <= SCENE_H; y += 2.5) {
    const L = y % 10 === 0 ? u * 1.4 : u * 0.7;
    const py = Math.round(oy + y * u) + 0.5;
    ctx.moveTo(ox, py);
    ctx.lineTo(ox + L, py);
  }
  ctx.stroke();
}

/** Paint the whole static stage. `appDark` is the app theme. */
export function paintStage(ctx: Ctx, s: Stage, bg: LabBackground, backdrop: Backdrop, appDark: boolean, lite: boolean) {
  const dark = isDarkStage(bg, appDark);
  const themed = bg === 'paper' ? appDark : dark;
  paintWall(ctx, s, bg, themed, backdrop);
  if (backdrop === 'bench') paintBench(ctx, s, dark);
  else if (backdrop === 'floor') paintFloor(ctx, s, bg, themed);
  else if (backdrop === 'grid') paintGrid(ctx, s, bg, appDark);
  if (bg === 'lab' || bg === 'dark') vignette(ctx, s.w, s.h, dark ? 0.38 : 0.07);
  else if (bg === 'water' || bg === 'space') vignette(ctx, s.w, s.h, 0.35);
  else if (bg === 'paper') vignette(ctx, s.w, s.h, appDark ? 0.3 : 0.05);
  if (!lite) paintGrain(ctx, s.w, s.h, dark ? 0.018 : 0.02);
}
