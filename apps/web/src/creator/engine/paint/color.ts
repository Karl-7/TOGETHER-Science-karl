// Colour and text helpers for the lab renderer. Parsed colours are cached, so per-frame calls stay cheap.

type RGB = readonly [number, number, number];
const parsed = new Map<string, RGB>();

/** Parse #rgb or #rrggbb (anything else reads as mid grey). Cached per string. */
export function rgbOf(hex: string): RGB {
  let v = parsed.get(hex);
  if (v) return v;
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h[0]! + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = /^[0-9a-fA-F]{6}/.test(h) ? parseInt(h.slice(0, 6), 16) : 0x808080;
  v = [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  if (parsed.size > 512) parsed.clear();
  parsed.set(hex, v);
  return v;
}

export const rgba = (hex: string, a: number) => {
  const [r, g, b] = rgbOf(hex);
  return `rgba(${r},${g},${b},${a})`;
};

/** Mix toward white (amt > 0) or black (amt < 0); amt in -1..1. */
export const mix = (hex: string, amt: number, a = 1) => {
  const [r, g, b] = rgbOf(hex);
  const t = amt >= 0 ? 255 : 0;
  const k = Math.abs(amt);
  const m = (v: number) => Math.round(v + (t - v) * k);
  return `rgba(${m(r)},${m(g)},${m(b)},${a})`;
};

/** Relative luminance 0..1 (sRGB weights, no gamma: good enough for picking text colour). */
export const luminance = (hex: string) => {
  const [r, g, b] = rgbOf(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

/** HSL saturation 0..1. */
export const saturation = (hex: string) => {
  const [r, g, b] = rgbOf(hex);
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const l = (mx + mn) / 2;
  if (mx === mn) return 0;
  return l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
};

export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
export const easeOut = (k: number) => 1 - Math.pow(1 - clamp(k, 0, 1), 3);

export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------- tabular numerals ----------
// Canvas has no font-variant-numeric, so digits are laid out in equal cells: a changing value never jitters.
const advance = new Map<string, number>();
function adv(ctx: CanvasRenderingContext2D, font: string, ch: string): number {
  const k = font + '\u0000' + ch;
  let v = advance.get(k);
  if (v === undefined) {
    v = ctx.measureText(ch).width;
    if (advance.size > 2000) advance.clear();
    advance.set(k, v);
  }
  return v;
}
const isDigit = (c: number) => c >= 48 && c <= 57;

/** Width of `s` with tabular digits in the current font. */
export function tabularWidth(ctx: CanvasRenderingContext2D, s: string): number {
  const font = ctx.font;
  const cell = adv(ctx, font, '0');
  let w = 0;
  for (let i = 0; i < s.length; i++) w += isDigit(s.charCodeAt(i)) ? cell : adv(ctx, font, s[i]!);
  return w;
}

/** Draw `s` with tabular digits; textBaseline is left as set by the caller. */
export function fillTabular(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, align: 'left' | 'center' | 'right' = 'center') {
  const font = ctx.font;
  const cell = adv(ctx, font, '0');
  const total = tabularWidth(ctx, s);
  let px = align === 'left' ? x : align === 'right' ? x - total : x - total / 2;
  const prev = ctx.textAlign;
  ctx.textAlign = 'center';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const a = isDigit(s.charCodeAt(i)) ? cell : adv(ctx, font, ch);
    ctx.fillText(ch, px + a / 2, y);
    px += a;
  }
  ctx.textAlign = prev;
}

/** Number as dial text: fixed digits, thousands shortened. */
export function dialText(v: number, digits: number): string {
  if (!Number.isFinite(v)) return '-';
  const a = Math.abs(v);
  if (a >= 100000) return `${(v / 1000).toFixed(0)}k`;
  return v.toFixed(digits);
}

/** A "nice" step (1, 2, 5 x 10^n) that splits `range` into about `count` parts. */
export function niceStep(range: number, count: number) {
  const raw = Math.abs(range) / count || 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m >= 5 ? 10 : m >= 2 ? 5 : m >= 1 ? 2 : 1) * p;
}
