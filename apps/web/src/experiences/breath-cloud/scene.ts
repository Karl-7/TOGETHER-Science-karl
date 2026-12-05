// Drawing for Breath cloud: a cosy flat-illustration classroom cutaway. All geometry comes from RoomLayout.
import { roundRect } from '../../sims/kit/draw';
import { clamp, lerp, mixColor, smooth } from '../_air/util';
import { FILL_LINE, FRESH_LINE, type Phase } from './model';
import type { Particle } from './particles';
import type { RoomLayout, StudentSpot } from './room';

type Ctx = CanvasRenderingContext2D;

export interface SceneState {
  level: number;
  /** 0 closed .. 1 open, animated. */
  windowOpen: number;
  phase: Phase;
  plantGlow: number;
  /** Seconds since the room turned fresh, or -1. */
  celebrate: number;
  /** Smoothed yawn strengths, one per student. */
  yawn: number[];
  /** 0..1 how hard the child is breathing out. */
  blow: number;
  /** True when the window should invite a tap. */
  invite: boolean;
  font: string;
}

const COL = {
  page1: '#e7f5f1',
  page2: '#fdf3e2',
  frame: '#efc796',
  frameDark: '#e2b27c',
  wall: '#fff3de',
  wallLow: '#fbe3bd',
  floor: '#eebf8f',
  floor2: '#e2aa76',
  trim: '#ffffff',
  board: '#3d7a68',
  boardFrame: '#cf9560',
  desk: '#ffc857',
  deskDark: '#e9a935',
  ink: '#4a3b36',
  curtain: '#7cc6b6',
  curtain2: '#5fb2a1',
  leaf: '#4caf6a',
  leafDark: '#2f8f55',
  pot: '#e2784b',
  potDark: '#c85e36',
};

const SKIN = ['#f6c9a3', '#d99a6c', '#fbd9bd', '#a86f4a'];
const HAIR = ['#4a3226', '#1f1b24', '#c0762b', '#2c2330'];
const SHIRT = ['#ff8a7a', '#6c9bf0', '#9b7be0', '#46b8a0'];

export function makeSprite(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(142,124,214,0.95)');
  gr.addColorStop(0.45, 'rgba(150,134,218,0.45)');
  gr.addColorStop(1, 'rgba(160,146,224,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** Plant leaves (fan of 9) in room coordinates, used for drawing and as absorb targets. */
export interface PlantLeaf {
  bx: number;
  by: number;
  ang: number;
  len: number;
  wid: number;
  tint: number;
}
export function plantLeaves(L: RoomLayout): PlantLeaf[] {
  const { x, baseY, r } = L.plant;
  const out: PlantLeaf[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const ang = -Math.PI / 2 + (f - 0.5) * 2.5;
    const len = r * (0.95 + 0.35 * Math.sin(f * Math.PI)) * (i % 2 ? 0.85 : 1);
    out.push({ bx: x + (f - 0.5) * r * 0.25, by: baseY - r * 0.75, ang, len, wid: r * 0.3, tint: (i % 3) / 3 });
  }
  return out;
}
export function leafMid(l: PlantLeaf, sway = 0) {
  const a = l.ang + sway;
  return { x: l.bx + Math.cos(a) * l.len * 0.62, y: l.by + Math.sin(a) * l.len * 0.62 };
}

function blob(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.arc(x + r * 1.1, y + r * 0.2, r * 0.82, 0, Math.PI * 2);
  ctx.arc(x - r * 1.0, y + r * 0.28, r * 0.7, 0, Math.PI * 2);
  ctx.fill();
}

export function drawPage(ctx: Ctx, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, COL.page1);
  g.addColorStop(1, COL.page2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawWindow(ctx: Ctx, L: RoomLayout, S: SceneState, time: number) {
  const { win } = L;
  const f = Math.max(5, win.w * 0.035);
  const open = smooth(S.windowOpen);
  // Frame and sill.
  ctx.fillStyle = 'rgba(120,80,40,0.10)';
  roundRect(ctx, win.x - f + 2, win.y - f + 5, win.w + 2 * f, win.h + 2 * f + f * 0.6, f * 1.2);
  ctx.fill();
  ctx.fillStyle = COL.trim;
  roundRect(ctx, win.x - f, win.y - f, win.w + 2 * f, win.h + 2 * f, f * 1.1);
  ctx.fill();
  ctx.fillStyle = '#f3e9da';
  roundRect(ctx, win.x - f * 1.5, win.y + win.h + f * 0.4, win.w + 3 * f, f * 1.1, f * 0.5);
  ctx.fill();

  // The view outside.
  ctx.save();
  roundRect(ctx, win.x, win.y, win.w, win.h, f * 0.5);
  ctx.clip();
  const sky = ctx.createLinearGradient(0, win.y, 0, win.y + win.h);
  sky.addColorStop(0, '#8fd0f5');
  sky.addColorStop(1, '#e3f5ff');
  ctx.fillStyle = sky;
  ctx.fillRect(win.x, win.y, win.w, win.h);
  ctx.fillStyle = '#ffe9a6';
  ctx.beginPath();
  ctx.arc(win.x + win.w * 0.8, win.y + win.h * 0.24, win.h * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  const drift = (time * 6) % (win.w * 1.4);
  blob(ctx, win.x - win.w * 0.2 + drift, win.y + win.h * 0.3, win.h * 0.08);
  blob(ctx, win.x - win.w * 0.7 + ((time * 4 + win.w * 0.5) % (win.w * 1.4)), win.y + win.h * 0.5, win.h * 0.06);
  ctx.fillStyle = '#9fd49a';
  ctx.beginPath();
  ctx.moveTo(win.x, win.y + win.h);
  ctx.quadraticCurveTo(win.x + win.w * 0.25, win.y + win.h * 0.58, win.x + win.w * 0.55, win.y + win.h * 0.78);
  ctx.quadraticCurveTo(win.x + win.w * 0.8, win.y + win.h * 0.62, win.x + win.w, win.y + win.h * 0.74);
  ctx.lineTo(win.x + win.w, win.y + win.h);
  ctx.fill();
  ctx.fillStyle = '#6fbf73';
  ctx.beginPath();
  ctx.moveTo(win.x, win.y + win.h);
  ctx.quadraticCurveTo(win.x + win.w * 0.4, win.y + win.h * 0.82, win.x + win.w, win.y + win.h * 0.92);
  ctx.lineTo(win.x + win.w, win.y + win.h);
  ctx.fill();
  // Tree.
  ctx.fillStyle = '#8a6a4a';
  ctx.fillRect(win.x + win.w * 0.16, win.y + win.h * 0.66, win.w * 0.018, win.h * 0.2);
  ctx.fillStyle = '#4caf6a';
  ctx.beginPath();
  ctx.arc(win.x + win.w * 0.17, win.y + win.h * 0.6, win.h * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Lower sash slides up as the window opens, leaving a clear gap.
  const mid = win.y + win.h * 0.5;
  const slide = open * win.h * 0.36;
  ctx.save();
  roundRect(ctx, win.x, win.y, win.w, win.h, f * 0.5);
  ctx.clip();
  ctx.fillStyle = 'rgba(214,240,255,0.30)';
  ctx.fillRect(win.x, mid - slide, win.w, win.h * 0.5 + slide);
  ctx.strokeStyle = COL.trim;
  ctx.lineWidth = f * 0.9;
  ctx.strokeRect(win.x + f * 0.45, mid - slide + f * 0.45, win.w - f * 0.9, win.h * 0.5 + slide - f * 0.9);
  // Glass glint.
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = f * 0.5;
  ctx.beginPath();
  ctx.moveTo(win.x + win.w * 0.16, mid - slide + win.h * 0.4);
  ctx.lineTo(win.x + win.w * 0.3, mid - slide + win.h * 0.12);
  ctx.stroke();
  ctx.restore();
  // Upper sash bars.
  ctx.strokeStyle = COL.trim;
  ctx.lineWidth = f * 0.8;
  ctx.beginPath();
  ctx.moveTo(win.x + win.w / 2, win.y);
  ctx.lineTo(win.x + win.w / 2, mid - slide);
  ctx.moveTo(win.x, mid - slide);
  ctx.lineTo(win.x + win.w, mid - slide);
  ctx.stroke();

  // Curtains breathe in the breeze.
  const sway = Math.sin(time * 1.7) * open * win.w * 0.03 + Math.sin(time * 0.9) * open * win.w * 0.015;
  for (const side of [-1, 1]) {
    const edge = side < 0 ? win.x - f * 0.6 : win.x + win.w + f * 0.6;
    const cw = win.w * 0.15;
    ctx.fillStyle = side < 0 ? COL.curtain : COL.curtain2;
    ctx.beginPath();
    ctx.moveTo(edge, win.y - f * 1.4);
    ctx.lineTo(edge - side * cw, win.y - f * 1.4);
    ctx.bezierCurveTo(
      edge - side * cw * 1.2 + sway * side,
      win.y + win.h * 0.35,
      edge - side * cw * 0.5 - sway * side,
      win.y + win.h * 0.7,
      edge - side * cw * 0.9 + sway * 1.6 * side,
      win.y + win.h * 1.03,
    );
    ctx.lineTo(edge + side * cw * 0.1, win.y + win.h * 1.03);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#b57e4d';
  roundRect(ctx, win.x - win.w * 0.1, win.y - f * 2.3, win.w * 1.2, f * 0.9, f * 0.45);
  ctx.fill();

  // Invite: a soft ring around the window.
  if (S.invite && open < 0.5) {
    const pulse = (time * 1.1) % 1;
    ctx.strokeStyle = `rgba(66,165,245,${0.55 * (1 - pulse)})`;
    ctx.lineWidth = 4;
    roundRect(ctx, win.x - f - pulse * 14, win.y - f - pulse * 14, win.w + 2 * f + pulse * 28, win.h + 2 * f + pulse * 28, f * 2 + pulse * 10);
    ctx.stroke();
  }
}

function drawBoard(ctx: Ctx, L: RoomLayout) {
  const b = L.board;
  const f = Math.max(4, b.w * 0.025);
  ctx.fillStyle = 'rgba(120,80,40,0.1)';
  roundRect(ctx, b.x - f + 2, b.y - f + 5, b.w + 2 * f, b.h + 2 * f, f);
  ctx.fill();
  ctx.fillStyle = COL.boardFrame;
  roundRect(ctx, b.x - f, b.y - f, b.w + 2 * f, b.h + 2 * f, f);
  ctx.fill();
  ctx.fillStyle = COL.board;
  roundRect(ctx, b.x, b.y, b.w, b.h, f * 0.4);
  ctx.fill();
  // Chalk doodles: a sun, a sprout, a cloud.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, b.h * 0.03);
  const s = b.h;
  ctx.beginPath();
  ctx.arc(b.x + b.w * 0.2, b.y + s * 0.32, s * 0.12, 0, Math.PI * 2);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.moveTo(b.x + b.w * 0.2 + Math.cos(a) * s * 0.17, b.y + s * 0.32 + Math.sin(a) * s * 0.17);
    ctx.lineTo(b.x + b.w * 0.2 + Math.cos(a) * s * 0.23, b.y + s * 0.32 + Math.sin(a) * s * 0.23);
  }
  ctx.stroke();
  ctx.beginPath();
  const sx = b.x + b.w * 0.62;
  const sy = b.y + s * 0.82;
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx, sy - s * 0.35);
  ctx.moveTo(sx, sy - s * 0.2);
  ctx.quadraticCurveTo(sx - s * 0.2, sy - s * 0.3, sx - s * 0.2, sy - s * 0.1);
  ctx.quadraticCurveTo(sx - s * 0.05, sy - s * 0.08, sx, sy - s * 0.2);
  ctx.moveTo(sx, sy - s * 0.32);
  ctx.quadraticCurveTo(sx + s * 0.22, sy - s * 0.4, sx + s * 0.22, sy - s * 0.2);
  ctx.quadraticCurveTo(sx + s * 0.05, sy - s * 0.18, sx, sy - s * 0.32);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(b.x + b.w * 0.8, b.y + s * 0.4);
  ctx.arc(b.x + b.w * 0.82, b.y + s * 0.34, s * 0.08, Math.PI, Math.PI * 1.9);
  ctx.arc(b.x + b.w * 0.9, b.y + s * 0.4, s * 0.06, Math.PI * 1.1, Math.PI * 2.1);
  ctx.stroke();
  // Chalk tray.
  ctx.fillStyle = COL.boardFrame;
  roundRect(ctx, b.x + b.w * 0.1, b.y + b.h + f * 0.5, b.w * 0.8, f * 1.1, f * 0.5);
  ctx.fill();
}

function drawStudent(ctx: Ctx, L: RoomLayout, st: StudentSpot, i: number, yawn: number, blow: number, time: number, font: string) {
  const u = L.u;
  const x = st.x;
  const skin = SKIN[i % 4]!;
  const hair = HAIR[(i + 1) % 4]!;
  const shirt = SHIRT[i % 4]!;
  const bob = Math.sin(time * 1.4 + i * 1.7) * u * 0.012 * (1 - yawn * 0.5) + yawn * u * 0.03;
  const hy = st.headY + bob;
  const dy = st.deskY;

  // Body.
  ctx.fillStyle = shirt;
  roundRect(ctx, x - u * 0.5, dy - u * 0.98 + bob, u * 1.0, u * 1.2, u * 0.32);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRect(ctx, x - u * 0.12, dy - u * 0.98 + bob, u * 0.24, u * 0.22, u * 0.1);
  ctx.fill();
  // Hair back (behind head).
  ctx.fillStyle = hair;
  if (i % 4 === 2) {
    for (let k = 0; k < 7; k++) {
      const a = Math.PI + (k / 6) * Math.PI;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * u * 0.46, hy + Math.sin(a) * u * 0.42, u * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (i % 4 === 1) {
    ctx.beginPath();
    ctx.arc(x, hy - u * 0.62, u * 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (i % 4 === 3) {
    roundRect(ctx, x - u * 0.55, hy - u * 0.2, u * 1.1, u * 0.85, u * 0.4);
    ctx.fill();
  }
  // Head.
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(x, hy, u * 0.5, 0, Math.PI * 2);
  ctx.fill();
  // Fringe.
  ctx.fillStyle = hair;
  ctx.beginPath();
  if (i % 4 === 0) {
    ctx.arc(x, hy, u * 0.52, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(x + u * 0.1, hy - u * 0.2, x - u * 0.52, hy - u * 0.02);
  } else if (i % 4 === 3) {
    ctx.arc(x, hy, u * 0.52, Math.PI * 1.0, Math.PI * 2.0);
    ctx.lineTo(x + u * 0.5, hy - u * 0.12);
    ctx.quadraticCurveTo(x, hy - u * 0.34, x - u * 0.5, hy - u * 0.12);
  } else {
    ctx.arc(x, hy, u * 0.52, Math.PI * 1.05, Math.PI * 1.95);
    ctx.quadraticCurveTo(x, hy - u * 0.3, x - u * 0.52, hy - u * 0.05);
  }
  ctx.fill();
  // Cheeks.
  ctx.fillStyle = 'rgba(255,120,120,0.28)';
  ctx.beginPath();
  ctx.arc(x - u * 0.3, hy + u * 0.16, u * 0.09, 0, Math.PI * 2);
  ctx.arc(x + u * 0.3, hy + u * 0.16, u * 0.09, 0, Math.PI * 2);
  ctx.fill();
  // Eyes: open, blinking, or squeezed shut in a yawn.
  const blink = Math.sin(time * 0.8 + i * 2.3) > 0.985 ? 0.1 : 1;
  const open = clamp(1 - yawn * 1.1) * blink;
  ctx.strokeStyle = COL.ink;
  ctx.fillStyle = COL.ink;
  ctx.lineWidth = Math.max(1.5, u * 0.04);
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const ex = x + side * u * 0.19;
    const ey = hy - u * 0.02;
    if (open > 0.35) {
      ctx.beginPath();
      ctx.ellipse(ex, ey, u * 0.055, u * 0.075 * open, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(ex, ey + u * 0.03, u * 0.07, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  }
  // Mouth.
  const my = hy + u * 0.22;
  if (st.you && blow > 0.15 && yawn < 0.5) {
    ctx.fillStyle = '#8c3b3b';
    ctx.beginPath();
    ctx.ellipse(x, my, u * 0.075 * (0.8 + 0.4 * blow), u * 0.075 * (0.8 + 0.4 * blow), 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (yawn < 0.12) {
    ctx.beginPath();
    ctx.arc(x, my - u * 0.04, u * 0.09, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#8c3b3b';
    ctx.beginPath();
    ctx.ellipse(x, my + yawn * u * 0.03, u * (0.07 + 0.07 * yawn), u * (0.04 + 0.15 * yawn), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef8a8a';
    ctx.beginPath();
    ctx.ellipse(x, my + yawn * u * 0.07, u * (0.045 + 0.04 * yawn), u * (0.025 + 0.06 * yawn), 0, 0, Math.PI);
    ctx.fill();
  }
  // Hand covering the yawn.
  if (yawn > 0.5) {
    const k = smooth((yawn - 0.5) / 0.4);
    const hx = x + lerp(u * 0.6, u * 0.28, k);
    const hyy = lerp(dy - u * 0.2, hy + u * 0.3, k);
    ctx.strokeStyle = shirt;
    ctx.lineWidth = u * 0.2;
    ctx.beginPath();
    ctx.moveTo(x + u * 0.42, dy - u * 0.75 + bob);
    ctx.lineTo(hx, hyy + u * 0.1);
    ctx.stroke();
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(hx, hyy, u * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }
  // Zzz.
  if (yawn > 0.55) {
    ctx.font = `700 ${Math.round(u * 0.3)}px ${font}`;
    ctx.fillStyle = '#7b6bd6';
    for (let k = 0; k < 2; k++) {
      const p = ((time * 0.45 + k * 0.5) % 1);
      ctx.globalAlpha = Math.sin(p * Math.PI) * clamp((yawn - 0.5) / 0.3) * 0.9;
      ctx.fillText('z', x + u * (0.5 + p * 0.35 + k * 0.1), hy - u * (0.45 + p * 0.55));
    }
    ctx.globalAlpha = 1;
  }

  // Desk.
  ctx.fillStyle = COL.deskDark;
  const legBottom = dy + (L.bottomY - dy) * 0.86;
  ctx.fillRect(x - u * 0.7, dy + u * 0.1, u * 0.1, legBottom - dy - u * 0.1);
  ctx.fillRect(x + u * 0.6, dy + u * 0.1, u * 0.1, legBottom - dy - u * 0.1);
  ctx.fillStyle = COL.desk;
  roundRect(ctx, x - u * 0.84, dy, u * 1.68, u * 0.17, u * 0.08);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  roundRect(ctx, x - u * 0.8, dy + u * 0.01, u * 1.6, u * 0.04, u * 0.02);
  ctx.fill();
  // Notebook and pencil.
  const nb = SHIRT[(i + 2) % 4]!;
  ctx.fillStyle = nb;
  roundRect(ctx, x - u * 0.55, dy - u * 0.06, u * 0.5, u * 0.08, u * 0.02);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(x - u * 0.5, dy - u * 0.045, u * 0.4, u * 0.03);
}

function drawSensor(ctx: Ctx, L: RoomLayout, level: number, time: number) {
  const { x, y } = L.sensor;
  const u = L.u;
  ctx.fillStyle = 'rgba(80,50,20,0.15)';
  roundRect(ctx, x - u * 0.2, y + u * 0.02, u * 0.4, u * 0.22, u * 0.06);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, x - u * 0.2, y - u * 0.04, u * 0.4, u * 0.22, u * 0.06);
  ctx.fill();
  ctx.fillStyle = '#d9e6f2';
  ctx.fillRect(x - u * 0.12, y + u * 0.03, u * 0.16, u * 0.045);
  ctx.fillRect(x - u * 0.12, y + u * 0.1, u * 0.16, u * 0.045);
  const led = level < 0.35 ? [76, 175, 106] : level < 0.65 ? [255, 183, 77] : [239, 108, 90];
  const pulse = 0.65 + 0.35 * Math.sin(time * 4);
  ctx.fillStyle = `rgba(${led[0]},${led[1]},${led[2]},${pulse})`;
  ctx.beginPath();
  ctx.arc(x + u * 0.12, y + u * 0.07, u * 0.05, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlant(ctx: Ctx, L: RoomLayout, S: SceneState, time: number) {
  const { x, baseY, r } = L.plant;
  const leaves = plantLeaves(L);
  // Pot.
  const pw = r * 0.62;
  const ph = r * 0.75;
  ctx.fillStyle = 'rgba(80,50,20,0.14)';
  ctx.beginPath();
  ctx.ellipse(x, baseY + 2, pw * 1.05, r * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
  // Leaves (behind rim).
  const glow = S.plantGlow;
  leaves.forEach((l, i) => {
    const sway = Math.sin(time * 1.1 + i * 0.9) * 0.035 + glow * Math.sin(time * 7 + i) * 0.03;
    const a = l.ang + sway;
    const tx = l.bx + Math.cos(a) * l.len;
    const ty = l.by + Math.sin(a) * l.len;
    const nx = -Math.sin(a);
    const ny = Math.cos(a);
    ctx.fillStyle = mixColor([62, 150, 92], [110, 205, 120], glow * 0.9 + l.tint * 0.25);
    ctx.beginPath();
    ctx.moveTo(l.bx, l.by);
    ctx.quadraticCurveTo(l.bx + Math.cos(a) * l.len * 0.5 + nx * l.wid, l.by + Math.sin(a) * l.len * 0.5 + ny * l.wid, tx, ty);
    ctx.quadraticCurveTo(l.bx + Math.cos(a) * l.len * 0.5 - nx * l.wid, l.by + Math.sin(a) * l.len * 0.5 - ny * l.wid, l.bx, l.by);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(1, r * 0.03);
    ctx.beginPath();
    ctx.moveTo(l.bx, l.by);
    ctx.lineTo(l.bx + Math.cos(a) * l.len * 0.9, l.by + Math.sin(a) * l.len * 0.9);
    ctx.stroke();
  });
  // Soft glow when it is soaking up the cloud.
  if (glow > 0.02) {
    const g = ctx.createRadialGradient(x, baseY - r * 1.2, 0, x, baseY - r * 1.2, r * 1.6);
    g.addColorStop(0, `rgba(160,235,170,${0.32 * glow})`);
    g.addColorStop(1, 'rgba(160,235,170,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 1.7, baseY - r * 2.9, r * 3.4, r * 3.4);
  }
  // Pot body.
  ctx.fillStyle = COL.pot;
  ctx.beginPath();
  ctx.moveTo(x - pw, baseY - ph);
  ctx.lineTo(x + pw, baseY - ph);
  ctx.lineTo(x + pw * 0.78, baseY);
  ctx.lineTo(x - pw * 0.78, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = COL.potDark;
  ctx.fillRect(x - pw * 0.78, baseY - ph * 0.12, pw * 1.56, ph * 0.12);
  ctx.fillStyle = '#ee8a60';
  roundRect(ctx, x - pw * 1.1, baseY - ph - r * 0.14, pw * 2.2, r * 0.26, r * 0.1);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRect(ctx, x - pw * 0.8, baseY - ph * 0.82, pw * 0.22, ph * 0.6, r * 0.06);
  ctx.fill();
}

function drawRibbons(ctx: Ctx, L: RoomLayout, open: number, time: number) {
  if (open < 0.05) return;
  const { win, room } = L;
  const sx = win.x + win.w * 0.5;
  const sy = win.y + win.h * 0.72;
  const ex = room.x + room.w * 0.06;
  const ey = L.floorY - L.u * 0.3;
  ctx.lineCap = 'butt';
  for (let i = 0; i < 7; i++) {
    const phase = (time * 0.32 + i / 7) % 1;
    const len = 0.32;
    const lane = (i - 3) / 3;
    const steps = 18;
    for (let k = 0; k < steps; k++) {
      const s0 = phase + (k / steps) * len;
      const s1 = phase + ((k + 1) / steps) * len;
      if (s1 > 1) break;
      const pt = (s: number) => {
        const wob = Math.sin(s * 9 + time * 2.4 + i) * L.u * 0.18;
        return [lerp(sx, ex, s) + lane * L.u * 0.5 * s, lerp(sy, ey, Math.pow(s, 0.8)) + wob + lane * L.u * 0.55 * Math.sin(s * Math.PI)] as const;
      };
      const [x0, y0] = pt(s0);
      const [x1, y1] = pt(s1);
      const a = Math.sin(((k + 0.5) / steps) * Math.PI) * Math.sin(phase * Math.PI) * open * 0.55;
      ctx.strokeStyle = `rgba(120,200,250,${a})`;
      ctx.lineWidth = L.u * 0.11 * (0.6 + 0.4 * Math.sin(((k + 0.5) / steps) * Math.PI));
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
  }
}

export function drawMeter(ctx: Ctx, L: RoomLayout, S: SceneState) {
  const m = L.meter;
  ctx.font = `700 16px ${S.font}`;
  ctx.fillStyle = '#2f6f55';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.fillText('Fresh', m.x - 8, m.y + m.h / 2);
  ctx.fillStyle = '#b4532f';
  ctx.textAlign = 'left';
  ctx.fillText('Stuffy', m.x + m.w + 8, m.y + m.h / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.shadowColor = 'rgba(80,60,30,0.18)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  roundRect(ctx, m.x, m.y, m.w, m.h, m.h / 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const inner = 3;
  const fw = Math.max(m.h - inner * 2, (m.w - inner * 2) * S.level);
  const g = ctx.createLinearGradient(m.x, 0, m.x + m.w, 0);
  g.addColorStop(0, '#6cc7a1');
  g.addColorStop(0.45, '#ffc861');
  g.addColorStop(1, '#ee6f5f');
  ctx.save();
  roundRect(ctx, m.x + inner, m.y + inner, m.w - inner * 2, m.h - inner * 2, (m.h - inner * 2) / 2);
  ctx.clip();
  ctx.fillStyle = g;
  ctx.fillRect(m.x + inner, m.y + inner, fw, m.h);
  ctx.restore();
  const tick = (v: number, col: string, big: boolean) => {
    const tx = m.x + inner + (m.w - inner * 2) * v;
    ctx.fillStyle = col;
    roundRect(ctx, tx - 1.5, m.y - (big ? 6 : 3), 3, m.h + (big ? 12 : 6), 1.5);
    ctx.fill();
  };
  if (S.phase === 'fill') tick(FILL_LINE, '#e08a1e', false);
  tick(FRESH_LINE, '#2f9e5b', true);
  // A little leaf on the fresh line.
  const lx = m.x + inner + (m.w - inner * 2) * FRESH_LINE;
  ctx.fillStyle = '#2f9e5b';
  ctx.beginPath();
  ctx.moveTo(lx, m.y - 6);
  ctx.quadraticCurveTo(lx + 11, m.y - 8, lx + 12, m.y - 18);
  ctx.quadraticCurveTo(lx + 1, m.y - 18, lx, m.y - 6);
  ctx.fill();
}

function drawConfetti(ctx: Ctx, w: number, h: number, t: number) {
  if (t < 0 || t > 4.5) return;
  const fade = clamp(1 - (t - 3.2) / 1.3);
  const cols = ['#4caf6a', '#ffc857', '#6cc7f5', '#ff8a7a', '#b39df0'];
  for (let i = 0; i < 46; i++) {
    const hx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const hy = (Math.sin(i * 78.233) * 12345.678) % 1;
    const x = (Math.abs(hx) * w + Math.sin(t * 2 + i) * 20) % w;
    const y = -20 + ((t * (90 + Math.abs(hy) * 120) + Math.abs(hy) * h) % (h + 40));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 3 + i);
    ctx.globalAlpha = fade;
    ctx.fillStyle = cols[i % cols.length]!;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

let staticLayer: { c: HTMLCanvasElement; key: string } | null = null;

function drawStatic(ctx: Ctx, w: number, h: number, L: RoomLayout) {
  drawPage(ctx, w, h);
  const { room, frame } = L;

  // Cutaway frame (wall thickness) with a soft shadow.
  ctx.save();
  ctx.shadowColor = 'rgba(100,70,30,0.22)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = COL.frame;
  roundRect(ctx, room.x - frame, room.y - frame, room.w + 2 * frame, room.h + frame * 2.2, frame * 1.6);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = COL.frameDark;
  roundRect(ctx, room.x - frame, room.y + room.h - frame * 0.2, room.w + 2 * frame, frame * 1.4, frame * 0.7);
  ctx.fill();

  ctx.save();
  roundRect(ctx, room.x, room.y, room.w, room.h, frame * 0.6);
  ctx.clip();
  // Wall with a lower panel.
  ctx.fillStyle = COL.wall;
  ctx.fillRect(room.x, room.y, room.w, room.h);
  const panelTop = L.floorY - L.u * 0.95;
  ctx.fillStyle = COL.wallLow;
  ctx.fillRect(room.x, panelTop, room.w, L.floorY - panelTop);
  ctx.fillStyle = COL.trim;
  ctx.fillRect(room.x, panelTop - 3, room.w, 5);
  // Floor.
  const fg = ctx.createLinearGradient(0, L.floorY, 0, room.y + room.h);
  fg.addColorStop(0, COL.floor);
  fg.addColorStop(1, COL.floor2);
  ctx.fillStyle = fg;
  ctx.fillRect(room.x, L.floorY, room.w, room.y + room.h - L.floorY);
  ctx.fillStyle = COL.trim;
  ctx.fillRect(room.x, L.floorY - 2, room.w, L.u * 0.1);
  ctx.strokeStyle = 'rgba(160,100,50,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  const band = room.y + room.h - L.floorY;
  for (let k = 1; k < 4; k++) {
    const yy = L.floorY + (band * k) / 4;
    ctx.moveTo(room.x, yy);
    ctx.lineTo(room.x + room.w, yy);
  }
  ctx.stroke();

  // Lamps.
  for (const lf of [0.27, 0.535]) {
    const lx = room.x + room.w * lf;
    const ly = room.y + room.h * 0.045;
    ctx.strokeStyle = '#c9a77d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lx, room.y);
    ctx.lineTo(lx, ly);
    ctx.stroke();
    const g = ctx.createRadialGradient(lx, ly + 8, 0, lx, ly + 8, L.u * 1.7);
    g.addColorStop(0, 'rgba(255,236,170,0.55)');
    g.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - L.u * 1.8, ly - L.u * 0.5, L.u * 3.6, L.u * 2.6);
    ctx.fillStyle = '#ffb74d';
    ctx.beginPath();
    ctx.arc(lx, ly + 2, L.u * 0.2, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath();
    ctx.ellipse(lx, ly + 3, L.u * 0.12, L.u * 0.04, 0, 0, Math.PI * 2);
    ctx.fill();
  }

}

export function drawBreathScene(
  ctx: Ctx,
  w: number,
  h: number,
  L: RoomLayout,
  S: SceneState,
  parts: Particle[],
  sprite: HTMLCanvasElement | null,
  time: number,
) {
  const { room } = L;
  const band = room.y + room.h - L.floorY;
  const open = smooth(S.windowOpen);
  const m = ctx.getTransform();
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const key = `${cw}x${ch}|${m.a}|${room.x},${room.y},${room.w},${room.h}|${L.floorY}|${L.u}`;
  if (!staticLayer || staticLayer.key !== key) {
    const c = staticLayer?.c ?? document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const sc = c.getContext('2d');
    if (sc) {
      sc.setTransform(m);
      drawStatic(sc, w, h, L);
      sc.restore();
      sc.setTransform(1, 0, 0, 1, 0, 0);
    }
    staticLayer = { c, key };
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(staticLayer.c, 0, 0);
  ctx.restore();
  ctx.save();
  roundRect(ctx, room.x, room.y, room.w, room.h, L.frame * 0.6);
  ctx.clip();

  drawBoard(ctx, L);
  drawWindow(ctx, L, S, time);

  // Sunbeam from the open window across the floor.
  if (open > 0.02) {
    const { win } = L;
    ctx.fillStyle = `rgba(255,236,160,${0.2 * open})`;
    ctx.beginPath();
    ctx.moveTo(win.x + win.w * 0.1, win.y + win.h);
    ctx.lineTo(win.x + win.w * 0.9, win.y + win.h);
    ctx.lineTo(win.x + win.w * 0.6, L.floorY + band * 0.7);
    ctx.lineTo(win.x - win.w * 0.2, L.floorY + band * 0.7);
    ctx.closePath();
    ctx.fill();
  }

  drawPlant(ctx, L, S, time);
  L.students.forEach((st, i) => drawStudent(ctx, L, st, i, S.yawn[i] ?? 0, S.blow, time, S.font));
  drawSensor(ctx, L, S.level, time);
  drawRibbons(ctx, L, open, time);

  // The cloud.
  if (sprite) {
    for (const p of parts) {
      const a = p.a * p.k * 0.2;
      if (a <= 0.004) continue;
      ctx.globalAlpha = a;
      const d = p.r * 2.6 * (0.55 + 0.45 * p.k);
      ctx.drawImage(sprite, p.x - d / 2, p.y - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
  }
  // Tiny crisp specks inside the haze.
  if (sprite) {
    ctx.fillStyle = 'rgba(104,88,196,0.6)';
    ctx.beginPath();
    for (const p of parts) {
      if (p.a < 0.6 || p.k < 0.4) continue;
      const rr = Math.max(1.1, p.r * 0.09) * (0.6 + 0.4 * p.k);
      const ox = Math.sin(time * 1.3 + p.seed * 40) * p.r * 0.7;
      const oy = Math.cos(time * 1.1 + p.seed * 55) * p.r * 0.7;
      ctx.moveTo(p.x + ox + rr, p.y + oy);
      ctx.arc(p.x + ox, p.y + oy, rr, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  // A faint stuffy tint over everything.
  if (S.level > 0.02) {
    ctx.fillStyle = `rgba(214,176,206,${0.1 * S.level})`;
    ctx.fillRect(room.x, room.y, room.w, room.h);
  }
  ctx.restore();

  drawMeter(ctx, L, S);
  drawConfetti(ctx, w, h, S.celebrate);
}
