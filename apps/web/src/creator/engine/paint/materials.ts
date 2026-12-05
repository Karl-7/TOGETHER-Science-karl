// Materials for bodies and lines: how a surface takes the light. One key light from the upper left, a soft fill
// from the room and a bounce from the floor. Bodies are rendered once into sprites (shadow included) and reused
// every frame while their size, colour and material stay the same.
import type { Material } from '@together/labspec';
import { luminance, mix, rgba, saturation, seeded } from './color';

type Ctx = CanvasRenderingContext2D;
export type Shape = 'circle' | 'rect';

const METAL_NAMES = new Set(['silver', 'gold', 'copper', 'slate', 'gray']);

/** A shape is elongated (a leaf rather than a round blob) when its long side is at least this many times its short side. */
export const ELONGATED = 1.8;
export const isElongated = (w: number, h: number) => Math.max(w, h) >= ELONGATED * Math.min(w, h);

/** The material a body gets when the spec does not name one: picked from the colour and the shape. */
export function autoBodyMaterial(colorName: string, hex: string, shape: Shape, w: number, h: number): Material {
  const name = colorName.toLowerCase();
  if (METAL_NAMES.has(name)) return 'metal';
  if (name === 'water' || name === 'sky') return shape === 'circle' ? 'water' : 'glass';
  if (name === 'brown') return 'wood';
  if (name === 'black') return 'rubber';
  if ((name === 'leaf' || name === 'green' || name === 'lime') && shape === 'circle' && isElongated(w, h)) return 'leaf';
  if (name.startsWith('#')) {
    const s = saturation(hex);
    const l = luminance(hex);
    if (s < 0.14 && l > 0.5) return 'metal';
    if (s < 0.2 && l < 0.3) return 'plastic';
  }
  return 'plastic';
}

/** The material a line gets when the spec does not name one. */
export function autoLineMaterial(colorName: string, hex: string, arrow: boolean): Material | 'vector' {
  if (arrow) return 'vector';
  const name = colorName.toLowerCase();
  if (METAL_NAMES.has(name)) return 'metal';
  if (name === 'leaf' || name === 'green' || name === 'lime') return 'leaf';
  if (name === 'brown') return 'wood';
  if (name.startsWith('#') && saturation(hex) < 0.14 && luminance(hex) > 0.5) return 'metal';
  return 'plastic';
}

export const castsShadow = (m: Material) => m !== 'glow';
export const isClear = (m: Material) => m === 'glass' || m === 'water';

// ---------- shapes ----------
export function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function leafPath(ctx: Ctx, cx: number, cy: number, rx: number, ry: number) {
  const vertical = ry > rx;
  ctx.beginPath();
  if (!vertical) {
    ctx.moveTo(cx - rx, cy);
    ctx.bezierCurveTo(cx - rx * 0.45, cy - ry * 1.3, cx + rx * 0.45, cy - ry * 1.3, cx + rx, cy);
    ctx.bezierCurveTo(cx + rx * 0.45, cy + ry * 1.3, cx - rx * 0.45, cy + ry * 1.3, cx - rx, cy);
  } else {
    ctx.moveTo(cx, cy - ry);
    ctx.bezierCurveTo(cx + rx * 1.3, cy - ry * 0.45, cx + rx * 1.3, cy + ry * 0.45, cx, cy + ry);
    ctx.bezierCurveTo(cx - rx * 1.3, cy + ry * 0.45, cx - rx * 1.3, cy - ry * 0.45, cx, cy - ry);
  }
  ctx.closePath();
}

export function bodyPath(ctx: Ctx, shape: Shape, mat: Material, cx: number, cy: number, W: number, H: number) {
  if (shape === 'rect') roundedRect(ctx, cx - W / 2, cy - H / 2, W, H, Math.min(W, H) * 0.14);
  else if (mat === 'leaf') leafPath(ctx, cx, cy, W / 2, H / 2);
  else {
    ctx.beginPath();
    ctx.ellipse(cx, cy, W / 2, H / 2, 0, 0, Math.PI * 2);
  }
}

// ---------- painters (no shadow; the caller adds it) ----------
function specular(ctx: Ctx, x: number, y: number, r: number, a: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${a})`);
  g.addColorStop(0.4, `rgba(255,255,255,${a * 0.45})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function paintRound(ctx: Ctx, c: string, mat: Material, cx: number, cy: number, W: number, H: number, dark: boolean) {
  const rx = W / 2;
  const ry = H / 2;
  const r = Math.max(rx, ry);
  const lx = cx - rx * 0.38;
  const ly = cy - ry * 0.44;
  bodyPath(ctx, 'circle', mat, cx, cy, W, H);
  ctx.save();
  ctx.clip();

  if (mat === 'glass' || mat === 'water') {
    ctx.fillStyle = rgba(c, mat === 'water' ? 0.3 : 0.16);
    ctx.fillRect(cx - rx, cy - ry, W, H);
    // A thick refracting rim, darker toward the edge.
    const rim = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r);
    rim.addColorStop(0, 'rgba(0,0,0,0)');
    rim.addColorStop(0.8, rgba(c, 0.18));
    rim.addColorStop(1, mix(c, -0.45, 0.6));
    ctx.fillStyle = rim;
    ctx.fillRect(cx - rx, cy - ry, W, H);
    // Light focused through the far side.
    specular(ctx, cx + rx * 0.3, cy + ry * 0.38, r * 0.45, 0.35);
    // Window reflection and a sharp glint.
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.ellipse(cx - rx * 0.28, cy - ry * 0.42, rx * 0.42, ry * 0.2, -0.5, 0, Math.PI * 2);
    ctx.fill();
    specular(ctx, lx, ly, r * 0.18, 0.95);
    ctx.restore();
    bodyPath(ctx, 'circle', mat, cx, cy, W, H);
    ctx.strokeStyle = dark ? 'rgba(220,235,255,0.45)' : mix(c, -0.35, 0.55);
    ctx.lineWidth = Math.max(1, r * 0.04);
    ctx.stroke();
    return;
  }

  if (mat === 'leaf') {
    const g = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
    g.addColorStop(0, mix(c, 0.28));
    g.addColorStop(0.55, c);
    g.addColorStop(1, mix(c, -0.38));
    ctx.fillStyle = g;
    ctx.fillRect(cx - rx * 1.4, cy - ry * 1.4, W * 1.4, H * 1.4);
    // Waxy cuticle sheen and veins.
    const sh = ctx.createLinearGradient(cx, cy - ry, cx, cy);
    sh.addColorStop(0, 'rgba(255,255,255,0.28)');
    sh.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sh;
    ctx.fillRect(cx - rx, cy - ry, W, ry);
    const vertical = ry > rx;
    const L = vertical ? ry : rx;
    const T = vertical ? rx : ry;
    ctx.strokeStyle = mix(c, 0.5, 0.55);
    ctx.lineWidth = Math.max(0.8, T * 0.12);
    ctx.lineCap = 'round';
    ctx.beginPath();
    const P = (a: number, b: number): [number, number] => (vertical ? [cx + b, cy + a] : [cx + a, cy + b]);
    let p = P(-L * 0.95, 0);
    ctx.moveTo(p[0], p[1]);
    p = P(L * 0.95, -T * 0.05);
    const q = P(0, -T * 0.08);
    ctx.quadraticCurveTo(q[0], q[1], p[0], p[1]);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.6, T * 0.06);
    ctx.strokeStyle = mix(c, 0.45, 0.32);
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) {
      const a = (i / 3) * L;
      for (const sgn of [-1, 1]) {
        const s0 = P(a - L * 0.05, -T * 0.06);
        const s1 = P(a + L * 0.22, sgn * T * 0.72);
        ctx.moveTo(s0[0], s0[1]);
        ctx.lineTo(s1[0], s1[1]);
      }
    }
    ctx.stroke();
    ctx.restore();
    bodyPath(ctx, 'circle', mat, cx, cy, W, H);
    ctx.strokeStyle = mix(c, -0.5, 0.45);
    ctx.lineWidth = 1;
    ctx.stroke();
    return;
  }

  if (mat === 'glow') {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, mix(c, 0.85));
    g.addColorStop(0.45, mix(c, 0.35));
    g.addColorStop(1, c);
    ctx.fillStyle = g;
    ctx.fillRect(cx - rx, cy - ry, W, H);
    ctx.restore();
    return;
  }

  // Diffuse base, lit from the upper left.
  const contrast = mat === 'rubber' ? [0.18, 0.32] : mat === 'matte' ? [0.28, 0.42] : mat === 'metal' ? [0.5, 0.6] : [0.42, 0.45];
  const base = ctx.createRadialGradient(lx, ly, r * 0.04, cx, cy, r * 1.08);
  base.addColorStop(0, mix(c, contrast[0]!));
  base.addColorStop(0.45, c);
  base.addColorStop(1, mix(c, -contrast[1]!));
  ctx.fillStyle = base;
  ctx.fillRect(cx - rx, cy - ry, W, H);

  if (mat === 'metal') {
    // Environment reflection: sky above a dark horizon, floor bounce below.
    const env = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
    env.addColorStop(0, 'rgba(255,255,255,0.38)');
    env.addColorStop(0.4, 'rgba(255,255,255,0.04)');
    env.addColorStop(0.52, 'rgba(0,0,0,0.32)');
    env.addColorStop(0.62, 'rgba(0,0,0,0.05)');
    env.addColorStop(1, 'rgba(255,255,255,0.16)');
    ctx.fillStyle = env;
    ctx.fillRect(cx - rx, cy - ry, W, H);
  }
  if (mat === 'wood') {
    const rnd = seeded(Math.round(W * 7 + H * 13));
    ctx.strokeStyle = mix(c, -0.4, 0.22);
    ctx.lineWidth = Math.max(0.6, r * 0.03);
    for (let i = 0; i < 9; i++) {
      const y = cy - ry + (i + 0.5) * (H / 9) + (rnd() - 0.5) * H * 0.04;
      ctx.beginPath();
      ctx.moveTo(cx - rx, y);
      ctx.bezierCurveTo(cx - rx * 0.3, y - H * 0.05 * rnd(), cx + rx * 0.3, y + H * 0.05 * rnd(), cx + rx, y);
      ctx.stroke();
    }
  }
  // Limb darkening (ambient occlusion toward the silhouette).
  const ao = ctx.createRadialGradient(cx, cy, r * 0.62, cx, cy, r);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(1, `rgba(0,0,0,${mat === 'metal' ? 0.3 : 0.2})`);
  ctx.fillStyle = ao;
  ctx.fillRect(cx - rx, cy - ry, W, H);
  // Bounce light on the lower right.
  const bx = cx + rx * 0.42;
  const by = cy + ry * 0.5;
  const bounce = ctx.createRadialGradient(bx, by, 0, bx, by, r * 0.6);
  bounce.addColorStop(0, rgba('#ffffff', dark ? 0.06 : mat === 'metal' ? 0.16 : 0.1));
  bounce.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = bounce;
  ctx.fillRect(cx - rx, cy - ry, W, H);
  // Highlights: a broad bloom and, for glossy surfaces, a sharp glint.
  if (mat === 'rubber') specular(ctx, lx, ly, r * 0.7, 0.1);
  else if (mat === 'matte') specular(ctx, lx, ly, r * 0.8, 0.08);
  else {
    specular(ctx, lx, ly, r * 0.55, mat === 'metal' ? 0.4 : 0.28);
    specular(ctx, lx, ly, r * (mat === 'metal' ? 0.16 : 0.13), 0.95);
  }
  ctx.restore();
  // Rim light from behind, strongest in a dark room.
  ctx.save();
  bodyPath(ctx, 'circle', mat, cx, cy, Math.max(1, W - 1), Math.max(1, H - 1));
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.16)' : mix(c, -0.55, 0.38);
  ctx.lineWidth = 1;
  ctx.stroke();
  if (mat === 'metal' || mat === 'plastic') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(0.5, rx - 1.2), Math.max(0.5, ry - 1.2), 0, 0.15 * Math.PI, 0.6 * Math.PI);
    ctx.strokeStyle = `rgba(255,255,255,${dark ? 0.35 : 0.3})`;
    ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.stroke();
  }
  ctx.restore();
}

function paintBox(ctx: Ctx, c: string, mat: Material, cx: number, cy: number, W: number, H: number, dark: boolean) {
  const x = cx - W / 2;
  const y = cy - H / 2;
  const rad = Math.min(W, H) * 0.14;
  const long = W >= H;
  ctx.save();
  roundedRect(ctx, x, y, W, H, rad);
  ctx.clip();

  if (mat === 'glass' || mat === 'water') {
    ctx.fillStyle = rgba(c, mat === 'water' ? 0.32 : 0.16);
    ctx.fillRect(x, y, W, H);
    const edge = ctx.createLinearGradient(x, 0, x + W, 0);
    edge.addColorStop(0, mix(c, -0.3, 0.35));
    edge.addColorStop(0.1, 'rgba(0,0,0,0)');
    edge.addColorStop(0.9, 'rgba(0,0,0,0)');
    edge.addColorStop(1, mix(c, -0.3, 0.35));
    ctx.fillStyle = edge;
    ctx.fillRect(x, y, W, H);
    // Diagonal reflection streaks.
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.moveTo(x + W * 0.15, y);
    ctx.lineTo(x + W * 0.32, y);
    ctx.lineTo(x + W * 0.12, y + H);
    ctx.lineTo(x - W * 0.05, y + H);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(x + W * 0.38, y, Math.max(1, W * 0.04), H);
    ctx.restore();
    roundedRect(ctx, x + 0.5, y + 0.5, W - 1, H - 1, rad);
    ctx.strokeStyle = dark ? 'rgba(220,235,255,0.5)' : mix(c, -0.35, 0.6);
    ctx.lineWidth = 1;
    ctx.stroke();
    return;
  }

  if (mat === 'glow') {
    const g = ctx.createLinearGradient(x, y, x, y + H);
    g.addColorStop(0, mix(c, 0.75));
    g.addColorStop(0.5, mix(c, 0.92));
    g.addColorStop(1, mix(c, 0.5));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, W, H);
    ctx.restore();
    return;
  }

  // Base: lit from above, falling off to the underside.
  const top = mat === 'rubber' ? 0.12 : mat === 'matte' ? 0.18 : 0.24;
  const g = ctx.createLinearGradient(x, y, x, y + H);
  if (mat === 'metal') {
    // Anisotropic bands of brushed metal.
    g.addColorStop(0, mix(c, 0.55));
    g.addColorStop(0.1, mix(c, 0.2));
    g.addColorStop(0.45, c);
    g.addColorStop(0.55, mix(c, -0.18));
    g.addColorStop(0.82, mix(c, 0.12));
    g.addColorStop(1, mix(c, -0.38));
  } else {
    g.addColorStop(0, mix(c, top));
    g.addColorStop(0.45, c);
    g.addColorStop(1, mix(c, -0.3));
  }
  ctx.fillStyle = g;
  ctx.fillRect(x, y, W, H);
  if (mat === 'metal' && !long) {
    // Vertical bars catch the light as a column.
    const v = ctx.createLinearGradient(x, 0, x + W, 0);
    v.addColorStop(0, 'rgba(0,0,0,0.22)');
    v.addColorStop(0.3, 'rgba(255,255,255,0.28)');
    v.addColorStop(0.45, 'rgba(255,255,255,0.05)');
    v.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = v;
    ctx.fillRect(x, y, W, H);
  }

  const rnd = seeded(Math.round(W * 31 + H * 17));
  if (mat === 'metal') {
    // Brush marks along the long axis.
    ctx.lineWidth = 0.6;
    for (let i = 0; i < 40; i++) {
      const t = rnd();
      ctx.strokeStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';
      ctx.beginPath();
      if (long) {
        const yy = y + t * H;
        const x0 = x + rnd() * W * 0.6;
        ctx.moveTo(x0, yy);
        ctx.lineTo(x0 + W * (0.2 + rnd() * 0.5), yy);
      } else {
        const xx = x + t * W;
        const y0 = y + rnd() * H * 0.6;
        ctx.moveTo(xx, y0);
        ctx.lineTo(xx, y0 + H * (0.2 + rnd() * 0.5));
      }
      ctx.stroke();
    }
  }
  if (mat === 'wood') {
    ctx.lineWidth = Math.max(0.7, Math.min(W, H) * 0.03);
    const n = Math.max(5, Math.round((long ? H : W) / 3));
    for (let i = 0; i < n; i++) {
      const t = (i + rnd() * 0.6) / n;
      ctx.strokeStyle = mix(c, -0.45, 0.12 + rnd() * 0.14);
      ctx.beginPath();
      if (long) {
        const yy = y + t * H;
        ctx.moveTo(x, yy);
        ctx.bezierCurveTo(x + W * 0.33, yy + (rnd() - 0.5) * H * 0.2, x + W * 0.66, yy + (rnd() - 0.5) * H * 0.2, x + W, yy);
      } else {
        const xx = x + t * W;
        ctx.moveTo(xx, y);
        ctx.bezierCurveTo(xx + (rnd() - 0.5) * W * 0.2, y + H * 0.33, xx + (rnd() - 0.5) * W * 0.2, y + H * 0.66, xx, y + H);
      }
      ctx.stroke();
    }
  }
  // Gloss: plastic and varnish catch a soft band across the top face.
  if (mat === 'plastic' || mat === 'wood' || mat === 'metal') {
    const band = ctx.createLinearGradient(x, y, x, y + Math.min(H * 0.5, 22));
    band.addColorStop(0, `rgba(255,255,255,${mat === 'plastic' ? 0.32 : 0.2})`);
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.fillRect(x, y, W, H);
  }
  // Ambient occlusion along the lower edge.
  const ao = ctx.createLinearGradient(x, y + H - Math.min(H * 0.3, 10), x, y + H);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = ao;
  ctx.fillRect(x, y, W, H);
  ctx.restore();

  // Bevel: a lit top arris and a dark underside edge.
  ctx.save();
  roundedRect(ctx, x, y, W, H, rad);
  ctx.clip();
  ctx.fillStyle = `rgba(255,255,255,${dark ? 0.22 : mat === 'rubber' ? 0.18 : 0.55})`;
  ctx.fillRect(x, y, W, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(x, y + H - 1, W, 1);
  ctx.restore();
  roundedRect(ctx, x + 0.5, y + 0.5, Math.max(1, W - 1), Math.max(1, H - 1), rad);
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.1)' : mix(c, -0.5, 0.42);
  ctx.lineWidth = 1;
  ctx.stroke();
}

export interface ShadowLook {
  /** Offset and blur in CSS pixels. */
  dx: number;
  dy: number;
  blur: number;
  color: string;
}

/** The soft shadow a body casts on the wall behind it. */
export function wallShadow(u: number, dark: boolean, mat: Material): ShadowLook | null {
  if (!castsShadow(mat)) return null;
  const clear = isClear(mat);
  return {
    dx: u * 0.28,
    dy: u * 0.75,
    blur: Math.max(4, u * 1.5),
    color: dark ? `rgba(0,0,0,${clear ? 0.2 : 0.5})` : `rgba(18,28,45,${clear ? 0.08 : 0.2})`,
  };
}

/**
 * Paint a body with its shadow (and glow halo) on `ctx`. `dpr` is the context's device pixel ratio, needed
 * because canvas shadow offsets and blur ignore the transform.
 */
export function paintBodyFull(ctx: Ctx, shape: Shape, c: string, mat: Material, cx: number, cy: number, W: number, H: number, dark: boolean, u: number, dpr: number) {
  if (mat === 'glow') {
    // Emissive halo, then the hot core.
    const R = Math.max(W, H) * 0.5 + u * 3;
    const g = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.3, cx, cy, R);
    g.addColorStop(0, rgba(c, dark ? 0.55 : 0.4));
    g.addColorStop(0.4, rgba(c, dark ? 0.18 : 0.12));
    g.addColorStop(1, rgba(c, 0));
    ctx.save();
    if (dark) ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    if (shape === 'rect') {
      ctx.shadowColor = rgba(c, 0.9);
      ctx.shadowBlur = u * 2.5 * dpr;
      roundedRect(ctx, cx - W / 2, cy - H / 2, W, H, Math.min(W, H) * 0.14);
      ctx.fillStyle = rgba(c, 0.9);
      ctx.fill();
    } else ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx.restore();
  } else {
    const sh = wallShadow(u, dark, mat);
    if (sh) {
      // Draw the silhouette far off-canvas so only its shadow lands here (clear bodies stay clear).
      const K = 10000;
      ctx.save();
      ctx.shadowColor = sh.color;
      ctx.shadowBlur = sh.blur * dpr;
      ctx.shadowOffsetX = (K + sh.dx) * dpr;
      ctx.shadowOffsetY = sh.dy * dpr;
      ctx.fillStyle = '#000';
      bodyPath(ctx, shape, mat, cx - K, cy, W, H);
      ctx.fill();
      ctx.restore();
    }
  }
  if (shape === 'rect') paintBox(ctx, c, mat, cx, cy, W, H, dark);
  else paintRound(ctx, c, mat, cx, cy, W, H, dark);
}

// ---------- sprite cache ----------
export interface BodySprite {
  canvas: HTMLCanvasElement;
  /** CSS-pixel size of the sprite and where the body's centre sits inside it. */
  w: number;
  h: number;
  cx: number;
  cy: number;
}

const sprites = new Map<string, BodySprite>();
const MAX_SPRITES = 96;

export function bodySprite(shape: Shape, c: string, mat: Material, W: number, H: number, dark: boolean, u: number, dpr: number): BodySprite | null {
  if (typeof document === 'undefined') return null;
  const key = `${shape}|${c}|${mat}|${W.toFixed(1)}|${H.toFixed(1)}|${dark ? 1 : 0}|${u.toFixed(2)}|${dpr}`;
  const hit = sprites.get(key);
  if (hit) {
    // Refresh recency.
    sprites.delete(key);
    sprites.set(key, hit);
    return hit;
  }
  const pad = mat === 'glow' ? u * 3.5 + 4 : u * 3 + 6;
  const w = W + pad * 2;
  const h = H + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * dpr));
  canvas.height = Math.max(1, Math.ceil(h * dpr));
  const x = canvas.getContext('2d');
  if (!x) return null;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintBodyFull(x, shape, c, mat, w / 2, h / 2, W, H, dark, u, dpr);
  const s: BodySprite = { canvas, w, h, cx: w / 2, cy: h / 2 };
  sprites.set(key, s);
  if (sprites.size > MAX_SPRITES) {
    const oldest = sprites.keys().next().value;
    if (oldest !== undefined) sprites.delete(oldest);
  }
  return s;
}

/** A blurred black disc, stretched into contact and floor shadows. */
let shadowDisc: HTMLCanvasElement | null = null;
export function shadowSprite(): HTMLCanvasElement | null {
  if (shadowDisc || typeof document === 'undefined') return shadowDisc;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  if (!x) return null;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  shadowDisc = c;
  return c;
}

