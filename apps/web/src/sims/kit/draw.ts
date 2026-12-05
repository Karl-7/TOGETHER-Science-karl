// Shared drawing helpers so every lab shares one illustrated look: warm paper, soft shadows, crisp ink.
import { shade, withAlpha, type SimPalette } from './palette';

type Ctx = CanvasRenderingContext2D;

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Soft drop shadow for the next fill. Call noShadow() after. */
export function softShadow(ctx: Ctx, pal: SimPalette, blur = 12, offsetY = 4) {
  ctx.shadowColor = pal.shadow;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = offsetY;
}
export function noShadow(ctx: Ctx) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

/** Warm paper background with a faint square grid. */
export function drawPaper(ctx: Ctx, w: number, h: number, pal: SimPalette, grid = 24) {
  ctx.fillStyle = pal.paper;
  ctx.fillRect(0, 0, w, h);
  if (grid <= 0) return;
  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = (w % grid) / 2; x < w; x += grid) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, h);
  }
  for (let y = (h % grid) / 2; y < h; y += grid) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
  }
  ctx.stroke();
}

/** A glossy ball with a soft contact-free shadow. */
export function drawBall(ctx: Ctx, x: number, y: number, r: number, color: string, pal: SimPalette) {
  softShadow(ctx, pal, r * 0.9, r * 0.35);
  const g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.1, x, y, r);
  g.addColorStop(0, shade(color, 0.55));
  g.addColorStop(0.45, color);
  g.addColorStop(1, shade(color, -0.35));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  noShadow(ctx);
  ctx.strokeStyle = shade(color, -0.45, 0.5);
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Small elliptical floor shadow (for objects resting on a surface). */
export function floorShadow(ctx: Ctx, x: number, y: number, rx: number, ry: number, pal: SimPalette, strength = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
  g.addColorStop(0, withAlpha(pal.shadow, 0.9 * strength));
  g.addColorStop(1, withAlpha(pal.shadow, 0));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  ctx.translate(-x, -y);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export interface TextOpts {
  size?: number;
  weight?: number;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  tabular?: boolean;
}

export function text(ctx: Ctx, pal: SimPalette, s: string, x: number, y: number, o: TextOpts = {}) {
  ctx.font = `${o.weight ?? 500} ${o.size ?? 13}px ${pal.font}`;
  ctx.fillStyle = o.color ?? pal.ink2;
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = o.baseline ?? 'alphabetic';
  // fontVariantNumeric is not on canvas; lining digits from the UI face are close enough.
  ctx.fillText(s, x, y);
}

export interface RulerOpts {
  /** Length on screen in px. */
  length: number;
  /** Ruler thickness in px. */
  thickness?: number;
  /** Pixels per unit of the scale (for example per centimetre). */
  pxPerUnit: number;
  /** Label every `labelEvery` units. */
  labelEvery?: number;
  /** Minor tick every `minor` units. */
  minor?: number;
  /** Unit suffix on the last label, e.g. "cm". */
  unit?: string;
  vertical?: boolean;
  /** For vertical rulers: numbers grow downward (true) or upward (false). */
  down?: boolean;
  /** Value at the ruler's start. */
  start?: number;
}

/** A yellow wooden ruler with ticks and numbers, starting at (x, y) along +x (or +y when vertical). */
export function drawRuler(ctx: Ctx, pal: SimPalette, x: number, y: number, o: RulerOpts) {
  const t = o.thickness ?? 28;
  const minor = o.minor ?? 1;
  const labelEvery = o.labelEvery ?? 10;
  const start = o.start ?? 0;
  ctx.save();
  ctx.translate(x, y);
  if (o.vertical) {
    ctx.rotate(Math.PI / 2);
    if (o.down === false) {
      ctx.scale(-1, 1);
      ctx.translate(-o.length, 0);
    }
  }
  softShadow(ctx, pal, 6, 2);
  roundRect(ctx, 0, 0, o.length, t, 4);
  const g = ctx.createLinearGradient(0, 0, 0, t);
  g.addColorStop(0, shade(pal.ruler, 0.25));
  g.addColorStop(1, shade(pal.ruler, -0.08));
  ctx.fillStyle = g;
  ctx.fill();
  noShadow(ctx);
  ctx.strokeStyle = shade(pal.ruler, -0.35, 0.8);
  ctx.lineWidth = 1;
  ctx.stroke();

  const units = o.length / o.pxPerUnit;
  ctx.strokeStyle = pal.dark ? 'rgba(20,16,8,0.85)' : 'rgba(40,30,10,0.8)';
  ctx.beginPath();
  const n = Math.floor(units / minor + 1e-6);
  const fontSize = Math.max(10, Math.min(12, t * 0.42));
  for (let i = 0; i <= n; i++) {
    const v = i * minor;
    const px = Math.round(v * o.pxPerUnit) + 0.5;
    if (px > o.length - 1) break;
    const isLabel = Math.abs(v / labelEvery - Math.round(v / labelEvery)) < 1e-6;
    const isHalf = !isLabel && Math.abs((v * 2) / labelEvery - Math.round((v * 2) / labelEvery)) < 1e-6;
    const len = isLabel ? t * 0.46 : isHalf ? t * 0.32 : t * 0.2;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, len);
  }
  ctx.stroke();
  ctx.font = `600 ${fontSize}px ${pal.font}`;
  ctx.fillStyle = 'rgba(40,30,10,0.9)';
  ctx.textBaseline = 'alphabetic';
  for (let v = 0; v <= units + 1e-6; v += labelEvery) {
    const px = v * o.pxPerUnit;
    if (px > o.length - 6) break;
    const label = String(Math.round((start + v) * 100) / 100);
    ctx.save();
    ctx.translate(px, t - 5);
    if (o.vertical && o.down === false) ctx.scale(-1, 1);
    ctx.textAlign = v === 0 ? 'left' : 'center';
    ctx.fillText(label, v === 0 ? 3 : 0, 0);
    ctx.restore();
  }
  if (o.unit) {
    ctx.save();
    ctx.translate(o.length - 6, t - 5);
    if (o.vertical && o.down === false) ctx.scale(-1, 1);
    ctx.textAlign = o.vertical && o.down === false ? 'left' : 'right';
    ctx.font = `500 ${fontSize}px ${pal.font}`;
    ctx.fillText(o.unit, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** A metal rod with a subtle cylindrical highlight, from (x1,y1) to (x2,y2). */
export function drawRod(ctx: Ctx, pal: SimPalette, x1: number, y1: number, x2: number, y2: number, width: number) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.hypot(x2 - x1, y2 - y1);
  ctx.save();
  ctx.translate(x1, y1);
  ctx.rotate(ang);
  const g = ctx.createLinearGradient(0, -width / 2, 0, width / 2);
  g.addColorStop(0, shade(pal.metal, -0.2));
  g.addColorStop(0.35, shade(pal.metal, 0.45));
  g.addColorStop(1, shade(pal.metal, -0.35));
  ctx.fillStyle = g;
  roundRect(ctx, 0, -width / 2, len, width, width / 2);
  ctx.fill();
  ctx.restore();
}

/** Wooden board with grain lines, drawn in a local frame (0,0)-(w,h). */
export function drawWood(ctx: Ctx, pal: SimPalette, x: number, y: number, w: number, h: number, r = 4) {
  roundRect(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, shade(pal.wood, 0.18));
  g.addColorStop(1, shade(pal.wood, -0.12));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = withAlpha(pal.wood2, 0.35);
  ctx.lineWidth = 1;
  const lines = Math.max(2, Math.floor(h / 6));
  for (let i = 1; i < lines; i++) {
    const yy = y + (i * h) / lines;
    ctx.beginPath();
    ctx.moveTo(x, yy);
    for (let xx = x; xx <= x + w; xx += 24) ctx.lineTo(xx, yy + Math.sin(xx * 0.05 + i * 1.7) * 1.2);
    ctx.stroke();
  }
  ctx.restore();
  roundRect(ctx, x, y, w, h, r);
  ctx.strokeStyle = withAlpha(pal.wood2, 0.9);
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Ease helpers. */
export const ease = {
  outCubic: (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3),
  inOutSine: (t: number) => -(Math.cos(Math.PI * Math.min(1, Math.max(0, t))) - 1) / 2,
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const x = Math.min(1, Math.max(0, t));
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  },
};

/** Critically damped approach of `current` toward `target` (frame-rate independent). */
export function approach(current: number, target: number, dt: number, rate = 10): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

/** "Nice" axis ticks covering [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-6; v += step) out.push(Math.round(v / step) * step);
  return out;
}

/** Format a number with a fixed count of decimals, using a real minus sign. */
export function fmt(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '–';
  const s = v.toFixed(digits);
  return s.startsWith('-') && Number(s) !== 0 ? '−' + s.slice(1) : s.replace(/^-/, '');
}
