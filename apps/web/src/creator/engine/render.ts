// Draws a lab scene. Studio lighting, soft shadows, glass and glow; motion is spring-smoothed so bodies move
// like objects with mass, and new objects ease in as a lab is built.
import { colorHex, SCENE_H, SCENE_W, type LabBackground, type SceneObject } from '../spec';
import { parseColor } from '../../sims/kit/palette';
import type { CompiledObject, LabModel } from './model';
type Scope = Record<string, number>;

type Ctx = CanvasRenderingContext2D;

export interface Look {
  /** App theme is dark (the 'lab' background follows it). */
  dark: boolean;
  font: string;
  /** Lighter drawing for phones and thumbnails. */
  lite?: boolean;
}

// ---------- colour helpers ----------
const rgba = (hex: string, a: number) => {
  const [r, g, b] = parseColor(hex);
  return `rgba(${r},${g},${b},${a})`;
};
const mix = (hex: string, amt: number, a = 1) => {
  const [r, g, b] = parseColor(hex);
  const t = amt >= 0 ? 255 : 0;
  const k = Math.abs(amt);
  const m = (v: number) => Math.round(v + (t - v) * k);
  return `rgba(${m(r)},${m(g)},${m(b)},${a})`;
};
const luminance = (hex: string) => {
  const [r, g, b] = parseColor(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const easeOut = (k: number) => 1 - Math.pow(1 - clamp(k, 0, 1), 3);

/** Backgrounds that are dark whatever the app theme. */
export function isDarkStage(bg: LabBackground, appDark: boolean) {
  return bg === 'dark' || bg === 'space' || bg === 'water' || (bg === 'lab' && appDark);
}

// ---------- backgrounds (cached per size) ----------
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function paintBackground(ctx: Ctx, w: number, h: number, bg: LabBackground, dark: boolean, u: number, ox: number, oy: number) {
  const floorY = oy + SCENE_H * u * 0.9;
  const vignette = (strength: number) => {
    const g = ctx.createRadialGradient(w / 2, h * 0.42, Math.min(w, h) * 0.25, w / 2, h * 0.5, Math.hypot(w, h) * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${strength})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  const grid = (color: string, step: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const px = step * u;
    if (px < 6) return;
    for (let x = ox % px; x < w; x += px) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
    for (let y = oy % px; y < h; y += px) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
    ctx.stroke();
  };
  if (bg === 'lab' && !dark) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#f7f8fa');
    g.addColorStop(1, '#e4e8ee');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const spot = ctx.createRadialGradient(w / 2, -h * 0.1, 0, w / 2, -h * 0.1, h * 1.1);
    spot.addColorStop(0, 'rgba(255,255,255,0.95)');
    spot.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, w, h);
    grid('rgba(40,60,90,0.045)', 5);
    const fl = ctx.createLinearGradient(0, floorY, 0, h);
    fl.addColorStop(0, 'rgba(60,72,90,0.10)');
    fl.addColorStop(0.04, 'rgba(60,72,90,0.05)');
    fl.addColorStop(1, 'rgba(60,72,90,0.12)');
    ctx.fillStyle = fl;
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(0, floorY - 1, w, 1);
    vignette(0.08);
    return;
  }
  if (bg === 'lab' || bg === 'dark') {
    ctx.fillStyle = '#06080c';
    ctx.fillRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w / 2, h * 0.18, 0, w / 2, h * 0.3, Math.hypot(w, h) * 0.7);
    g.addColorStop(0, '#1f2736');
    g.addColorStop(0.55, '#0d1119');
    g.addColorStop(1, '#05070a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    grid('rgba(140,170,220,0.045)', 5);
    const fl = ctx.createLinearGradient(0, floorY, 0, h);
    fl.addColorStop(0, 'rgba(120,150,200,0.10)');
    fl.addColorStop(0.05, 'rgba(120,150,200,0.03)');
    fl.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = fl;
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.fillStyle = 'rgba(170,200,255,0.16)';
    ctx.fillRect(0, floorY, w, 1);
    vignette(0.45);
    return;
  }
  if (bg === 'sky') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2f6fb8');
    g.addColorStop(0.55, '#7fb8e8');
    g.addColorStop(1, '#dcefff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const sx = w * 0.82;
    const sy = h * 0.16;
    const sun = ctx.createRadialGradient(sx, sy, 0, sx, sy, h * 0.6);
    sun.addColorStop(0, 'rgba(255,250,225,0.95)');
    sun.addColorStop(0.08, 'rgba(255,244,200,0.55)');
    sun.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(7);
    for (let i = 0; i < 6; i++) {
      const cx = rnd() * w;
      const cy = h * (0.15 + rnd() * 0.45);
      const r = h * (0.06 + rnd() * 0.08);
      for (let j = 0; j < 5; j++) {
        const px = cx + (j - 2) * r * 0.7;
        const py = cy + Math.sin(j * 1.7) * r * 0.2;
        const c = ctx.createRadialGradient(px, py, 0, px, py, r);
        c.addColorStop(0, 'rgba(255,255,255,0.32)');
        c.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = c;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
      }
    }
    return;
  }
  if (bg === 'water') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0f6a9a');
    g.addColorStop(0.5, '#08405f');
    g.addColorStop(1, '#021624');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const rnd = seeded(11);
    for (let i = 0; i < 7; i++) {
      const x = rnd() * w;
      const spread = w * (0.04 + rnd() * 0.06);
      const ray = ctx.createLinearGradient(0, 0, 0, h * 0.9);
      ray.addColorStop(0, 'rgba(160,220,255,0.10)');
      ray.addColorStop(1, 'rgba(160,220,255,0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(x - spread * 0.3, 0);
      ctx.lineTo(x + spread * 0.3, 0);
      ctx.lineTo(x + spread * 1.6 + w * 0.08, h * 0.9);
      ctx.lineTo(x - spread * 0.4 + w * 0.08, h * 0.9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    vignette(0.35);
    return;
  }
  if (bg === 'space') {
    ctx.fillStyle = '#020309';
    ctx.fillRect(0, 0, w, h);
    const neb = (x: number, y: number, r: number, c: string) => {
      const n = ctx.createRadialGradient(x, y, 0, x, y, r);
      n.addColorStop(0, c);
      n.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = n;
      ctx.fillRect(0, 0, w, h);
    };
    neb(w * 0.22, h * 0.3, h * 0.7, 'rgba(90,60,170,0.20)');
    neb(w * 0.8, h * 0.75, h * 0.6, 'rgba(30,110,170,0.16)');
    const rnd = seeded(3);
    const n = Math.round((w * h) / 2600);
    for (let i = 0; i < n; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const big = rnd();
      const r = big > 0.985 ? 1.4 : big > 0.9 ? 0.9 : 0.5;
      ctx.fillStyle = `rgba(${220 + Math.round(rnd() * 35)},${225 + Math.round(rnd() * 30)},255,${0.25 + rnd() * 0.6})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    vignette(0.3);
    return;
  }
  // paper
  ctx.fillStyle = dark ? '#1a1814' : '#fbf8f1';
  ctx.fillRect(0, 0, w, h);
  grid(dark ? 'rgba(255,240,210,0.06)' : 'rgba(120,96,60,0.10)', 5);
  vignette(dark ? 0.3 : 0.05);
}

// ---------- per-object state ----------
interface Spring {
  x: number;
  v: number;
}
function spring(s: Spring, target: number, dt: number, omega: number, zeta: number) {
  if (dt <= 0) return;
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const a = -2 * zeta * omega * s.v - omega * omega * (s.x - target);
    s.v += a * h;
    s.x += s.v * h;
  }
}

interface ObjState {
  born: number;
  sp?: Spring[];
  hist?: { x: number; y: number }[];
  parts?: Float32Array; // x, y, angle, speedFactor (normalised to region)
  lastSample?: number;
  bubbles?: { x: number; y: number; r: number; v: number }[];
}

// ---------- sprites ----------
const spriteCache = new Map<string, HTMLCanvasElement>();
function particleSprite(hex: string, glow: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${hex}|${glow}`;
  let c = spriteCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  if (!x) return null;
  if (glow) {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, rgba(hex, 0.45));
    g.addColorStop(1, rgba(hex, 0));
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
  }
  const b = x.createRadialGradient(27, 26, 1, 32, 32, 14);
  b.addColorStop(0, mix(hex, 0.7));
  b.addColorStop(0.45, hex);
  b.addColorStop(1, mix(hex, -0.45));
  x.fillStyle = b;
  x.beginPath();
  x.arc(32, 32, 14, 0, Math.PI * 2);
  x.fill();
  spriteCache.set(key, c);
  return c;
}

// ---------- the renderer ----------
export class LabRenderer {
  private states = new Map<string, ObjState>();
  private bgCache: { key: string; canvas: HTMLCanvasElement } | null = null;
  private fieldCache: { key: string; lines: Float32Array[] } | null = null;

  /** Forget motion state (a different lab). */
  reset() {
    this.states.clear();
    this.fieldCache = null;
  }

  private state(key: string, time: number): ObjState {
    let s = this.states.get(key);
    if (!s) {
      s = { born: time };
      this.states.set(key, s);
    }
    return s;
  }

  draw(ctx: Ctx, w: number, h: number, dt: number, time: number, model: LabModel, scope: Scope, look: Look, dpr = 1) {
    const bg = model.spec.scene.background;
    const dark = isDarkStage(bg, look.dark);
    const u = Math.min(w / SCENE_W, h / SCENE_H);
    const ox = (w - SCENE_W * u) / 2;
    const oy = (h - SCENE_H * u) / 2;

    // Background, cached.
    const key = `${w}x${h}@${dpr}|${bg}|${look.dark}`;
    if (typeof document !== 'undefined' && (!this.bgCache || this.bgCache.key !== key)) {
      const c = this.bgCache?.canvas ?? document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      const bctx = c.getContext('2d');
      if (bctx) {
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintBackground(bctx, w, h, bg, look.dark, u, ox, oy);
      }
      this.bgCache = { key, canvas: c };
    }
    if (this.bgCache) ctx.drawImage(this.bgCache.canvas, 0, 0, w, h);
    else paintBackground(ctx, w, h, bg, look.dark, u, ox, oy);

    const env: Env = { ctx, u, ox, oy, w, h, dt, time, dark, look, scope };
    const sources = model.objects.filter((o) => o.obj.type === 'field' && (o.obj as { kind?: string }).kind === 'lines');

    model.objects.forEach((co, i) => {
      const st = this.state(`${i}:${co.obj.type}`, time);
      const appear = easeOut((time - st.born) / 0.7);
      ctx.save();
      ctx.globalAlpha = appear;
      try {
        switch (co.obj.type) {
          case 'body': drawBody(env, co, st, appear); break;
          case 'line': drawLine(env, co); break;
          case 'field': drawField(env, co, st, this, sources); break;
          case 'wave': drawWave(env, co, appear); break;
          case 'particles': drawParticles(env, co, st); break;
          case 'liquid': drawLiquid(env, co, st); break;
          case 'gauge': drawGauge(env, co, st, appear); break;
          case 'trail': drawTrail(env, co, st); break;
        }
      } catch {
        /* a broken object never stops the rest of the scene */
      }
      ctx.restore();
    });
  }

  /** Field lines traced through every line-field source together, cached while nothing moves. */
  fieldLines(env: Env, sources: CompiledObject[]): { lines: Float32Array[]; pts: { x: number; y: number; k: number; color: string }[] } {
    const pts = sources.map((s) => ({
      x: s.f.sx!(env.scope),
      y: s.f.sy!(env.scope),
      k: Math.max(0, s.f.strength!(env.scope)),
      color: colorHex((s.obj as { color: string }).color ?? 'blue'),
    }));
    const key = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.k.toFixed(2)}`).join('|');
    if (this.fieldCache?.key === key) return { lines: this.fieldCache.lines, pts };
    const lines: Float32Array[] = [];
    const E = (x: number, y: number): [number, number] => {
      let ex = 0;
      let ey = 0;
      for (const p of pts) {
        const dx = x - p.x;
        const dy = y - p.y;
        const r2 = dx * dx + dy * dy + 0.5;
        const m = (p.k + 0.05) / (r2 * Math.sqrt(r2));
        ex += dx * m;
        ey += dy * m;
      }
      return [ex, ey];
    };
    const ds = 0.7;
    for (const p of pts) {
      const n = Math.round(10 + 14 * clamp(p.k, 0, 1.5));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.13;
        let x = p.x + Math.cos(a) * 1.6;
        let y = p.y + Math.sin(a) * 1.6;
        const buf: number[] = [x, y];
        for (let s = 0; s < 260; s++) {
          const [e1x, e1y] = E(x, y);
          const m1 = Math.hypot(e1x, e1y) || 1;
          const mx = x + (e1x / m1) * ds * 0.5;
          const my = y + (e1y / m1) * ds * 0.5;
          const [e2x, e2y] = E(mx, my);
          const m2 = Math.hypot(e2x, e2y) || 1;
          x += (e2x / m2) * ds;
          y += (e2y / m2) * ds;
          buf.push(x, y);
          if (x < -5 || x > SCENE_W + 5 || y < -5 || y > SCENE_H + 5) break;
          if (pts.some((q) => q !== p && (x - q.x) ** 2 + (y - q.y) ** 2 < 2)) break;
        }
        lines.push(new Float32Array(buf));
      }
    }
    this.fieldCache = { key, lines };
    return { lines, pts };
  }
}

interface Env {
  ctx: Ctx;
  u: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  dt: number;
  time: number;
  dark: boolean;
  look: Look;
  scope: Scope;
}

const X = (e: Env, x: number) => e.ox + x * e.u;
const Y = (e: Env, y: number) => e.oy + y * e.u;
const colorOf = (o: SceneObject) => colorHex((o as { color?: string }).color ?? 'blue');

function label(e: Env, s: string, x: number, y: number, size: number, color: string, weight = 600, align: CanvasTextAlign = 'center') {
  const { ctx } = e;
  ctx.font = `${weight} ${Math.max(7, size)}px ${e.look.font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function drawBody(e: Env, co: CompiledObject, st: ObjState, appear: number) {
  const o = co.obj as Extract<SceneObject, { type: 'body' }>;
  const { ctx, u, scope } = e;
  const px0 = co.f.x!(scope);
  const py0 = co.f.y!(scope);
  // Velocity from frame to frame (scene units/s), smoothed, for motion blur. Positions follow the expressions exactly.
  if (!st.sp) st.sp = [{ x: px0, v: 0 }, { x: py0, v: 0 }];
  const [sx, sy] = st.sp as [Spring, Spring];
  if (e.dt > 0) {
    const k = 1 - Math.exp(-e.dt * 20);
    sx.v += ((px0 - sx.x) / e.dt - sx.v) * k;
    sy.v += ((py0 - sy.x) / e.dt - sy.v) * k;
  }
  sx.x = px0;
  sy.x = py0;
  const bw = Math.max(0.3, Math.abs(co.f.w!(scope)));
  const rawH = Math.abs(co.f.h!(scope));
  // A circle is round unless a different height is given (then it is an ellipse, e.g. a leaf).
  const bh = o.shape === 'circle' && !(rawH > 0.3) ? bw : Math.max(0.3, rawH);
  const cx = X(e, px0);
  const cy = Y(e, py0);
  const c = colorOf(o);
  const scale = 0.85 + 0.15 * appear;
  const speed = Math.hypot(sx.v, sy.v);

  const shape = (px: number, py: number) => {
    if (o.shape === 'rect') {
      const W = bw * u * scale;
      const H = bh * u * scale;
      const r = Math.min(W, H) * 0.14;
      roundedRect(ctx, px - W / 2, py - H / 2, W, H, r);
    } else {
      ctx.beginPath();
      ctx.ellipse(px, py, (bw * u * scale) / 2, (bh * u * scale) / 2, 0, 0, Math.PI * 2);
    }
  };

  // Motion blur: fading copies behind a fast body.
  if (speed > 25 && !e.look.lite) {
    const n = 5;
    const back = clamp(speed * 0.018, 0, 2.2);
    for (let i = n; i >= 1; i--) {
      const k = i / n;
      ctx.save();
      ctx.globalAlpha *= 0.16 * (1 - k * 0.7);
      ctx.fillStyle = c;
      shape(cx - (sx.v / speed) * back * u * k * 2, cy - (sy.v / speed) * back * u * k * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.save();
  if (e.dark) {
    ctx.shadowColor = rgba(c, 0.55);
    ctx.shadowBlur = 22;
  } else {
    ctx.shadowColor = 'rgba(20,30,50,0.28)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
  }
  if (o.shape === 'rect') {
    const W = bw * u * scale;
    const H = bh * u * scale;
    const g = ctx.createLinearGradient(0, cy - H / 2, 0, cy + H / 2);
    g.addColorStop(0, mix(c, 0.28));
    g.addColorStop(0.5, c);
    g.addColorStop(1, mix(c, -0.32));
    ctx.fillStyle = g;
    shape(cx, cy);
    ctx.fill();
    ctx.restore();
    // Top highlight and a crisp edge.
    ctx.save();
    shape(cx, cy);
    ctx.clip();
    const hl = ctx.createLinearGradient(0, cy - H / 2, 0, cy - H / 2 + Math.min(H * 0.45, 18));
    hl.addColorStop(0, 'rgba(255,255,255,0.35)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl;
    ctx.fillRect(cx - W / 2, cy - H / 2, W, H);
    ctx.restore();
    shape(cx, cy);
    ctx.strokeStyle = mix(c, -0.45, 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    const r = (Math.max(bw, bh) * u * scale) / 2;
    const ry = (bh * u * scale) / 2;
    const rx = (bw * u * scale) / 2;
    const g = ctx.createRadialGradient(cx - rx * 0.35, cy - ry * 0.4, r * 0.05, cx, cy, r);
    g.addColorStop(0, mix(c, 0.6));
    g.addColorStop(0.35, mix(c, 0.12));
    g.addColorStop(0.8, c);
    g.addColorStop(1, mix(c, -0.4));
    ctx.fillStyle = g;
    shape(cx, cy);
    ctx.fill();
    ctx.restore();
    // Specular glint and a rim light.
    ctx.save();
    ctx.globalAlpha *= 0.75;
    const gr = Math.min(rx, ry);
    const gx = cx - rx * 0.38;
    const gy = cy - ry * 0.45;
    const sg = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr * 0.35);
    sg.addColorStop(0, 'rgba(255,255,255,0.9)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(gx, gy, gr * 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(0.5, rx - 0.5), Math.max(0.5, ry - 0.5), 0, 0, Math.PI * 2);
    ctx.strokeStyle = e.dark ? 'rgba(255,255,255,0.12)' : mix(c, -0.5, 0.35);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  if (o.label) {
    const W = bw * u;
    const H = bh * u;
    const size = clamp(u * 1.9, 11, 22);
    ctx.font = `600 ${size}px ${e.look.font}`;
    const fits = ctx.measureText(o.label).width < W * 0.86 && H > size * 1.6;
    if (fits) label(e, o.label, cx, cy, size, luminance(c) > 0.6 ? 'rgba(10,14,20,0.85)' : 'rgba(255,255,255,0.95)');
    else {
      // Keep outside labels inside the stage.
      const tw = ctx.measureText(o.label).width;
      const lx = clamp(cx, e.ox + tw / 2 + 4, e.ox + SCENE_W * u - tw / 2 - 4);
      let ly = cy + H / 2 + size * 0.95;
      if (ly > e.oy + SCENE_H * u - size * 0.6) ly = cy - H / 2 - size * 0.8;
      label(e, o.label, lx, ly, size, e.dark ? 'rgba(235,240,250,0.88)' : 'rgba(20,24,32,0.78)');
    }
  }
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawLine(e: Env, co: CompiledObject) {
  const o = co.obj as Extract<SceneObject, { type: 'line' }>;
  const { ctx, scope, u } = e;
  const x1 = X(e, co.f.x1!(scope));
  const y1 = Y(e, co.f.y1!(scope));
  let x2 = X(e, co.f.x2!(scope));
  let y2 = Y(e, co.f.y2!(scope));
  const lw = Math.max(1, clamp(co.f.width!(scope), 0.05, 4) * u);
  const c = colorOf(o);
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 0.5) return;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const head = Math.min(len * 0.6, Math.max(u * 1.8, lw * 3.6));
  const tipX = x2;
  const tipY = y2;
  if (o.arrow) {
    x2 -= ux * head * 0.8;
    y2 -= uy * head * 0.8;
  }
  ctx.save();
  if (e.dark) {
    ctx.shadowColor = rgba(c, 0.6);
    ctx.shadowBlur = 10;
  } else {
    ctx.shadowColor = 'rgba(20,30,50,0.18)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
  }
  const g = ctx.createLinearGradient(x1, y1, x2, y2);
  g.addColorStop(0, mix(c, 0.12));
  g.addColorStop(1, c);
  ctx.strokeStyle = g;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  if (o.arrow) {
    const hw = head * 0.55;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - ux * head - uy * hw, tipY - uy * head + ux * hw);
    ctx.quadraticCurveTo(tipX - ux * head * 0.75, tipY - uy * head * 0.75, tipX - ux * head + uy * hw, tipY - uy * head - ux * hw);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawField(e: Env, co: CompiledObject, st: ObjState, r: LabRenderer, sources: CompiledObject[]) {
  const o = co.obj as Extract<SceneObject, { type: 'field' }>;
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
    ctx.save();
    ctx.globalCompositeOperation = e.dark ? 'lighter' : 'source-over';
    const g = ctx.createRadialGradient(X(e, sx), Y(e, sy), 0, X(e, sx), Y(e, sy), R);
    const a = clamp(0.25 + 0.5 * ks, 0, 0.85);
    g.addColorStop(0, mix(c, 0.35, a));
    g.addColorStop(0.35, rgba(c, a * 0.6));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(X(e, sx) - R, Y(e, sy) - R, R * 2, R * 2);
    ctx.restore();
    // Shimmering isotherms drifting outward.
    ctx.save();
    ctx.strokeStyle = rgba(c, 0.22 * clamp(ks + 0.2, 0, 1));
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const ph = (time * 0.25 + i / 4) % 1;
      ctx.beginPath();
      ctx.ellipse(X(e, sx), Y(e, sy), R * ph, R * ph * (0.96 + 0.04 * Math.sin(time * 2 + i)), 0, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(c, 0.25 * (1 - ph) * clamp(ks + 0.2, 0, 1));
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (o.kind === 'arrows') {
    const step = e.look.lite ? 7 : 5;
    ctx.save();
    ctx.fillStyle = c;
    ctx.strokeStyle = c;
    for (let gx = step / 2; gx < SCENE_W; gx += step) {
      for (let gy = step / 2; gy < SCENE_H; gy += step) {
        const dx = gx - sx;
        const dy = gy - sy;
        const d = Math.hypot(dx, dy);
        if (d < 3) continue;
        const m = clamp((ks * 120) / (d * d), 0, 1);
        if (m < 0.03) continue;
        const L = (1 + 3 * m) * u * (step / 5);
        const ax = dx / d;
        const ay = dy / d;
        const px = X(e, gx);
        const py = Y(e, gy);
        const pulse = 0.85 + 0.15 * Math.sin(time * 3 - d * 0.35);
        ctx.globalAlpha = clamp(0.15 + 0.85 * m, 0, 1) * pulse;
        ctx.lineWidth = Math.max(1, u * 0.22);
        ctx.beginPath();
        ctx.moveTo(px - ax * L * 0.5, py - ay * L * 0.5);
        ctx.lineTo(px + ax * L * 0.25, py + ay * L * 0.25);
        ctx.stroke();
        const hw = L * 0.28;
        ctx.beginPath();
        ctx.moveTo(px + ax * L * 0.5, py + ay * L * 0.5);
        ctx.lineTo(px + ax * L * 0.1 - ay * hw, py + ay * L * 0.1 + ax * hw);
        ctx.lineTo(px + ax * L * 0.1 + ay * hw, py + ay * L * 0.1 - ax * hw);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    sourceGlow(e, sx, sy, c, ks);
    return;
  }

  // lines: trace once for all line sources, draw from the first one only.
  if (sources[0] !== co) return;
  const { lines, pts } = r.fieldLines(e, sources);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const total = pts.length ? lines.length / pts.length : 1;
  lines.forEach((ln, i) => {
    const p = pts[Math.min(pts.length - 1, Math.floor(i / Math.max(1, total)))] ?? pts[0];
    if (!p || ln.length < 4) return;
    const strength = clamp(p.k, 0, 1.5);
    ctx.beginPath();
    ctx.moveTo(X(e, ln[0]!), Y(e, ln[1]!));
    for (let j = 2; j < ln.length; j += 2) ctx.lineTo(X(e, ln[j]!), Y(e, ln[j + 1]!));
    ctx.strokeStyle = rgba(p.color, (e.dark ? 0.32 : 0.42) + 0.25 * strength / 1.5);
    ctx.lineWidth = Math.max(1, u * 0.16);
    if (e.dark && !e.look.lite) {
      ctx.shadowColor = rgba(p.color, 0.6);
      ctx.shadowBlur = 6;
    }
    ctx.stroke();
    // Flow: short bright dashes travelling along the line.
    ctx.shadowBlur = 0;
    ctx.setLineDash([u * 0.9, u * 5]);
    ctx.lineDashOffset = -time * u * (3 + 6 * strength);
    ctx.strokeStyle = e.dark ? mix(p.color, 0.55, 0.85) : mix(p.color, -0.15, 0.85);
    ctx.lineWidth = Math.max(1.4, u * 0.28);
    ctx.stroke();
    ctx.setLineDash([]);
  });
  ctx.restore();
  for (const p of pts) sourceGlow(e, p.x, p.y, p.color, p.k);
}

function sourceGlow(e: Env, x: number, y: number, c: string, k: number) {
  const { ctx, u } = e;
  const R = (2.5 + 3 * clamp(k, 0, 1.5)) * u;
  ctx.save();
  if (e.dark) ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(X(e, x), Y(e, y), 0, X(e, x), Y(e, y), R);
  g.addColorStop(0, rgba(c, 0.9));
  g.addColorStop(0.3, rgba(c, 0.35));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(X(e, x), Y(e, y), R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawWave(e: Env, co: CompiledObject, appear: number) {
  const o = co.obj as Extract<SceneObject, { type: 'wave' }>;
  const { ctx, scope, u, time, w } = e;
  const A = co.f.amplitude!(scope) * appear;
  const lambda = Math.max(0.5, Math.abs(co.f.wavelength!(scope)));
  const v = co.f.speed!(scope);
  const y0 = co.f.y!(scope);
  const c = colorOf(o);
  const step = e.look.lite ? 4 : 2;
  const pts: number[] = [];
  for (let px = 0; px <= w + step; px += step) {
    const x = (px - e.ox) / u;
    const y = y0 + A * Math.sin(((x - v * time) / lambda) * Math.PI * 2);
    pts.push(px, Y(e, y));
  }
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!);
  };
  // Soft fill between the wave and its rest line.
  ctx.save();
  path();
  ctx.lineTo(w, Y(e, y0));
  ctx.lineTo(0, Y(e, y0));
  ctx.closePath();
  const top = Y(e, y0 - Math.abs(A));
  const bot = Y(e, y0 + Math.abs(A));
  const g = ctx.createLinearGradient(0, top, 0, bot);
  g.addColorStop(0, rgba(c, 0.16));
  g.addColorStop(0.5, rgba(c, 0.02));
  g.addColorStop(1, rgba(c, 0.16));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  // Rest line.
  ctx.save();
  ctx.setLineDash([4, 6]);
  ctx.strokeStyle = e.dark ? 'rgba(255,255,255,0.14)' : 'rgba(20,30,50,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, Y(e, y0));
  ctx.lineTo(w, Y(e, y0));
  ctx.stroke();
  ctx.restore();
  // Glow, body and a bright core.
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (!e.look.lite) {
    ctx.shadowColor = rgba(c, e.dark ? 0.8 : 0.35);
    ctx.shadowBlur = e.dark ? 16 : 8;
  }
  path();
  ctx.strokeStyle = c;
  ctx.lineWidth = Math.max(2, u * 0.45);
  ctx.stroke();
  ctx.shadowBlur = 0;
  path();
  ctx.strokeStyle = mix(c, 0.55, 0.9);
  ctx.lineWidth = Math.max(1, u * 0.14);
  ctx.stroke();
  ctx.restore();
}

function drawParticles(e: Env, co: CompiledObject, st: ObjState) {
  const o = co.obj as Extract<SceneObject, { type: 'particles' }>;
  const { ctx, scope, u, dt } = e;
  const n = clamp(Math.round(o.count ?? 60), 1, 400);
  const rx = co.f.rx!(scope);
  const ry = co.f.ry!(scope);
  const rw = Math.max(1, co.f.rw!(scope));
  const rh = Math.max(1, co.f.rh!(scope));
  const speed = Math.max(0, co.f.speed!(scope));
  const spread = clamp(co.f.spread!(scope), 0, 1);
  const c = colorOf(o);
  if (!st.parts || st.parts.length !== n * 4) {
    const rnd = seeded(n * 31 + 7);
    st.parts = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      st.parts[i * 4] = rnd();
      st.parts[i * 4 + 1] = rnd();
      st.parts[i * 4 + 2] = rnd() * Math.PI * 2;
      // Speeds spread like a gas: most near the mean, a few fast.
      st.parts[i * 4 + 3] = 0.45 + Math.pow(rnd(), 1.6) * 1.3;
    }
  }
  const P = st.parts;
  const rad = clamp(1.5 - n / 330, 0.45, 1.3);
  const sprite = particleSprite(c, e.dark);
  const blur = speed > 18 && !e.look.lite;
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    let a = P[j + 2]!;
    a += (Math.random() - 0.5) * spread * 18 * dt;
    const v = speed * P[j + 3]!;
    let x = P[j]! + (Math.cos(a) * v * dt) / rw;
    let y = P[j + 1]! + (Math.sin(a) * v * dt) / rh;
    if (x < 0) { x = -x; a = Math.PI - a; }
    if (x > 1) { x = 2 - x; a = Math.PI - a; }
    if (y < 0) { y = -y; a = -a; }
    if (y > 1) { y = 2 - y; a = -a; }
    P[j] = clamp(x, 0, 1);
    P[j + 1] = clamp(y, 0, 1);
    P[j + 2] = a;
    const px = X(e, rx + P[j]! * rw);
    const py = Y(e, ry + P[j + 1]! * rh);
    const r = rad * u;
    if (blur) {
      const tail = clamp(v * 0.035, 0, 3) * u;
      ctx.strokeStyle = rgba(c, 0.25);
      ctx.lineWidth = r * 1.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - Math.cos(a) * tail, py - Math.sin(a) * tail);
      ctx.stroke();
    }
    if (sprite) {
      const s = e.dark ? r * 4.6 : r * 2.3;
      ctx.drawImage(sprite, px - s / 2, py - s / 2, s, s);
    } else {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawLiquid(e: Env, co: CompiledObject, st: ObjState) {
  const o = co.obj as Extract<SceneObject, { type: 'liquid' }>;
  const { ctx, scope, u, dt, time } = e;
  const target = clamp(co.f.level!(scope), 0, 1);
  if (!st.sp) st.sp = [{ x: target, v: 0 }];
  const lv = st.sp[0]!;
  spring(lv, target, dt, 7, 0.55);
  const level = clamp(lv.x, 0, 1);
  const cxs = co.f.x!(scope);
  const ws = Math.max(2, Math.abs(co.f.w!(scope)));
  const c = colorOf(o);
  const left = X(e, cxs);
  const right = X(e, cxs + ws);
  const W = right - left;
  const floor = Y(e, SCENE_H) - u * 0.6;
  const topGlass = Y(e, SCENE_H * 0.08);
  const r = Math.min(W * 0.12, u * 2);
  const surface = floor - level * (floor - topGlass) * 0.995;
  // Slosh: ripple grows with how fast the level is moving.
  const slosh = clamp(Math.abs(lv.v) * 40, 0, u * 1.6);

  // Glass back.
  ctx.save();
  roundedBottom(ctx, left, topGlass, W, floor - topGlass, r);
  ctx.fillStyle = e.dark ? 'rgba(180,210,255,0.05)' : 'rgba(255,255,255,0.35)';
  ctx.fill();
  ctx.restore();

  // Liquid.
  ctx.save();
  roundedBottom(ctx, left + 1.5, topGlass, W - 3, floor - topGlass - 1.5, r);
  ctx.clip();
  const g = ctx.createLinearGradient(0, surface, 0, floor);
  g.addColorStop(0, mix(c, 0.25, 0.82));
  g.addColorStop(1, mix(c, -0.35, 0.95));
  ctx.fillStyle = g;
  ctx.beginPath();
  const seg = 24;
  for (let i = 0; i <= seg; i++) {
    const k = i / seg;
    const x = left + k * W;
    const meniscus = Math.pow(Math.abs(k - 0.5) * 2, 6) * u * 0.6;
    const y = surface - meniscus + Math.sin(k * Math.PI * 2 + time * 3.2) * slosh * 0.5 + Math.sin(k * 9 - time * 2) * u * 0.06;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(right, floor + 2);
  ctx.lineTo(left, floor + 2);
  ctx.closePath();
  ctx.fill();
  // Light through the liquid.
  const lg = ctx.createLinearGradient(left, 0, right, 0);
  lg.addColorStop(0, 'rgba(255,255,255,0)');
  lg.addColorStop(0.22, 'rgba(255,255,255,0.18)');
  lg.addColorStop(0.32, 'rgba(255,255,255,0)');
  lg.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = lg;
  ctx.fillRect(left, surface, W, floor - surface);
  // Surface sheen.
  ctx.strokeStyle = mix(c, 0.65, 0.9);
  ctx.lineWidth = Math.max(1, u * 0.18);
  ctx.beginPath();
  ctx.moveTo(left + W * 0.04, surface - u * 0.05);
  ctx.lineTo(right - W * 0.04, surface - u * 0.05);
  ctx.stroke();
  // Rising bubbles.
  if (!e.look.lite && level > 0.04) {
    st.bubbles ??= [];
    if (st.bubbles.length < 8 && Math.random() < dt * 3) st.bubbles.push({ x: Math.random(), y: floor, r: (0.2 + Math.random() * 0.35) * u, v: (4 + Math.random() * 5) * u });
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    st.bubbles = st.bubbles.filter((b) => {
      b.y -= b.v * dt;
      if (b.y < surface + b.r) return false;
      ctx.beginPath();
      ctx.arc(left + 4 + b.x * (W - 8) + Math.sin(b.y * 0.08) * 2, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      return true;
    });
  }
  ctx.restore();

  // Glass walls with highlights.
  ctx.save();
  roundedBottom(ctx, left, topGlass, W, floor - topGlass, r);
  const wg = ctx.createLinearGradient(left, 0, right, 0);
  const edge = e.dark ? 'rgba(210,230,255,0.55)' : 'rgba(90,110,140,0.55)';
  wg.addColorStop(0, edge);
  wg.addColorStop(0.08, e.dark ? 'rgba(210,230,255,0.15)' : 'rgba(120,140,170,0.2)');
  wg.addColorStop(0.92, e.dark ? 'rgba(210,230,255,0.15)' : 'rgba(120,140,170,0.2)');
  wg.addColorStop(1, edge);
  ctx.strokeStyle = wg;
  ctx.lineWidth = Math.max(1.5, u * 0.3);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(left + W * 0.1, topGlass + u * 1.5, Math.max(1.5, W * 0.035), floor - topGlass - u * 4);
  // Rim.
  ctx.strokeStyle = edge;
  ctx.lineWidth = Math.max(1.5, u * 0.35);
  ctx.beginPath();
  ctx.moveTo(left - u * 0.6, topGlass);
  ctx.lineTo(right + u * 0.6, topGlass);
  ctx.stroke();
  // Graduations.
  ctx.strokeStyle = e.dark ? 'rgba(220,235,255,0.45)' : 'rgba(40,55,80,0.45)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 10; i++) {
    const y = floor - (i / 10) * (floor - topGlass);
    const L = i % 5 === 0 ? W * 0.22 : W * 0.12;
    ctx.beginPath();
    ctx.moveTo(right - L, Math.round(y) + 0.5);
    ctx.lineTo(right - 2, Math.round(y) + 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

function roundedBottom(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + h - r);
  ctx.arcTo(x, y + h, x + r, y + h, r);
  ctx.lineTo(x + w - r, y + h);
  ctx.arcTo(x + w, y + h, x + w, y + h - r, r);
  ctx.lineTo(x + w, y);
}

function niceStep(range: number, count: number) {
  const raw = range / count;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m >= 5 ? 10 : m >= 2 ? 5 : m >= 1 ? 2 : 1) * p;
}
function tickText(v: number) {
  const a = Math.abs(v);
  if (a >= 10000) return `${Math.round(v / 1000)}k`;
  if (a >= 100 || Number.isInteger(v)) return String(Math.round(v));
  return v.toFixed(a >= 10 ? 0 : 1);
}

function drawGauge(e: Env, co: CompiledObject, st: ObjState, appear: number) {
  const o = co.obj as Extract<SceneObject, { type: 'gauge' }>;
  const { ctx, scope, u, dt } = e;
  const min = Number.isFinite(o.min) ? o.min : 0;
  const max = Number.isFinite(o.max) && o.max !== min ? o.max : min + 1;
  const value = co.f.value!(scope);
  const frac = clamp((value - min) / (max - min), -0.03, 1.03);
  if (!st.sp) st.sp = [{ x: 0, v: 0 }];
  // A real needle: slightly underdamped so it settles with a small overshoot.
  spring(st.sp[0]!, frac * appear, dt, 14, 0.5);
  const f = st.sp[0]!.x;
  const cx = X(e, co.f.x!(scope));
  const cy = Y(e, co.f.y!(scope));
  const R = 8 * u * (0.9 + 0.1 * appear);
  const a0 = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  const ang = (k: number) => a0 + sweep * k;

  // Bezel and face.
  ctx.save();
  ctx.shadowColor = e.dark ? 'rgba(0,0,0,0.6)' : 'rgba(20,30,50,0.25)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  const bz = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
  bz.addColorStop(0, e.dark ? '#5a6272' : '#ffffff');
  bz.addColorStop(1, e.dark ? '#1b1f27' : '#b9c1cc');
  ctx.fillStyle = bz;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const face = ctx.createRadialGradient(cx, cy - R * 0.4, R * 0.1, cx, cy, R);
  face.addColorStop(0, e.dark ? '#232a37' : '#ffffff');
  face.addColorStop(1, e.dark ? '#0d1118' : '#e8ecf1');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();

  const ink = e.dark ? 'rgba(230,236,245,0.9)' : 'rgba(22,28,38,0.85)';
  const accent = e.dark ? '#5aa9ff' : '#0a5ad4';
  // Track and value arc.
  ctx.lineCap = 'round';
  ctx.lineWidth = R * 0.07;
  ctx.strokeStyle = e.dark ? 'rgba(255,255,255,0.08)' : 'rgba(20,30,50,0.08)';
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.8, ang(0), ang(1));
  ctx.stroke();
  ctx.save();
  if (e.dark) {
    ctx.shadowColor = rgba(accent, 0.8);
    ctx.shadowBlur = 10;
  }
  ctx.strokeStyle = accent;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.8, ang(0), ang(clamp(f, 0, 1)));
  ctx.stroke();
  ctx.restore();

  // Ticks and numbers.
  const stepV = niceStep(max - min, 4);
  const minor = stepV / 5;
  ctx.strokeStyle = ink;
  const first = Math.ceil(min / minor - 1e-9) * minor;
  for (let v = first, n = 0; v <= max + 1e-9 && n < 80; v += minor, n++) {
    const k = (v - min) / (max - min);
    const major = Math.abs(v / stepV - Math.round(v / stepV)) < 1e-6;
    const a = ang(k);
    const r1 = R * 0.9;
    const r2 = major ? R * 0.68 : R * 0.76;
    ctx.lineWidth = major ? Math.max(1.2, R * 0.025) : Math.max(0.8, R * 0.012);
    ctx.globalAlpha = (major ? 1 : 0.55) * appear;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
    // Numbers only on larger dials, and never near the ends where the value sits.
    if (major && R >= 64 && k > 0.12 && k < 0.88) label(e, tickText(Math.round(v / stepV) * stepV), cx + Math.cos(a) * R * 0.54, cy + Math.sin(a) * R * 0.54, R * 0.1, ink, 500);
  }
  ctx.globalAlpha = appear;

  // Value centred in the lower face; the label sits below the dial.
  label(e, Number.isFinite(value) ? tickText(value) : '-', cx, cy + R * 0.56, R * 0.2, ink, 650);
  if (o.label) {
    const ls = clamp(R * 0.15, 8, 18);
    ctx.font = `600 ${ls}px ${e.look.font}`;
    const tw = ctx.measureText(o.label).width;
    const lx = clamp(cx, e.ox + tw / 2 + 4, e.ox + SCENE_W * u - tw / 2 - 4);
    const ly = Math.min(cy + R * 1.08 + ls, e.oy + SCENE_H * u - ls * 0.7);
    label(e, o.label, lx, ly, ls, e.dark ? 'rgba(225,232,244,0.82)' : 'rgba(30,38,50,0.78)', 600);
  }

  // Needle.
  const na = ang(f);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#e5484d';
  ctx.beginPath();
  const tipX = cx + Math.cos(na) * R * 0.86;
  const tipY = cy + Math.sin(na) * R * 0.86;
  const bw = R * 0.045;
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(cx + Math.cos(na + Math.PI / 2) * bw - Math.cos(na) * R * 0.15, cy + Math.sin(na + Math.PI / 2) * bw - Math.sin(na) * R * 0.15);
  ctx.lineTo(cx + Math.cos(na - Math.PI / 2) * bw - Math.cos(na) * R * 0.15, cy + Math.sin(na - Math.PI / 2) * bw - Math.sin(na) * R * 0.15);
  ctx.closePath();
  ctx.fill();
  const cap = ctx.createRadialGradient(cx - R * 0.02, cy - R * 0.03, 0, cx, cy, R * 0.09);
  cap.addColorStop(0, e.dark ? '#9aa3b2' : '#ffffff');
  cap.addColorStop(1, e.dark ? '#2a303b' : '#8a94a3');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Glass reflection.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  const gl = ctx.createLinearGradient(cx, cy - R, cx, cy);
  gl.addColorStop(0, 'rgba(255,255,255,0.14)');
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gl;
  ctx.beginPath();
  ctx.ellipse(cx, cy - R * 0.45, R * 0.95, R * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTrail(e: Env, co: CompiledObject, st: ObjState) {
  const o = co.obj as Extract<SceneObject, { type: 'trail' }>;
  const { ctx, scope, u, time } = e;
  const x = co.f.x!(scope);
  const y = co.f.y!(scope);
  st.hist ??= [];
  const hist = st.hist;
  if (st.lastSample === undefined || time - st.lastSample >= 1 / 60 || e.dt === 0) {
    const last = hist[hist.length - 1];
    if (!last || last.x !== x || last.y !== y) hist.push({ x, y });
    st.lastSample = time;
    if (hist.length > 180) hist.splice(0, hist.length - 180);
  }
  if (hist.length < 2) return;
  const c = colorOf(o);
  ctx.save();
  ctx.lineCap = 'round';
  if (e.dark && !e.look.lite) {
    ctx.shadowColor = rgba(c, 0.7);
    ctx.shadowBlur = 8;
  }
  for (let i = 1; i < hist.length; i++) {
    const k = i / hist.length;
    const a = hist[i - 1]!;
    const b = hist[i]!;
    ctx.strokeStyle = rgba(c, Math.pow(k, 1.6) * 0.9);
    ctx.lineWidth = Math.max(1, u * (0.08 + 0.32 * k));
    ctx.beginPath();
    ctx.moveTo(X(e, a.x), Y(e, a.y));
    ctx.lineTo(X(e, b.x), Y(e, b.y));
    ctx.stroke();
  }
  const head = hist[hist.length - 1]!;
  ctx.fillStyle = mix(c, 0.4);
  ctx.beginPath();
  ctx.arc(X(e, head.x), Y(e, head.y), Math.max(2, u * 0.45), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
