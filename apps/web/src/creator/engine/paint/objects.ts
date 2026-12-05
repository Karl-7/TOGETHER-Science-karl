// Draws each scene object type. Everything here runs every frame, so static parts are cached (body sprites,
// gauge faces, field-line layers) and buffers live on the object's state instead of being allocated per frame.
import { colorHex, SCENE_H, SCENE_W, type Material, type SceneObject } from '@together/labspec';
import type { CompiledObject } from '../model';
import { LabelBoard, type LabelBody, type LabelSpot } from '../labels';
import { FLOOR_BACK } from './backdrop';
import { clamp, dialText, fillTabular, luminance, mix, niceStep, rgba, seeded } from './color';
import {
  autoBodyMaterial,
  autoLineMaterial,
  bodySprite,
  castsShadow,
  isClear,
  paintBodyFull,
  shadowSprite,
  type BodySprite,
  type Shape,
} from './materials';

type Ctx = CanvasRenderingContext2D;
type Scope = Record<string, number>;
type Of<T extends SceneObject['type']> = Extract<SceneObject, { type: T }>;

export interface Look {
  /** App theme is dark (the 'lab' background follows it). */
  dark: boolean;
  font: string;
  /** Lighter drawing for phones and thumbnails. */
  lite?: boolean;
  /** Objects that appear after the first frame animate in (scale up, fade in, a soft glint). */
  animateNew?: boolean;
  /** The viewer asked for reduced motion: objects only fade in, quickly. */
  reduced?: boolean;
}

/** A body label waiting for the end of the frame, when everything it must avoid has been drawn. */
export interface LabelReq {
  st: ObjState;
  s: string;
  font: string;
  size: number;
  tw: number;
  cx: number;
  cy: number;
  W: number;
  H: number;
  wide: boolean;
  alpha: number;
}

export interface Env {
  ctx: Ctx;
  u: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  dt: number;
  time: number;
  /** The stage is dark (background and theme together). */
  dark: boolean;
  look: Look;
  scope: Scope;
  dpr: number;
  /** The backdrop has a floor or bench to stand on. */
  floor: boolean;
  /** Liquid columns this frame: left, right, surface (scene units), repeated. */
  liq: Float32Array;
  liqN: number;
  /** Wave rest lines already drawn this frame (pixel y), so shared axes are drawn once. */
  restYs: Float32Array;
  restN: number;
  /** What this frame drew, for label placement. */
  labels: LabelBoard;
  /** Body labels queued this frame (a reused pool) and how many are in use. */
  labelQ: LabelReq[];
  labelN: number;
  /** Opacity of the object being drawn (its appear animation), carried to its deferred label. */
  alpha: number;
}

export interface Spring {
  x: number;
  v: number;
}

export function spring(s: Spring, target: number, dt: number, omega: number, zeta: number) {
  if (dt <= 0) return;
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const a = -2 * zeta * omega * s.v - omega * omega * (s.x - target);
    s.v += a * h;
    s.x += s.v * h;
  }
}

export interface ObjState {
  born: number;
  sp?: Spring[];
  // body sprite
  sprite?: BodySprite | null;
  sW?: number;
  sH?: number;
  sC?: string;
  sM?: Material;
  sDark?: boolean;
  sU?: number;
  sDpr?: number;
  resizedAt?: number;
  labelText?: string;
  labelFont?: string;
  labelW?: number;
  /** Label spot used last frame (see labels.ts), so labels only move when their spot is blocked. */
  labelSlot?: number;
  /** Last time the object was drawn (a spec still streaming may drop an object for a moment). */
  seen?: number;
  // gauge readout font
  gfK?: number;
  gfF?: string;
  gf?: string;
  // trail ring buffer
  trail?: Float32Array;
  tHead?: number;
  tCount?: number;
  lastSample?: number;
  // particles: x, y, angle, speed factor (normalised to region)
  parts?: Float32Array;
  // wave samples
  buf?: Float32Array;
  // liquid bubbles: active, x (0..1), height above floor (px), r, v
  bubbles?: Float32Array;
}

export const X = (e: Env, x: number) => e.ox + x * e.u;
export const Y = (e: Env, y: number) => e.oy + y * e.u;
const colorName = (o: SceneObject) => ((o as { color?: string }).color ?? 'blue') as string;
export const colorOf = (o: SceneObject) => colorHex(colorName(o));
const TAU = Math.PI * 2;

/** True when scene point (x, y) is under the surface of one of this frame's liquids. */
export function inLiquid(e: Env, x: number, y: number) {
  for (let i = 0; i < e.liqN; i++) {
    const j = i * 3;
    if (x >= e.liq[j]! && x <= e.liq[j + 1]! && y >= e.liq[j + 2]!) return true;
  }
  return false;
}

function text(e: Env, s: string, x: number, y: number, size: number, color: string, weight = 600, align: CanvasTextAlign = 'center', halo?: string) {
  const { ctx } = e;
  ctx.font = `${weight} ${Math.max(7, size)}px ${e.look.font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (halo) {
    ctx.strokeStyle = halo;
    ctx.lineWidth = Math.max(2, size * 0.22);
    ctx.lineJoin = 'round';
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

/** Soft shadow on the floor or bench under a body: tight when it rests there, wider and fainter as it rises. */
function floorShadow(e: Env, x: number, bottom: number, width: number, strength: number) {
  const disc = shadowSprite();
  if (!disc) return;
  const yS = FLOOR_BACK + 0.45 * (SCENE_H - FLOOR_BACK);
  let y = yS;
  let d = 0;
  if (bottom >= yS) y = Math.min(bottom, SCENE_H);
  else d = yS - bottom;
  if (d > 16) return;
  const k = 1 - d / 16;
  const a = (e.dark ? 0.6 : 0.32) * k * k * strength;
  if (a < 0.01) return;
  const rx = Math.max(e.u, width * 0.56 * (1 + d * 0.05) * e.u);
  const ry = Math.max(e.u * 0.45, rx * 0.15);
  const { ctx } = e;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * a;
  ctx.drawImage(disc, X(e, x) + d * 0.06 * e.u - rx, Y(e, y) - ry, rx * 2, ry * 2);
  ctx.globalAlpha = prev;
}

// ---------- body ----------
export function bodyMaterial(o: Of<'body'>, bw: number, bh: number): Material {
  return o.material ?? autoBodyMaterial(colorName(o), colorOf(o), o.shape === 'rect' ? 'rect' : 'circle', bw, bh);
}

export function bodySize(co: CompiledObject, scope: Scope): [number, number] {
  const o = co.obj as Of<'body'>;
  const bw = Math.max(0.3, Math.abs(co.f.w!(scope)));
  const rawH = Math.abs(co.f.h!(scope));
  // A circle is round unless a different height is given (then it is an ellipse, e.g. a leaf).
  const bh = o.shape === 'circle' && !(rawH > 0.3) ? bw : Math.max(0.3, rawH);
  return [bw, bh];
}

export function drawBody(e: Env, co: CompiledObject, st: ObjState) {
  const o = co.obj as Of<'body'>;
  const { ctx, u, scope } = e;
  const px = co.f.x!(scope);
  const py = co.f.y!(scope);
  const [bw, bh] = bodySize(co, scope);
  const shape: Shape = o.shape === 'rect' ? 'rect' : 'circle';
  const c = colorOf(o);
  const mat = bodyMaterial(o, bw, bh);
  const W = bw * u;
  const H = bh * u;
  const cx = X(e, px);
  const cy = Y(e, py);

  if (e.floor && castsShadow(mat) && !inLiquid(e, px, py)) floorShadow(e, px, py + bh / 2, bw, isClear(mat) ? 0.4 : 1);

  if (st.sW !== W || st.sH !== H || st.sC !== c || st.sM !== mat || st.sDark !== e.dark || st.sU !== u || st.sDpr !== e.dpr) {
    // A body whose size keeps changing is painted directly until it settles, so the sprite cache never churns.
    if (st.sW !== undefined && (st.sW !== W || st.sH !== H) && st.sU === u) st.resizedAt = e.time;
    st.sW = W;
    st.sH = H;
    st.sC = c;
    st.sM = mat;
    st.sDark = e.dark;
    st.sU = u;
    st.sDpr = e.dpr;
    st.sprite = undefined;
  }
  const resizing = st.resizedAt !== undefined && e.time - st.resizedAt < 0.4;
  if (!resizing && st.sprite === undefined) st.sprite = bodySprite(shape, c, mat, W, H, e.dark, u, e.dpr);
  if (!resizing && st.sprite) ctx.drawImage(st.sprite.canvas, cx - st.sprite.cx, cy - st.sprite.cy, st.sprite.w, st.sprite.h);
  else paintBodyFull(ctx, shape, c, mat, cx, cy, W, H, e.dark, u, e.dpr);

  e.labels.addBox(cx - W / 2, cy - H / 2, cx + W / 2, cy + H / 2, false);
  if (o.label) bodyLabel(e, st, o.label, cx, cy, W, H, c, mat);
}

function bodyLabel(e: Env, st: ObjState, s: string, cx: number, cy: number, W: number, H: number, c: string, mat: Material) {
  const { ctx, u } = e;
  const size = clamp(u * 1.75, 11, 20);
  const font = `600 ${size}px ${e.look.font}`;
  if (st.labelText !== s || st.labelFont !== font) {
    ctx.font = font;
    st.labelText = s;
    st.labelFont = font;
    st.labelW = ctx.measureText(s).width;
  }
  const tw = st.labelW ?? 0;
  if (tw < W * 0.84 && H > size * 1.55) {
    // Inside: printed on the surface.
    const onLight = isClear(mat) ? !e.dark : luminance(c) > 0.62;
    const x = snap(e, cx);
    const y = snap(e, cy);
    if (!onLight) textFont(ctx, s, x, y + 1, font, 'rgba(0,0,0,0.35)');
    textFont(ctx, s, x, y, font, onLight ? 'rgba(12,16,22,0.86)' : 'rgba(255,255,255,0.96)');
    return;
  }
  // Outside: placed at the end of the frame, clear of lines, gauges and other labels (see drawLabels).
  let r = e.labelQ[e.labelN];
  if (!r) {
    r = { st, s, font, size, tw, cx, cy, W, H, wide: false, alpha: 1 };
    e.labelQ.push(r);
  }
  e.labelN++;
  r.st = st;
  r.s = s;
  r.font = font;
  r.size = size;
  r.tw = tw;
  r.cx = cx;
  r.cy = cy;
  r.W = W;
  r.H = H;
  // Wide, thin bodies (a lamp, a shelf) carry their label at the side.
  r.wide = W > H * 2.4;
  r.alpha = e.alpha;
}

/** Snap a coordinate to the device pixel grid, so text and dials stay sharp at any pixel ratio. */
const snap = (e: Env, v: number) => Math.round(v * e.dpr) / e.dpr;

/** Text with a ready-made font string (no string building per frame). */
function textFont(ctx: Ctx, s: string, x: number, y: number, font: string, color: string, halo?: string, haloW = 2) {
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (halo) {
    ctx.strokeStyle = halo;
    ctx.lineWidth = haloW;
    ctx.lineJoin = 'round';
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

const SPOT: LabelSpot = { slot: 0, x: 0, y: 0, step: 0, side: 0, cost: 0 };
const LBODY: LabelBody = { cx: 0, cy: 0, w: 0, h: 0 };

/**
 * Place and draw the labels queued this frame, after every object, so each one can avoid what is already on the
 * stage: lines and arrows, gauges, bodies, the stage edge and the labels placed before it.
 */
export function drawLabels(e: Env) {
  const { ctx, labels, u } = e;
  const ink = e.dark ? 'rgba(236,239,244,0.9)' : 'rgba(22,26,34,0.82)';
  const halo = e.dark ? 'rgba(18,19,22,0.75)' : 'rgba(250,251,252,0.85)';
  const lead = e.dark ? 'rgba(236,239,244,0.45)' : 'rgba(22,26,34,0.4)';
  const gap = Math.max(5, u * 0.8);
  const prev = ctx.globalAlpha;
  for (let i = 0; i < e.labelN; i++) {
    const r = e.labelQ[i]!;
    LBODY.cx = r.cx;
    LBODY.cy = r.cy;
    LBODY.w = r.W;
    LBODY.h = r.H;
    const th = r.size * 1.25;
    const tw = r.tw + 4;
    const sp = labels.place(LBODY, tw, th, gap, r.wide, r.st.labelSlot ?? -1, SPOT);
    r.st.labelSlot = sp.slot;
    labels.addBox(sp.x - tw / 2, sp.y - th / 2, sp.x + tw / 2, sp.y + th / 2, true);
    ctx.globalAlpha = prev * r.alpha;
    if (sp.step > 1) {
      // Far from its body: a short leader line shows which body it names.
      let x0: number, y0: number, x1: number, y1: number;
      if (sp.side <= 1) {
        const dir = sp.side === 0 ? 1 : -1;
        x0 = clamp(sp.x, r.cx - r.W * 0.35, r.cx + r.W * 0.35);
        y0 = r.cy + dir * (r.H / 2 + 2);
        x1 = sp.x;
        y1 = sp.y - dir * (th / 2);
      } else {
        const dir = sp.side === 2 ? 1 : -1;
        x0 = r.cx + dir * (r.W / 2 + 2);
        y0 = clamp(sp.y, r.cy - r.H * 0.35, r.cy + r.H * 0.35);
        x1 = sp.x - dir * (tw / 2);
        y1 = sp.y;
      }
      ctx.strokeStyle = lead;
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    textFont(ctx, r.s, snap(e, sp.x), snap(e, sp.y), r.font, ink, halo, Math.max(2, r.size * 0.22));
  }
  ctx.globalAlpha = prev;
  e.labelN = 0;
}

// ---------- line ----------
function seg(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, dx: number, dy: number) {
  ctx.beginPath();
  ctx.moveTo(x1 + dx, y1 + dy);
  ctx.lineTo(x2 + dx, y2 + dy);
  ctx.stroke();
}

export function drawLine(e: Env, co: CompiledObject) {
  const o = co.obj as Of<'line'>;
  const { ctx, scope, u } = e;
  const x1 = X(e, co.f.x1!(scope));
  const y1 = Y(e, co.f.y1!(scope));
  let x2 = X(e, co.f.x2!(scope));
  let y2 = Y(e, co.f.y2!(scope));
  const lw = Math.max(1, clamp(co.f.width!(scope), 0.05, 4) * u);
  const c = colorOf(o);
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 0.5) return;
  e.labels.addSegment(x1, y1, x2, y2, lw / 2 + 2);
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  // Normal toward the key light (upper left).
  let nx = -uy;
  let ny = ux;
  if (nx * -0.45 + ny * -0.9 < 0) {
    nx = -nx;
    ny = -ny;
  }
  const mat = o.arrow ? 'vector' : (o.material ?? autoLineMaterial(colorName(o), c, false));
  ctx.lineCap = 'round';

  if (mat === 'vector') {
    // A force or ray arrow: a crisp diagram mark, haloed so it reads on any background.
    const head = Math.min(len * 0.6, Math.max(u * 1.9, lw * 3.8));
    const hw = head * 0.5;
    const tipX = x2;
    const tipY = y2;
    x2 -= ux * head * 0.7;
    y2 -= uy * head * 0.7;
    const bx = tipX - ux * head;
    const by = tipY - uy * head;
    e.labels.addSegment(bx, by, tipX, tipY, hw + 2);
    const arrowPath = () => {
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(bx + nx * hw, by + ny * hw);
      ctx.quadraticCurveTo(tipX - ux * head * 0.72, tipY - uy * head * 0.72, bx - nx * hw, by - ny * hw);
      ctx.closePath();
    };
    ctx.lineJoin = 'round';
    ctx.strokeStyle = e.dark ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.8)';
    ctx.lineWidth = lw + 3;
    seg(ctx, x1, y1, x2, y2, 0, 0);
    arrowPath();
    ctx.lineWidth = 3;
    ctx.stroke();
    if (e.dark) {
      ctx.strokeStyle = rgba(c, 0.2);
      ctx.lineWidth = lw * 3;
      seg(ctx, x1, y1, x2, y2, 0, 0);
    }
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    seg(ctx, x1, y1, x2, y2, 0, 0);
    ctx.fillStyle = c;
    arrowPath();
    ctx.fill();
    return;
  }

  if (mat === 'glow') {
    const prev = ctx.globalCompositeOperation;
    if (e.dark) ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(c, 0.1);
    ctx.lineWidth = lw * 6;
    seg(ctx, x1, y1, x2, y2, 0, 0);
    ctx.strokeStyle = rgba(c, 0.3);
    ctx.lineWidth = lw * 2.4;
    seg(ctx, x1, y1, x2, y2, 0, 0);
    ctx.globalCompositeOperation = prev;
    ctx.strokeStyle = mix(c, 0.7);
    ctx.lineWidth = Math.max(1, lw * 0.7);
    seg(ctx, x1, y1, x2, y2, 0, 0);
    return;
  }

  // Shadow on the wall behind: two passes make a soft edge without a blur filter.
  const sx = u * 0.28;
  const sy = u * 0.75;
  const sa = e.dark ? 0.32 : isClear(mat) ? 0.05 : 0.11;
  if (lw >= 5) {
    ctx.strokeStyle = e.dark ? `rgba(0,0,0,${sa * 0.5})` : `rgba(18,28,45,${sa * 0.5})`;
    ctx.lineWidth = lw * 2.4 + 4;
    seg(ctx, x1, y1, x2, y2, sx, sy);
    ctx.strokeStyle = e.dark ? `rgba(0,0,0,${sa})` : `rgba(18,28,45,${sa})`;
    ctx.lineWidth = lw * 1.3 + 1.5;
    seg(ctx, x1, y1, x2, y2, sx, sy);
  } else {
    // A rod or string sits close to the wall: a faint, tight shadow, so it never reads as a second line.
    ctx.strokeStyle = e.dark ? `rgba(0,0,0,${sa * 0.6})` : `rgba(18,28,45,${sa * 0.45})`;
    ctx.lineWidth = lw + 1;
    seg(ctx, x1, y1, x2, y2, sx * 0.5, sy * 0.5);
  }

  if (mat === 'glass' || mat === 'water') {
    ctx.strokeStyle = rgba(c, mat === 'water' ? 0.4 : 0.22);
    ctx.lineWidth = lw;
    seg(ctx, x1, y1, x2, y2, 0, 0);
    if (lw >= 3) {
      ctx.strokeStyle = e.dark ? 'rgba(220,235,255,0.5)' : mix(c, -0.35, 0.6);
      ctx.lineWidth = 1;
      seg(ctx, x1, y1, x2, y2, nx * lw * 0.5, ny * lw * 0.5);
      seg(ctx, x1, y1, x2, y2, -nx * lw * 0.5, -ny * lw * 0.5);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = Math.max(0.8, lw * 0.15);
    seg(ctx, x1, y1, x2, y2, nx * lw * 0.22, ny * lw * 0.22);
    return;
  }

  // A lit cylinder: dark core edges, the body colour, then a highlight toward the light.
  const thin = lw < 2.2;
  const edge = mat === 'metal' ? -0.38 : mat === 'leaf' ? -0.3 : mat === 'rubber' ? -0.15 : -0.25;
  ctx.strokeStyle = thin ? c : mix(c, edge);
  ctx.lineWidth = lw;
  seg(ctx, x1, y1, x2, y2, 0, 0);
  if (!thin) {
    ctx.strokeStyle = c;
    ctx.lineWidth = lw * 0.6;
    seg(ctx, x1, y1, x2, y2, nx * lw * 0.1, ny * lw * 0.1);
  }
  if (mat === 'rubber') return;
  const hl = mat === 'metal' ? mix(c, 0.75, 0.95) : mat === 'leaf' ? mix(c, 0.4, 0.7) : mix(c, 0.45, 0.75);
  ctx.strokeStyle = hl;
  ctx.lineWidth = thin ? Math.max(0.6, lw * 0.4) : Math.max(0.7, lw * 0.2);
  seg(ctx, x1, y1, x2, y2, nx * lw * 0.24, ny * lw * 0.24);
}

// ---------- field ----------
interface FieldLine {
  p: Float32Array;
  s: Float32Array;
  n: number;
  total: number;
  src: number;
}
interface FieldSource {
  x: number;
  y: number;
  k: number;
  color: string;
}

/** Field lines traced through every line-field source together, plus a cached layer of their strokes. */
export class FieldCache {
  private key = '';
  lines: FieldLine[] = [];
  pts: FieldSource[] = [];
  private layer: HTMLCanvasElement | null = null;
  private layerKey = '';

  reset() {
    this.key = '';
    this.layerKey = '';
    this.lines = [];
  }

  update(e: Env, sources: CompiledObject[]) {
    const pts = this.pts;
    pts.length = sources.length;
    let key = '';
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i]!;
      const x = s.f.sx!(e.scope);
      const y = s.f.sy!(e.scope);
      const k = Math.max(0, s.f.strength!(e.scope));
      const color = colorOf(s.obj);
      const p = pts[i];
      if (p) {
        p.x = x;
        p.y = y;
        p.k = k;
        p.color = color;
      } else pts[i] = { x, y, k, color };
      key += `${x.toFixed(1)},${y.toFixed(1)},${k.toFixed(2)},${color}|`;
    }
    if (key !== this.key) {
      this.key = key;
      this.trace();
    }
  }

  private trace() {
    const pts = this.pts;
    const lines: FieldLine[] = [];
    let ex = 0;
    let ey = 0;
    const E = (x: number, y: number) => {
      ex = 0;
      ey = 0;
      for (const p of pts) {
        const dx = x - p.x;
        const dy = y - p.y;
        const r2 = dx * dx + dy * dy + 0.5;
        const m = (p.k + 0.05) / (r2 * Math.sqrt(r2));
        ex += dx * m;
        ey += dy * m;
      }
    };
    const ds = 0.6;
    pts.forEach((p, src) => {
      const n = Math.round(10 + 14 * clamp(p.k, 0, 1.5));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + 0.13;
        let x = p.x + Math.cos(a) * 1.6;
        let y = p.y + Math.sin(a) * 1.6;
        const buf: number[] = [x, y];
        const sb: number[] = [0];
        let total = 0;
        for (let s = 0; s < 320; s++) {
          E(x, y);
          const m1 = Math.hypot(ex, ey) || 1;
          const mx = x + (ex / m1) * ds * 0.5;
          const my = y + (ey / m1) * ds * 0.5;
          E(mx, my);
          const m2 = Math.hypot(ex, ey) || 1;
          x += (ex / m2) * ds;
          y += (ey / m2) * ds;
          total += ds;
          buf.push(x, y);
          sb.push(total);
          if (x < -6 || x > SCENE_W + 6 || y < -6 || y > SCENE_H + 6) break;
          if (pts.some((q) => q !== p && (x - q.x) ** 2 + (y - q.y) ** 2 < 2)) break;
        }
        lines.push({ p: new Float32Array(buf), s: new Float32Array(sb), n: sb.length, total, src });
      }
    });
    this.lines = lines;
    this.layerKey = '';
  }

  /** The stroked lines and arrowheads, painted once per trace, size and theme. */
  drawLayer(e: Env) {
    if (typeof document === 'undefined') return;
    const lk = `${this.key}|${e.w}x${e.h}@${e.dpr}|${e.dark}|${e.u}`;
    if (lk !== this.layerKey || !this.layer) {
      this.layerKey = lk;
      const c = this.layer ?? document.createElement('canvas');
      c.width = Math.max(1, Math.round(e.w * e.dpr));
      c.height = Math.max(1, Math.round(e.h * e.dpr));
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
        ctx.clearRect(0, 0, e.w, e.h);
        this.paint(ctx, e);
      }
      this.layer = c;
    }
    const prev = e.ctx.globalCompositeOperation;
    if (e.dark) e.ctx.globalCompositeOperation = 'lighter';
    e.ctx.drawImage(this.layer, 0, 0, e.w, e.h);
    e.ctx.globalCompositeOperation = prev;
  }

  private paint(ctx: Ctx, e: Env) {
    const { u } = e;
    const lw = Math.max(1, u * 0.13);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const ln of this.lines) {
      const p = this.pts[ln.src];
      if (!p || ln.n < 3) continue;
      const k = clamp(p.k, 0, 1.2);
      const col = e.dark ? mix(p.color, 0.12) : mix(p.color, -0.28);
      const a = (e.dark ? 0.5 : 0.6) * (0.55 + 0.45 * Math.min(1, k));
      const path = () => {
        const q = ln.p;
        ctx.beginPath();
        ctx.moveTo(X(e, q[0]!), Y(e, q[1]!));
        for (let j = 2; j < q.length - 2; j += 2) {
          const mx = (q[j]! + q[j + 2]!) / 2;
          const my = (q[j + 1]! + q[j + 3]!) / 2;
          ctx.quadraticCurveTo(X(e, q[j]!), Y(e, q[j + 1]!), X(e, mx), Y(e, my));
        }
        ctx.lineTo(X(e, q[q.length - 2]!), Y(e, q[q.length - 1]!));
      };
      if (e.dark) {
        path();
        ctx.strokeStyle = rgba(p.color, 0.07 * (0.5 + k));
        ctx.lineWidth = lw * 5;
        ctx.stroke();
      }
      path();
      ctx.globalAlpha = a;
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
      // Arrowheads along the line, pointing with the field.
      ctx.fillStyle = col;
      ctx.globalAlpha = Math.min(1, a + 0.25);
      const ah = Math.max(4.5, u * 0.95);
      for (let s = 9; s < ln.total - 4; s += 30) {
        const i = findSeg(ln, s);
        const q = ln.p;
        const tx = q[i * 2 + 2]! - q[i * 2]!;
        const ty = q[i * 2 + 3]! - q[i * 2 + 1]!;
        const tl = Math.hypot(tx, ty) || 1;
        const dx = tx / tl;
        const dy = ty / tl;
        const f = (s - ln.s[i]!) / Math.max(1e-6, ln.s[i + 1]! - ln.s[i]!);
        const px = X(e, q[i * 2]! + tx * f);
        const py = Y(e, q[i * 2 + 1]! + ty * f);
        if (px < -10 || px > e.w + 10 || py < -10 || py > e.h + 10) continue;
        ctx.beginPath();
        ctx.moveTo(px + dx * ah * 0.6, py + dy * ah * 0.6);
        ctx.lineTo(px - dx * ah * 0.4 - dy * ah * 0.42, py - dy * ah * 0.4 + dx * ah * 0.42);
        ctx.lineTo(px - dx * ah * 0.18, py - dy * ah * 0.18);
        ctx.lineTo(px - dx * ah * 0.4 + dy * ah * 0.42, py - dy * ah * 0.4 - dx * ah * 0.42);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  /** Small bright pulses travelling along each line: the direction of the field, alive. */
  drawFlow(e: Env, strength: number) {
    const { ctx, u, time } = e;
    for (let li = 0; li < this.lines.length; li++) {
      const ln = this.lines[li]!;
      const p = this.pts[ln.src];
      if (!p || ln.total < 2) continue;
      const dot = glintSprite(p.color, e.dark);
      if (!dot) return;
      const v = 4 + 7 * clamp(strength, 0, 1.2);
      const count = 1;
      for (let g = 0; g < count; g++) {
        const s = (((li * 7.31 + g * ln.total) / count + time * v) % ln.total + ln.total) % ln.total;
        const i = findSeg(ln, s);
        const q = ln.p;
        const f = (s - ln.s[i]!) / Math.max(1e-6, ln.s[i + 1]! - ln.s[i]!);
        const px = X(e, q[i * 2]! + (q[i * 2 + 2]! - q[i * 2]!) * f);
        const py = Y(e, q[i * 2 + 1]! + (q[i * 2 + 3]! - q[i * 2 + 1]!) * f);
        // Fade in from the source and out at the end.
        const fade = Math.min(1, s / 4, (ln.total - s) / 4);
        const size = u * (e.dark ? 1.7 : 0.95);
        const prev = ctx.globalAlpha;
        ctx.globalAlpha = prev * fade * (e.dark ? 0.55 : 0.6);
        ctx.drawImage(dot, px - size / 2, py - size / 2, size, size);
        ctx.globalAlpha = prev;
      }
    }
  }
}

function findSeg(ln: FieldLine, s: number): number {
  let lo = 0;
  let hi = ln.n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ln.s[mid]! <= s) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, Math.min(ln.n - 2, lo));
}

const glints = new Map<string, HTMLCanvasElement>();
function glintSprite(hex: string, dark: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${hex}|${dark}`;
  let c = glints.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 48;
  const x = c.getContext('2d');
  if (!x) return null;
  const g = x.createRadialGradient(24, 24, 0, 24, 24, 24);
  if (dark) {
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.15, mix(hex, 0.6, 0.9));
    g.addColorStop(0.45, rgba(hex, 0.25));
    g.addColorStop(1, rgba(hex, 0));
  } else {
    g.addColorStop(0, mix(hex, -0.35, 1));
    g.addColorStop(0.45, mix(hex, -0.2, 0.75));
    g.addColorStop(1, rgba(hex, 0));
  }
  x.fillStyle = g;
  x.fillRect(0, 0, 48, 48);
  glints.set(key, c);
  return c;
}

const heats = new Map<string, HTMLCanvasElement>();
function heatSprite(hex: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  let c = heats.get(hex);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  if (!x) return null;
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, mix(hex, 0.75, 1));
  g.addColorStop(0.12, mix(hex, 0.35, 0.95));
  g.addColorStop(0.35, rgba(hex, 0.6));
  g.addColorStop(0.65, rgba(hex, 0.2));
  g.addColorStop(1, rgba(hex, 0));
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  heats.set(hex, c);
  return c;
}

export function drawField(e: Env, co: CompiledObject, st: ObjState, cache: FieldCache, sources: CompiledObject[]) {
  const o = co.obj as Of<'field'>;
  const { ctx, scope, u, time } = e;
  const c = colorOf(o);
  const k = Math.max(0, co.f.strength!(scope));
  const sx = co.f.sx!(scope);
  const sy = co.f.sy!(scope);
  if (!st.sp) st.sp = [{ x: k, v: 0 }];
  spring(st.sp[0]!, k, e.dt, 10, 1);
  const ks = Math.max(0, st.sp[0]!.x);

  if (o.kind === 'heat') {
    const R = (10 + 38 * clamp(ks, 0, 1.5)) * u;
    const img = heatSprite(c);
    const prev = ctx.globalCompositeOperation;
    const pa = ctx.globalAlpha;
    if (e.dark) ctx.globalCompositeOperation = 'lighter';
    // A slow shimmer, like air over a hot plate.
    const breathe = 1 + 0.025 * Math.sin(time * 2.1);
    if (img) {
      ctx.globalAlpha = pa * clamp(0.3 + 0.55 * ks, 0, 0.9);
      ctx.drawImage(img, X(e, sx) - R * breathe, Y(e, sy) - R * breathe, R * 2 * breathe, R * 2 * breathe);
    }
    ctx.globalAlpha = pa;
    ctx.globalCompositeOperation = prev;
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const ph = (time * 0.22 + i / 4) % 1;
      ctx.beginPath();
      ctx.ellipse(X(e, sx), Y(e, sy), R * ph, R * ph * (0.96 + 0.04 * Math.sin(time * 2 + i)), 0, 0, TAU);
      ctx.strokeStyle = rgba(c, (e.dark ? 0.28 : 0.4) * (1 - ph) * clamp(ks + 0.2, 0, 1));
      ctx.stroke();
    }
    return;
  }

  if (o.kind === 'arrows') {
    const step = e.look.lite ? 7 : 5;
    const col = e.dark ? mix(c, 0.15) : mix(c, -0.2);
    ctx.fillStyle = col;
    const pa = ctx.globalAlpha;
    for (let gx = step / 2; gx < SCENE_W; gx += step) {
      for (let gy = step / 2; gy < SCENE_H; gy += step) {
        const dx = gx - sx;
        const dy = gy - sy;
        const d = Math.hypot(dx, dy);
        if (d < 3) continue;
        const m = clamp((ks * 120) / (d * d), 0, 1);
        if (m < 0.03) continue;
        const L = (1.2 + 2.8 * m) * u * (step / 5);
        const ax = dx / d;
        const ay = dy / d;
        const px = X(e, gx);
        const py = Y(e, gy);
        const pulse = 0.85 + 0.15 * Math.sin(time * 3 - d * 0.35);
        ctx.globalAlpha = pa * clamp(0.18 + 0.82 * m, 0, 1) * pulse;
        // A tapered shaft and a sharp head, as one filled shape.
        const t0 = Math.max(0.6, u * 0.08);
        const t1 = Math.max(1, u * 0.2) * (0.7 + 0.5 * m);
        const hw = L * 0.3;
        const hx = px + ax * L * 0.1;
        const hy = py + ay * L * 0.1;
        ctx.beginPath();
        ctx.moveTo(px - ax * L * 0.5 - ay * t0, py - ay * L * 0.5 + ax * t0);
        ctx.lineTo(hx - ay * t1, hy + ax * t1);
        ctx.lineTo(hx - ay * hw, hy + ax * hw);
        ctx.lineTo(px + ax * L * 0.5, py + ay * L * 0.5);
        ctx.lineTo(hx + ay * hw, hy - ax * hw);
        ctx.lineTo(hx + ay * t1, hy - ax * t1);
        ctx.lineTo(px - ax * L * 0.5 + ay * t0, py - ay * L * 0.5 - ax * t0);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.globalAlpha = pa;
    sourceGlow(e, sx, sy, c, ks);
    return;
  }

  // lines: trace once for all line sources, draw from the first one only.
  if (sources[0] !== co) return;
  cache.update(e, sources);
  cache.drawLayer(e);
  if (!e.look.lite || cache.lines.length < 30) cache.drawFlow(e, ks);
  for (const p of cache.pts) sourceGlow(e, p.x, p.y, p.color, p.k);
}

function sourceGlow(e: Env, x: number, y: number, c: string, k: number) {
  const { ctx, u } = e;
  const R = (2.2 + 2.8 * clamp(k, 0, 1.5)) * u;
  const prev = ctx.globalCompositeOperation;
  if (e.dark) ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(X(e, x), Y(e, y), 0, X(e, x), Y(e, y), R);
  g.addColorStop(0, e.dark ? 'rgba(255,255,255,0.9)' : mix(c, 0.5, 0.95));
  g.addColorStop(0.18, rgba(c, 0.6));
  g.addColorStop(0.5, rgba(c, 0.16));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(X(e, x) - R, Y(e, y) - R, R * 2, R * 2);
  ctx.globalCompositeOperation = prev;
}

// ---------- wave ----------
export function drawWave(e: Env, co: CompiledObject, st: ObjState, appear: number) {
  const o = co.obj as Of<'wave'>;
  const { ctx, scope, u, time } = e;
  const A = co.f.amplitude!(scope) * appear;
  const lambda = Math.max(0.5, Math.abs(co.f.wavelength!(scope)));
  const v = co.f.speed!(scope);
  const y0 = co.f.y!(scope);
  const c = colorOf(o);
  // About one sample per 3 CSS px on wide screens, 2 on phones: smooth with round joins, cheap to stroke.
  const step = e.look.lite ? 4 : e.w > 900 ? 3 : 2;
  const x0px = X(e, 0);
  const x1px = X(e, SCENE_W);
  const n = Math.max(2, Math.ceil((x1px - x0px) / step) + 1);
  if (!st.buf || st.buf.length < n * 2) st.buf = new Float32Array(n * 2 + 16);
  const pts = st.buf;
  for (let i = 0; i < n; i++) {
    const px = Math.min(x1px, x0px + i * step);
    const x = (px - e.ox) / u;
    pts[i * 2] = px;
    pts[i * 2 + 1] = Y(e, y0 + A * Math.sin(((x - v * time) / lambda) * TAU));
  }
  const path = (dx: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(pts[0]! + dx, pts[1]! + dy);
    for (let i = 1; i < n; i++) ctx.lineTo(pts[i * 2]! + dx, pts[i * 2 + 1]! + dy);
  };
  const ry = Y(e, y0);
  // Soft fill between the wave and its rest line.
  if (Math.abs(A) * u > 1.5) {
    path(0, 0);
    ctx.lineTo(x1px, ry);
    ctx.lineTo(x0px, ry);
    ctx.closePath();
    const top = Y(e, y0 - Math.abs(A) - 0.01);
    const bot = Y(e, y0 + Math.abs(A) + 0.01);
    const g = ctx.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, rgba(c, 0.14));
    g.addColorStop(0.5, rgba(c, 0.01));
    g.addColorStop(1, rgba(c, 0.14));
    ctx.fillStyle = g;
    ctx.fill();
  }
  // Rest line, once per axis even when several waves share it.
  const restKey = Math.round(ry);
  let drawn = false;
  for (let i = 0; i < e.restN; i++) if (e.restYs[i] === restKey) drawn = true;
  if (!drawn) {
    if (e.restN < e.restYs.length) e.restYs[e.restN++] = restKey;
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = e.dark ? 'rgba(255,255,255,0.13)' : 'rgba(20,30,50,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0px, restKey + 0.5);
    ctx.lineTo(x1px, restKey + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const lw = Math.max(2, u * 0.42);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (e.dark) {
    // Bloom without a blur filter: wide faint strokes under the string.
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    if (!e.look.lite) {
      path(0, 0);
      ctx.strokeStyle = rgba(c, 0.07);
      ctx.lineWidth = lw * 6;
      ctx.stroke();
    }
    path(0, 0);
    ctx.strokeStyle = rgba(c, 0.18);
    ctx.lineWidth = lw * 2.6;
    ctx.stroke();
    ctx.globalCompositeOperation = prev;
  } else {
    // A faint shadow close behind the string.
    path(u * 0.15, u * 0.45);
    ctx.strokeStyle = 'rgba(18,28,45,0.07)';
    ctx.lineWidth = lw * 1.6;
    ctx.stroke();
  }
  path(0, 0);
  ctx.strokeStyle = e.dark ? c : mix(c, -0.12);
  ctx.lineWidth = lw;
  ctx.stroke();
  path(0, -lw * 0.2);
  ctx.strokeStyle = mix(c, 0.6, e.dark ? 0.95 : 0.8);
  ctx.lineWidth = Math.max(0.8, lw * 0.3);
  ctx.stroke();
}

// ---------- particles ----------
const partSprites = new Map<string, HTMLCanvasElement>();
type PStyle = 'ball' | 'bubble' | 'glow';
/** Sprite where the particle itself has radius 28 of a 64 px tile (the glow halo spreads further). */
function particleSprite(hex: string, style: PStyle, dark: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${hex}|${style}|${dark}`;
  let c = partSprites.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  if (!x) return null;
  if (style === 'glow') {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    if (dark) {
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.16, mix(hex, 0.55, 1));
      g.addColorStop(0.32, rgba(hex, 0.45));
      g.addColorStop(1, rgba(hex, 0));
    } else {
      g.addColorStop(0, mix(hex, 0.2, 1));
      g.addColorStop(0.22, rgba(hex, 0.95));
      g.addColorStop(0.4, rgba(hex, 0.25));
      g.addColorStop(1, rgba(hex, 0));
    }
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
  } else if (style === 'bubble') {
    const body = x.createRadialGradient(32, 32, 0, 32, 32, 28);
    body.addColorStop(0, rgba(hex, 0.06));
    body.addColorStop(0.78, rgba(hex, 0.12));
    body.addColorStop(0.93, 'rgba(255,255,255,0.7)');
    body.addColorStop(1, mix(hex, -0.3, 0.35));
    x.fillStyle = body;
    x.beginPath();
    x.arc(32, 32, 28, 0, TAU);
    x.fill();
    const hl = x.createRadialGradient(22, 21, 0, 22, 21, 9);
    hl.addColorStop(0, 'rgba(255,255,255,0.95)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = hl;
    x.fillRect(10, 10, 24, 24);
    x.strokeStyle = 'rgba(255,255,255,0.45)';
    x.lineWidth = 2.5;
    x.beginPath();
    x.arc(32, 32, 20, 0.15 * Math.PI, 0.55 * Math.PI);
    x.stroke();
  } else {
    const b = x.createRadialGradient(24, 22, 1, 32, 32, 28);
    b.addColorStop(0, mix(hex, 0.75));
    b.addColorStop(0.4, mix(hex, 0.1));
    b.addColorStop(0.85, hex);
    b.addColorStop(1, mix(hex, -0.45));
    x.fillStyle = b;
    x.beginPath();
    x.arc(32, 32, 28, 0, TAU);
    x.fill();
    const hl = x.createRadialGradient(23, 21, 0, 23, 21, 8);
    hl.addColorStop(0, 'rgba(255,255,255,0.9)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = hl;
    x.fillRect(12, 10, 24, 24);
  }
  partSprites.set(key, c);
  return c;
}

export function drawParticles(e: Env, co: CompiledObject, st: ObjState) {
  const o = co.obj as Of<'particles'>;
  const { ctx, scope, u, dt } = e;
  const n = clamp(Math.round(o.count ?? 60), 1, 400);
  const rx = co.f.rx!(scope);
  const ry = co.f.ry!(scope);
  const rw = Math.max(1, co.f.rw!(scope));
  const rh = Math.max(1, co.f.rh!(scope));
  const speed = Math.max(0, co.f.speed!(scope));
  const spread = clamp(co.f.spread!(scope), 0, 1);
  const c = colorOf(o);
  // Left to the engine: bubbles under a liquid, a few glowing motes on a dark stage, otherwise shaded balls
  // (a dense crowd of glows would wash out into one bright cloud).
  const style: PStyle = o.style ?? (inLiquid(e, rx + rw / 2, ry + rh / 2) ? 'bubble' : e.dark && n <= 120 ? 'glow' : 'ball');
  if (!st.parts || st.parts.length !== n * 4) {
    const rnd = seeded(n * 31 + 7);
    st.parts = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      st.parts[i * 4] = rnd();
      st.parts[i * 4 + 1] = rnd();
      st.parts[i * 4 + 2] = rnd() * TAU;
      // Speeds spread like a gas: most near the mean, a few fast.
      st.parts[i * 4 + 3] = 0.45 + Math.pow(rnd(), 1.6) * 1.3;
    }
  }
  const P = st.parts;
  const rad = clamp(1.5 - n / 330, 0.45, 1.3) * u;
  const sprite = particleSprite(c, style, e.dark);
  const prev = ctx.globalCompositeOperation;
  if (style === 'glow' && e.dark) ctx.globalCompositeOperation = 'lighter';
  // Glow halos shrink as the crowd grows so they never merge into a cloud.
  const halo = clamp(6.5 - n / 40, 3, 6) * (e.look.lite ? 0.8 : 1);
  const size = style === 'glow' ? rad * halo : (rad * 2 * 64) / 56;
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    let a = P[j + 2]!;
    a += (Math.random() - 0.5) * spread * 18 * dt;
    const v = speed * P[j + 3]!;
    let x = P[j]! + (Math.cos(a) * v * dt) / rw;
    let y = P[j + 1]! + (Math.sin(a) * v * dt) / rh;
    if (x < 0) {
      x = -x;
      a = Math.PI - a;
    }
    if (x > 1) {
      x = 2 - x;
      a = Math.PI - a;
    }
    if (y < 0) {
      y = -y;
      a = -a;
    }
    if (y > 1) {
      y = 2 - y;
      a = -a;
    }
    P[j] = clamp(x, 0, 1);
    P[j + 1] = clamp(y, 0, 1);
    P[j + 2] = a;
    const px = X(e, rx + P[j]! * rw);
    const py = Y(e, ry + P[j + 1]! * rh);
    // Bubbles vary in size a little, like real ones.
    const s = style === 'bubble' ? size * (0.45 + 0.4 * (P[j + 3]! - 0.45)) : size;
    if (sprite) ctx.drawImage(sprite, px - s / 2, py - s / 2, s, s);
    else {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, TAU);
      ctx.fill();
    }
  }
  ctx.globalCompositeOperation = prev;
}

// ---------- liquid ----------
interface LiquidGeom {
  left: number;
  right: number;
  W: number;
  cx: number;
  floor: number;
  top: number;
  ry: number;
  surface: number;
  level: number;
  tilt: number;
}
const LG: LiquidGeom = { left: 0, right: 0, W: 0, cx: 0, floor: 0, top: 0, ry: 0, surface: 0, level: 0, tilt: 0 };

/** Scene-unit extents of a liquid (left, right, surface) for this frame, from its target level. */
export function liquidExtent(co: CompiledObject, scope: Scope, out: Float32Array, at: number) {
  const level = clamp(co.f.level!(scope), 0, 1);
  const x = co.f.x!(scope);
  const w = Math.max(2, Math.abs(co.f.w!(scope)));
  const floor = SCENE_H - 0.6;
  const top = SCENE_H * 0.08;
  out[at] = x;
  out[at + 1] = x + w;
  out[at + 2] = floor - level * (floor - top) * 0.995;
}

function liquidGeom(e: Env, co: CompiledObject, st: ObjState, advance: boolean): LiquidGeom {
  const { scope, u } = e;
  const target = clamp(co.f.level!(scope), 0, 1);
  if (!st.sp) st.sp = [{ x: target, v: 0 }];
  const lv = st.sp[0]!;
  if (advance) spring(lv, target, e.dt, 7, 0.55);
  const level = clamp(lv.x, 0, 1);
  const xs = co.f.x!(scope);
  const ws = Math.max(2, Math.abs(co.f.w!(scope)));
  LG.left = X(e, xs);
  LG.right = X(e, xs + ws);
  LG.W = LG.right - LG.left;
  LG.cx = (LG.left + LG.right) / 2;
  LG.floor = Y(e, SCENE_H) - u * 0.6;
  LG.top = Y(e, SCENE_H * 0.08);
  // Seen from a little above: the rim and the surface are thin ellipses.
  LG.ry = clamp(LG.W * 0.045, 2, u * 1.5);
  LG.surface = LG.floor - LG.ry - level * (LG.floor - LG.ry - LG.top) * 0.995;
  LG.level = level;
  LG.tilt = clamp(lv.v * 0.35, -0.07, 0.07);
  return LG;
}

function beakerPath(ctx: Ctx, g: LiquidGeom, inset: number) {
  const l = g.left + inset;
  const r = g.right - inset;
  ctx.beginPath();
  ctx.moveTo(l, g.top);
  ctx.lineTo(l, g.floor - g.ry);
  ctx.ellipse(g.cx, g.floor - g.ry, (r - l) / 2, Math.max(0.5, g.ry - inset * 0.5), 0, Math.PI, 0, true);
  ctx.lineTo(r, g.top);
}

function liquidBodyPath(ctx: Ctx, g: LiquidGeom, inset: number) {
  const rx = g.W / 2 - inset;
  ctx.beginPath();
  ctx.moveTo(g.cx - rx * Math.cos(g.tilt), g.surface - rx * Math.sin(g.tilt));
  ctx.ellipse(g.cx, g.surface, rx, g.ry, g.tilt, Math.PI, 0, true);
  ctx.lineTo(g.right - inset, g.floor + 2);
  ctx.lineTo(g.left + inset, g.floor + 2);
  ctx.closePath();
}

/** Offscreen copies of a still liquid (back and front), redrawn only when it moves or the view changes. */
interface LiquidCache {
  back: HTMLCanvasElement;
  front: HTMLCanvasElement;
  key: Float64Array;
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
const liquidCaches = new WeakMap<ObjState, LiquidCache>();
const LK = new Float64Array(10);

/** Paint liquid via its cache when it is still; returns false when it should be painted directly. */
function cachedLiquid(e: Env, st: ObjState, g: LiquidGeom, c: string, front: boolean): boolean {
  if (typeof document === 'undefined') return false;
  const lv = st.sp?.[0];
  if (!lv || Math.abs(lv.v) > 1e-4) return false;
  const { u } = e;
  const x = Math.floor(g.left - g.W * 0.3 - u * 2);
  const y = Math.floor(g.top - g.ry - 4);
  const w = Math.ceil(g.W * 1.6 + u * 4);
  const h = Math.ceil(g.floor - g.top + g.ry * 3 + u * 2 + 4);
  LK[0] = g.left;
  LK[1] = g.right;
  LK[2] = g.top;
  LK[3] = g.floor;
  LK[4] = Math.round(g.surface * 2) / 2;
  LK[5] = g.tilt;
  LK[6] = e.dark ? 1 : 0;
  LK[7] = e.dpr;
  LK[8] = e.floor ? 1 : 0;
  LK[9] = u;
  let lc = liquidCaches.get(st);
  let fresh = !lc || lc.color !== c;
  if (lc && !fresh) for (let i = 0; i < LK.length; i++) if (lc.key[i] !== LK[i]) fresh = true;
  if (!lc || fresh) {
    lc ??= { back: document.createElement('canvas'), front: document.createElement('canvas'), key: new Float64Array(10), color: c, x, y, w, h };
    lc.key.set(LK);
    lc.color = c;
    lc.x = x;
    lc.y = y;
    lc.w = w;
    lc.h = h;
    for (const [cv, paint] of [
      [lc.back, paintLiquidBack],
      [lc.front, paintLiquidFront],
    ] as const) {
      cv.width = Math.max(1, Math.ceil(w * e.dpr));
      cv.height = Math.max(1, Math.ceil(h * e.dpr));
      const cx = cv.getContext('2d');
      if (!cx) return false;
      cx.setTransform(e.dpr, 0, 0, e.dpr, -x * e.dpr, -y * e.dpr);
      paint(cx, e, g, c);
    }
    liquidCaches.set(st, lc);
  }
  e.ctx.drawImage(front ? lc.front : lc.back, lc.x, lc.y, lc.w, lc.h);
  return true;
}

export function drawLiquid(e: Env, co: CompiledObject, st: ObjState) {
  const o = co.obj as Of<'liquid'>;
  const c = colorOf(o);
  const g = liquidGeom(e, co, st, true);
  if (!cachedLiquid(e, st, g, c, false)) paintLiquidBack(e.ctx, e, g, c);
  liquidBubbles(e, st, g);
}

/** Drawn after every other object: the front glass, so what stands inside the beaker looks submerged. */
export function drawLiquidFront(e: Env, co: CompiledObject, st: ObjState) {
  const o = co.obj as Of<'liquid'>;
  const c = colorOf(o);
  const g = liquidGeom(e, co, st, false);
  if (!cachedLiquid(e, st, g, c, true)) paintLiquidFront(e.ctx, e, g, c);
}

/** Rising bubbles (a fixed pool, no allocation per frame). */
function liquidBubbles(e: Env, st: ObjState, g: LiquidGeom) {
  if (e.look.lite || g.level <= 0.04) return;
  const { ctx, u, dt } = e;
  const wall = Math.max(1.5, u * 0.26);
  const B = (st.bubbles ??= new Float32Array(10 * 5));
  const depth = g.floor - g.surface - g.ry;
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 10; i++) {
    const j = i * 5;
    if (!B[j]) {
      if (Math.random() < dt * 0.35) {
        B[j] = 1;
        B[j + 1] = 0.08 + Math.random() * 0.84;
        B[j + 2] = g.ry;
        B[j + 3] = (0.18 + Math.random() * 0.3) * u;
        B[j + 4] = (3 + Math.random() * 4) * u;
      }
      continue;
    }
    B[j + 2] = B[j + 2]! + B[j + 4]! * dt;
    if (B[j + 2]! > depth) {
      B[j] = 0;
      continue;
    }
    const r = B[j + 3]!;
    const bx = g.left + wall + r + B[j + 1]! * (g.W - wall * 2 - r * 2) + Math.sin(B[j + 2]! * 0.09 + i) * 1.5;
    const by = g.floor - B[j + 2]!;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, TAU);
    ctx.lineWidth = Math.max(0.7, r * 0.3);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(bx - r * 0.45, by - r * 0.5, Math.max(0.8, r * 0.35), Math.max(0.8, r * 0.35));
  }
}

function paintLiquidBack(ctx: Ctx, e: Env, g: LiquidGeom, c: string) {
  const { u } = e;
  const wall = Math.max(1.5, u * 0.26);
  const edge = e.dark ? 'rgba(215,232,255,0.55)' : 'rgba(80,98,125,0.6)';
  const pa = ctx.globalAlpha;
  ctx.save();

  // On the bench: a contact shadow, and light focused through the liquid onto the worktop.
  if (e.floor) {
    const disc = shadowSprite();
    if (disc) {
      ctx.globalAlpha = pa * (e.dark ? 0.6 : 0.3);
      const sw = g.W * 0.64;
      ctx.drawImage(disc, g.cx + u * 0.5 - sw, g.floor - g.ry * 1.6, sw * 2, g.ry * 3.2 + u * 0.6);
      ctx.globalAlpha = pa;
    }
    if (g.level > 0.05) {
      const prev = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';
      const kx = g.cx + g.W * 0.16;
      const ky = g.floor - g.ry * 0.3;
      const kr = g.W * 0.3;
      const cg = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr);
      cg.addColorStop(0, mix(c, 0.6, e.dark ? 0.32 : 0.38));
      cg.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = cg;
      ctx.save();
      ctx.translate(kx, ky);
      ctx.scale(1, Math.max(0.12, (g.ry * 1.2) / kr));
      ctx.translate(-kx, -ky);
      ctx.fillRect(kx - kr, ky - kr, kr * 2, kr * 2);
      ctx.restore();
      ctx.globalCompositeOperation = prev;
    }
  }

  // Glass back wall and the far edge of the rim.
  beakerPath(ctx, g, 0);
  ctx.closePath();
  ctx.fillStyle = e.dark ? 'rgba(190,215,255,0.045)' : 'rgba(255,255,255,0.32)';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(g.cx, g.top, g.W / 2, g.ry, 0, Math.PI, TAU);
  ctx.strokeStyle = e.dark ? 'rgba(215,232,255,0.22)' : 'rgba(80,98,125,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();

  if (g.level > 0.002) {
    ctx.save();
    beakerPath(ctx, g, wall * 0.6);
    ctx.closePath();
    ctx.clip();
    // Depth tint: thicker liquid is darker and more saturated (Beer-Lambert).
    liquidBodyPath(ctx, g, wall * 0.6);
    const dg = ctx.createLinearGradient(0, g.surface, 0, g.floor);
    dg.addColorStop(0, mix(c, 0.22, 0.7));
    dg.addColorStop(0.3, rgba(c, 0.84));
    dg.addColorStop(1, mix(c, -0.42, 0.95));
    ctx.fillStyle = dg;
    ctx.fill();
    // Cylinder: darker toward the walls, a refracted bright band on the lit side.
    const hg = ctx.createLinearGradient(g.left, 0, g.right, 0);
    hg.addColorStop(0, 'rgba(0,0,0,0.24)');
    hg.addColorStop(0.08, 'rgba(0,0,0,0.04)');
    hg.addColorStop(0.2, 'rgba(255,255,255,0.16)');
    hg.addColorStop(0.3, 'rgba(255,255,255,0)');
    hg.addColorStop(0.82, 'rgba(0,0,0,0)');
    hg.addColorStop(1, 'rgba(0,0,0,0.26)');
    ctx.fillStyle = hg;
    ctx.fill();
    // The surface, seen from slightly above, and the meniscus where it climbs the glass.
    const rx = g.W / 2 - wall * 0.6;
    ctx.beginPath();
    ctx.ellipse(g.cx, g.surface, rx, g.ry, g.tilt, 0, TAU);
    const sg = ctx.createLinearGradient(g.left, g.surface - g.ry, g.right, g.surface + g.ry);
    sg.addColorStop(0, mix(c, 0.55, 0.8));
    sg.addColorStop(0.45, mix(c, 0.28, 0.7));
    sg.addColorStop(1, mix(c, -0.1, 0.75));
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.strokeStyle = mix(c, 0.75, 0.75);
    ctx.lineWidth = Math.max(1, u * 0.14);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(g.cx, g.surface + Math.max(1.2, u * 0.18), rx, g.ry, g.tilt, 0.08 * Math.PI, 0.92 * Math.PI);
    ctx.strokeStyle = mix(c, -0.5, 0.45);
    ctx.lineWidth = Math.max(1, u * 0.12);
    ctx.stroke();
    ctx.restore();
  }

  // Glass walls: thick at the edges where you look through more glass.
  beakerPath(ctx, g, 0);
  const wg = ctx.createLinearGradient(g.left, 0, g.right, 0);
  wg.addColorStop(0, edge);
  wg.addColorStop(0.06, e.dark ? 'rgba(215,232,255,0.16)' : 'rgba(110,128,155,0.22)');
  wg.addColorStop(0.94, e.dark ? 'rgba(215,232,255,0.16)' : 'rgba(110,128,155,0.22)');
  wg.addColorStop(1, edge);
  ctx.strokeStyle = wg;
  ctx.lineWidth = wall;
  ctx.stroke();
  // Graduations on the face.
  ctx.strokeStyle = e.dark ? 'rgba(225,238,255,0.5)' : 'rgba(40,55,80,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const span = g.floor - g.ry - g.top;
  for (let i = 1; i < 10; i++) {
    const y = Math.round(g.floor - g.ry - (i / 10) * span * 0.995) + 0.5;
    if (y < g.top + g.ry * 2) break;
    const L = i % 5 === 0 ? g.W * 0.18 : g.W * 0.08;
    ctx.moveTo(g.right - wall - L, y);
    ctx.lineTo(g.right - wall - 1, y);
  }
  ctx.stroke();
  ctx.restore();
}

function paintLiquidFront(ctx: Ctx, e: Env, g: LiquidGeom, c: string) {
  const { u } = e;
  const wall = Math.max(1.5, u * 0.26);
  ctx.save();
  beakerPath(ctx, g, 0);
  ctx.closePath();
  ctx.clip();
  if (g.level > 0.002) {
    liquidBodyPath(ctx, g, wall * 0.6);
    ctx.fillStyle = rgba(c, 0.13);
    ctx.fill();
  }
  // Reflections on the near glass: a broad soft band and a thin bright one.
  const h = g.floor - g.top;
  const band = ctx.createLinearGradient(g.left + g.W * 0.05, 0, g.left + g.W * 0.16, 0);
  band.addColorStop(0, 'rgba(255,255,255,0)');
  band.addColorStop(0.5, `rgba(255,255,255,${e.dark ? 0.12 : 0.3})`);
  band.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = band;
  ctx.fillRect(g.left + g.W * 0.05, g.top + u, g.W * 0.11, h - u * 2.5);
  const thin = ctx.createLinearGradient(0, g.top + u * 2, 0, g.top + u * 2 + h * 0.55);
  thin.addColorStop(0, 'rgba(255,255,255,0)');
  thin.addColorStop(0.3, `rgba(255,255,255,${e.dark ? 0.16 : 0.32})`);
  thin.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = thin;
  ctx.fillRect(g.right - g.W * 0.1, g.top + u * 2, Math.max(1, g.W * 0.012), h * 0.55);
  ctx.restore();
  // Rim: the near lip, in front of everything inside.
  ctx.beginPath();
  ctx.ellipse(g.cx, g.top, g.W / 2, g.ry, 0, 0, Math.PI);
  ctx.strokeStyle = e.dark ? 'rgba(225,238,255,0.65)' : 'rgba(70,88,115,0.6)';
  ctx.lineWidth = Math.max(1.5, u * 0.3);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(g.cx, g.top + 1, g.W / 2 - 1, g.ry, 0, 0.1 * Math.PI, 0.45 * Math.PI);
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

// ---------- gauge ----------
const faces = new Map<string, { face: HTMLCanvasElement; glass: HTMLCanvasElement }>();

function gaugeArt(R: number, min: number, max: number, dark: boolean, dpr: number, font: string) {
  const key = `${R.toFixed(1)}|${min}|${max}|${dark}|${dpr}|${font}`;
  const hit = faces.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return null;
  const S = R * 2.7;
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = c.height = Math.max(1, Math.ceil(S * dpr));
    const x = c.getContext('2d');
    x?.setTransform(dpr, 0, 0, dpr, 0, 0);
    return [c, x] as const;
  };
  const [face, f] = mk();
  const [glass, gl] = mk();
  if (!f || !gl) return null;
  const cx = S / 2;
  const cy = S / 2;
  const a0 = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  const ang = (k: number) => a0 + sweep * k;
  const ink = dark ? 'rgba(232,236,242,0.92)' : 'rgba(20,24,32,0.88)';

  // Drop shadow.
  f.save();
  f.shadowColor = dark ? 'rgba(0,0,0,0.6)' : 'rgba(18,28,45,0.28)';
  f.shadowBlur = R * 0.22 * dpr;
  f.shadowOffsetY = R * 0.07 * dpr;
  f.fillStyle = dark ? '#2a2c31' : '#d9dde3';
  f.beginPath();
  f.arc(cx, cy, R * 1.1, 0, TAU);
  f.fill();
  f.restore();
  // Machined bezel.
  let bz: CanvasGradient;
  const anyF = f as unknown as { createConicGradient?: (a: number, x: number, y: number) => CanvasGradient };
  if (typeof anyF.createConicGradient === 'function') {
    bz = anyF.createConicGradient(-Math.PI / 4, cx, cy);
    const hi = dark ? '#8a8f99' : '#ffffff';
    const lo = dark ? '#2b2e34' : '#9aa2ad';
    const md = dark ? '#555a63' : '#d3d8de';
    bz.addColorStop(0, hi);
    bz.addColorStop(0.18, md);
    bz.addColorStop(0.35, lo);
    bz.addColorStop(0.5, md);
    bz.addColorStop(0.62, hi);
    bz.addColorStop(0.8, lo);
    bz.addColorStop(1, hi);
  } else {
    bz = f.createLinearGradient(cx, cy - R, cx, cy + R);
    bz.addColorStop(0, dark ? '#7a808a' : '#ffffff');
    bz.addColorStop(1, dark ? '#24272c' : '#a7afb9');
  }
  f.fillStyle = bz;
  f.beginPath();
  f.arc(cx, cy, R * 1.1, 0, TAU);
  f.fill();
  f.strokeStyle = dark ? 'rgba(0,0,0,0.6)' : 'rgba(60,72,90,0.35)';
  f.lineWidth = 1;
  f.stroke();
  // Recessed face.
  f.beginPath();
  f.arc(cx, cy, R * 1.0, 0, TAU);
  f.fillStyle = dark ? '#0d0e10' : '#8d95a0';
  f.fill();
  const fg = f.createRadialGradient(cx, cy - R * 0.35, R * 0.1, cx, cy, R);
  fg.addColorStop(0, dark ? '#24262b' : '#ffffff');
  fg.addColorStop(1, dark ? '#141518' : '#eef0f3');
  f.fillStyle = fg;
  f.beginPath();
  f.arc(cx, cy, R * 0.975, 0, TAU);
  f.fill();
  // Inner shadow at the top where the bezel overhangs.
  f.save();
  f.beginPath();
  f.arc(cx, cy, R * 0.975, 0, TAU);
  f.clip();
  const isg = f.createLinearGradient(cx, cy - R, cx, cy - R * 0.75);
  isg.addColorStop(0, dark ? 'rgba(0,0,0,0.55)' : 'rgba(30,40,60,0.18)');
  isg.addColorStop(1, 'rgba(0,0,0,0)');
  f.fillStyle = isg;
  f.fillRect(cx - R, cy - R, R * 2, R * 0.3);
  f.restore();
  // Track.
  f.lineCap = 'round';
  f.lineWidth = R * 0.06;
  f.strokeStyle = dark ? 'rgba(255,255,255,0.07)' : 'rgba(20,30,50,0.07)';
  f.beginPath();
  f.arc(cx, cy, R * 0.8, ang(0), ang(1));
  f.stroke();
  // Ticks and tabular numerals.
  const stepV = niceStep(max - min, 4);
  const minor = stepV / 5;
  const first = Math.ceil(min / minor - 1e-9) * minor;
  const numbers = R >= 44;
  f.font = `500 ${Math.max(8, R * 0.11)}px ${font}`;
  f.textBaseline = 'middle';
  f.fillStyle = ink;
  f.strokeStyle = ink;
  for (let v = first, n = 0; v <= max + 1e-9 && n < 100; v += minor, n++) {
    const k = (v - min) / (max - min);
    const major = Math.abs(v / stepV - Math.round(v / stepV)) < 1e-6;
    const a = ang(k);
    const r1 = R * 0.92;
    const r2 = major ? R * 0.8 : R * 0.86;
    f.lineWidth = major ? Math.max(1.2, R * 0.024) : Math.max(0.7, R * 0.011);
    f.globalAlpha = major ? 1 : 0.5;
    f.beginPath();
    f.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    f.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    f.stroke();
    if (major && numbers && k > 0.02 && k < 0.98) {
      const s = dialText(Math.round(v / stepV) * stepV, stepV < 1 ? (stepV < 0.1 ? 2 : 1) : 0);
      fillTabular(f, s, cx + Math.cos(a) * R * 0.64, cy + Math.sin(a) * R * 0.64, 'center');
    }
  }
  f.globalAlpha = 1;
  // Readout window.
  const ww = R * 0.82;
  const wh = R * 0.3;
  const wx = cx - ww / 2;
  const wy = cy + R * 0.5 - wh / 2;
  f.beginPath();
  f.roundRect?.(wx, wy, ww, wh, wh * 0.28);
  if (!f.roundRect) f.rect(wx, wy, ww, wh);
  f.fillStyle = dark ? '#0b0c0e' : '#e3e6eb';
  f.fill();
  f.save();
  f.clip();
  const wsh = f.createLinearGradient(0, wy, 0, wy + wh * 0.4);
  wsh.addColorStop(0, dark ? 'rgba(0,0,0,0.7)' : 'rgba(20,30,50,0.16)');
  wsh.addColorStop(1, 'rgba(0,0,0,0)');
  f.fillStyle = wsh;
  f.fillRect(wx, wy, ww, wh);
  f.restore();
  f.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.9)';
  f.lineWidth = 1;
  f.beginPath();
  f.moveTo(wx + wh * 0.28, wy + wh + 0.5);
  f.lineTo(wx + ww - wh * 0.28, wy + wh + 0.5);
  f.stroke();

  // Glass: a curved glare and a bright edge, drawn over the needle.
  gl.save();
  gl.beginPath();
  gl.arc(cx, cy, R * 0.975, 0, TAU);
  gl.clip();
  const gg = gl.createLinearGradient(cx - R * 0.6, cy - R, cx + R * 0.3, cy + R * 0.1);
  gg.addColorStop(0, `rgba(255,255,255,${dark ? 0.12 : 0.4})`);
  gg.addColorStop(1, 'rgba(255,255,255,0)');
  gl.fillStyle = gg;
  gl.beginPath();
  gl.ellipse(cx - R * 0.15, cy - R * 0.5, R * 1.0, R * 0.62, -0.35, 0, TAU);
  gl.fill();
  gl.restore();
  gl.beginPath();
  gl.arc(cx, cy, R * 0.96, Math.PI * 1.05, Math.PI * 1.45);
  gl.strokeStyle = `rgba(255,255,255,${dark ? 0.25 : 0.7})`;
  gl.lineWidth = Math.max(1, R * 0.02);
  gl.lineCap = 'round';
  gl.stroke();

  const art = { face, glass };
  faces.set(key, art);
  if (faces.size > 24) {
    const oldest = faces.keys().next().value;
    if (oldest !== undefined) faces.delete(oldest);
  }
  return art;
}

export function drawGauge(e: Env, co: CompiledObject, st: ObjState, appear: number) {
  const o = co.obj as Of<'gauge'>;
  const { ctx, scope, u, dt } = e;
  const min = Number.isFinite(o.min) ? o.min : 0;
  const max = Number.isFinite(o.max) && o.max !== min ? o.max : min + 1;
  const value = co.f.value!(scope);
  const frac = clamp((value - min) / (max - min), -0.03, 1.03);
  if (!st.sp) st.sp = [{ x: 0, v: 0 }];
  // A real needle: slightly underdamped so it settles with a small overshoot.
  spring(st.sp[0]!, frac * appear, dt, 14, 0.5);
  const f = st.sp[0]!.x;
  const R = 8 * u;
  const S = R * 2.7;
  // The face is drawn 1:1 on the device pixel grid (no resampling), so its numerals stay sharp at any pixel ratio.
  const fx = snap(e, X(e, co.f.x!(scope)) - S / 2);
  const fy = snap(e, Y(e, co.f.y!(scope)) - S / 2);
  const cx = fx + S / 2;
  const cy = fy + S / 2;
  const a0 = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  const ang = (k: number) => a0 + sweep * k;
  const art = gaugeArt(R, min, max, e.dark, e.dpr, e.look.font);
  const AS = art ? art.face.width / e.dpr : S;
  if (art) ctx.drawImage(art.face, fx, fy, AS, AS);

  const accent = e.dark ? '#5aa9ff' : '#0a5ad4';
  ctx.lineCap = 'round';
  const fk = clamp(f, 0, 1);
  if (fk > 0.001) {
    if (e.dark) {
      const prev = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = rgba(accent, 0.18);
      ctx.lineWidth = R * 0.16;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.8, ang(0), ang(fk));
      ctx.stroke();
      ctx.globalCompositeOperation = prev;
    }
    const ag = ctx.createLinearGradient(cx - R, cy + R, cx + R, cy - R);
    ag.addColorStop(0, mix(accent, -0.15));
    ag.addColorStop(1, mix(accent, 0.25));
    ctx.strokeStyle = ag;
    ctx.lineWidth = R * 0.06;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.8, ang(0), ang(fk));
    ctx.stroke();
  }

  // Value in the readout window, tabular so it never jitters.
  const stepV = niceStep(max - min, 4);
  const digits = o.digits ?? co.digits ?? Math.max(0, Math.min(3, 1 - Math.floor(Math.log10(stepV))));
  const ink = e.dark ? 'rgba(236,240,246,0.95)' : 'rgba(16,20,28,0.9)';
  const readout = dialText(value, digits);
  // Long values shrink to fit the readout window (tabular digits are about 0.6 em wide), never over the numerals.
  const fs = Math.round(Math.max(7, Math.min(R * 0.19, (R * 0.74) / (Math.max(1, readout.length) * 0.6))) * 2) / 2;
  if (st.gfK !== fs || st.gfF !== e.look.font) {
    st.gfK = fs;
    st.gfF = e.look.font;
    st.gf = `650 ${fs}px ${e.look.font}`;
  }
  ctx.font = st.gf!;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  fillTabular(ctx, readout, cx, snap(e, cy + R * 0.505), 'center');

  let bottom = cy + R * 1.15;
  if (o.label) {
    const ls = Math.round(clamp(R * 0.15, 9, 16));
    const font = `600 ${ls}px ${e.look.font}`;
    if (st.labelText !== o.label || st.labelFont !== font) {
      ctx.font = font;
      st.labelText = o.label;
      st.labelFont = font;
      st.labelW = ctx.measureText(o.label).width;
    }
    const tw = st.labelW ?? 0;
    const lx = clamp(cx, e.ox + tw / 2 + 4, e.ox + SCENE_W * u - tw / 2 - 4);
    const ly = Math.min(cy + R * 1.1 + ls * 1.05, e.oy + SCENE_H * u - ls * 0.7);
    textFont(ctx, o.label, snap(e, lx), snap(e, ly), st.labelFont, e.dark ? 'rgba(225,230,240,0.85)' : 'rgba(28,34,46,0.8)');
    bottom = Math.max(bottom, ly + ls * 0.7);
  }
  // Face, readout and label: body labels keep off all of it.
  e.labels.addBox(cx - R * 1.15, cy - R * 1.15, cx + R * 1.15, bottom, true);

  // Needle: shadow, blade with a lit and a shaded half, counterweight and a machined hub.
  const na = ang(f);
  const ca = Math.cos(na);
  const sa = Math.sin(na);
  const tip = R * 0.88;
  const tail = R * 0.16;
  const bw = R * 0.04;
  const blade = (ox: number, oy: number, side: number) => {
    ctx.beginPath();
    ctx.moveTo(cx + ox + ca * tip, cy + oy + sa * tip);
    ctx.lineTo(cx + ox - sa * bw * side - ca * tail, cy + oy + ca * bw * side - sa * tail);
    ctx.lineTo(cx + ox - ca * tail, cy + oy - sa * tail);
    ctx.closePath();
  };
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  blade(R * 0.02, R * 0.045, 1);
  ctx.fill();
  blade(R * 0.02, R * 0.045, -1);
  ctx.fill();
  ctx.fillStyle = '#ef5156';
  blade(0, 0, 1);
  ctx.fill();
  ctx.fillStyle = '#c4343a';
  blade(0, 0, -1);
  ctx.fill();
  const cap = ctx.createRadialGradient(cx - R * 0.03, cy - R * 0.03, 0, cx, cy, R * 0.1);
  cap.addColorStop(0, e.dark ? '#b4bac4' : '#ffffff');
  cap.addColorStop(0.6, e.dark ? '#5a606a' : '#b9c0ca');
  cap.addColorStop(1, e.dark ? '#25282d' : '#7d8693');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.095, 0, TAU);
  ctx.fill();
  if (art) ctx.drawImage(art.glass, fx, fy, AS, AS);
}

// ---------- trail ----------
const TRAIL_MAX = 200;
export function drawTrail(e: Env, co: CompiledObject, st: ObjState) {
  const o = co.obj as Of<'trail'>;
  const { ctx, scope, u, time } = e;
  const x = co.f.x!(scope);
  const y = co.f.y!(scope);
  const T = (st.trail ??= new Float32Array(TRAIL_MAX * 2));
  st.tHead ??= 0;
  st.tCount ??= 0;
  if (st.lastSample === undefined || time - st.lastSample >= 1 / 60 || e.dt === 0) {
    const li = (st.tHead - 1 + TRAIL_MAX) % TRAIL_MAX;
    if (st.tCount === 0 || T[li * 2] !== x || T[li * 2 + 1] !== y) {
      T[st.tHead * 2] = x;
      T[st.tHead * 2 + 1] = y;
      st.tHead = (st.tHead + 1) % TRAIL_MAX;
      st.tCount = Math.min(TRAIL_MAX, st.tCount + 1);
    }
    st.lastSample = time;
  }
  const n = st.tCount;
  if (n < 3) return;
  const start = (st.tHead - n + TRAIL_MAX) % TRAIL_MAX;
  const PX = (i: number) => X(e, T[((start + i) % TRAIL_MAX) * 2]!);
  const PY = (i: number) => Y(e, T[((start + i) % TRAIL_MAX) * 2 + 1]!);
  const c = colorOf(o);
  // A coarse copy of the path for label placement.
  for (let i = 0; i < n - 1; i += 8) {
    const j = Math.min(n - 1, i + 8);
    e.labels.addSegment(PX(i), PY(i), PX(j), PY(j), Math.max(2, u * 0.25));
  }
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  // Smooth (midpoint quadratic) curve in chunks, each a little wider and brighter toward the head.
  const strokeChunk = (a: number, b: number) => {
    ctx.beginPath();
    ctx.moveTo(a === 0 ? PX(0) : (PX(a - 1) + PX(a)) / 2, a === 0 ? PY(0) : (PY(a - 1) + PY(a)) / 2);
    for (let i = a; i <= b && i < n - 1; i++) ctx.quadraticCurveTo(PX(i), PY(i), (PX(i) + PX(i + 1)) / 2, (PY(i) + PY(i + 1)) / 2);
    if (b >= n - 2) ctx.lineTo(PX(n - 1), PY(n - 1));
    ctx.stroke();
  };
  /** Stroke the curve in `chunks` consecutive pieces that share endpoints but never overlap. */
  const pass = (chunks: number, style: (k: number) => void) => {
    const per = Math.max(1, Math.ceil((n - 1) / chunks));
    for (let a = 0; a < n - 1; a += per) {
      style(Math.min(1, (a + per) / (n - 1)));
      strokeChunk(a, Math.min(n - 2, a + per - 1));
    }
  };
  const prevOp = ctx.globalCompositeOperation;
  const pa = ctx.globalAlpha;
  if (e.dark && !e.look.lite) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = c;
    pass(12, (k) => {
      ctx.globalAlpha = pa * 0.12 * k;
      ctx.lineWidth = u * (0.3 + 0.9 * k);
    });
    ctx.globalCompositeOperation = prevOp;
  }
  ctx.strokeStyle = e.dark ? c : mix(c, -0.1);
  pass(e.look.lite ? 24 : 90, (k) => {
    ctx.globalAlpha = pa * Math.pow(k, 1.5) * 0.92;
    ctx.lineWidth = Math.max(1, u * (0.07 + 0.28 * k));
  });
  ctx.globalAlpha = pa;
  const hx = PX(n - 1);
  const hy = PY(n - 1);
  const dot = glintSprite(c, e.dark);
  if (dot) {
    const s = u * (e.dark ? 2.4 : 1.4);
    if (e.dark) ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(dot, hx - s / 2, hy - s / 2, s, s);
    ctx.globalCompositeOperation = prevOp;
  }
}

/** Where an object is centred this frame (scene units), for the appear animation. */
export function anchorOf(co: CompiledObject, scope: Scope, out: { x: number; y: number }) {
  const f = co.f;
  switch (co.obj.type) {
    case 'body':
    case 'gauge':
    case 'trail':
      out.x = f.x!(scope);
      out.y = f.y!(scope);
      break;
    case 'line':
      out.x = (f.x1!(scope) + f.x2!(scope)) / 2;
      out.y = (f.y1!(scope) + f.y2!(scope)) / 2;
      break;
    case 'field':
      out.x = f.sx!(scope);
      out.y = f.sy!(scope);
      break;
    case 'wave':
      out.x = SCENE_W / 2;
      out.y = f.y!(scope);
      break;
    case 'particles':
      out.x = f.rx!(scope) + f.rw!(scope) / 2;
      out.y = f.ry!(scope) + f.rh!(scope) / 2;
      break;
    case 'liquid':
      out.x = f.x!(scope) + Math.abs(f.w!(scope)) / 2;
      out.y = SCENE_H * 0.6;
      break;
  }
}
