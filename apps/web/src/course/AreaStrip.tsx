// A live, pointer-reactive band of science for each area page: real fields, molecules, waves, breath and
// tremors drawn on a 2D canvas. One still frame when motion is reduced; paused while off screen.
import { useEffect, useRef } from 'react';
import type { CourseId } from '../experiences/registry';

interface Palette { ink: string; accent: string }
interface Pointer { x: number; y: number; on: boolean }
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, p: Pointer, c: Palette) => void;
type Scene = (w: number, h: number) => Draw;

const rgba = (hex: string, a: number) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Iron filings around two magnet poles; the pointer is a third pole. */
const forces: Scene = () => (ctx, w, h, t, p, c) => {
  const gap = w < 600 ? 13 : 15;
  const sep = w * (0.17 + 0.03 * Math.sin(t * 0.6));
  const poles = [
    { x: w / 2 - sep, y: h / 2, q: 1 },
    { x: w / 2 + sep, y: h / 2, q: -1 },
  ];
  if (p.on) poles.push({ x: p.x, y: p.y, q: 0.9 });
  const buckets: Path2D[] = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
  const hot = new Path2D();
  for (let y = gap / 2; y < h; y += gap) {
    for (let x = gap / 2; x < w; x += gap) {
      let bx = 0, by = 0, near = Infinity;
      for (const o of poles) {
        const dx = x - o.x, dy = y - o.y;
        const r2 = dx * dx + dy * dy + 60;
        const k = o.q / (r2 * Math.sqrt(r2));
        bx += dx * k; by += dy * k;
        near = Math.min(near, r2);
      }
      const mag = Math.hypot(bx, by) || 1e-9;
      const len = gap * 0.36;
      const ux = (bx / mag) * len, uy = (by / mag) * len;
      const s = Math.max(0, Math.min(1, (Math.log10(mag) + 6.2) / 2.6));
      const path = near < 2200 ? hot : buckets[Math.min(3, Math.floor(s * 4))]!;
      path.moveTo(x - ux, y - uy);
      path.lineTo(x + ux, y + uy);
    }
  }
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.25;
  buckets.forEach((b, i) => { ctx.strokeStyle = rgba(c.ink, 0.07 + i * 0.1); ctx.stroke(b); });
  ctx.strokeStyle = rgba(c.accent, 0.8);
  ctx.stroke(hot);
  // Field lines traced from the north pole, over the filings.
  const field = (x: number, y: number) => {
    let bx = 0, by = 0;
    for (const o of poles) {
      const dx = x - o.x, dy = y - o.y;
      const r2 = dx * dx + dy * dy + 60;
      const k = o.q / (r2 * Math.sqrt(r2));
      bx += dx * k; by += dy * k;
    }
    return [bx, by] as const;
  };
  const lines = new Path2D();
  const n0 = poles[0]!, s0 = poles[1]!;
  const count = 18;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.17;
    let x = n0.x + Math.cos(a) * 9, y = n0.y + Math.sin(a) * 9;
    lines.moveTo(x, y);
    for (let step = 0; step < 520; step++) {
      const [bx, by] = field(x, y);
      const m = Math.hypot(bx, by) || 1e-9;
      x += (bx / m) * 4; y += (by / m) * 4;
      lines.lineTo(x, y);
      if (x < -40 || x > w + 40 || y < -40 || y > h + 40) break;
      if (Math.hypot(x - s0.x, y - s0.y) < 7) break;
    }
  }
  ctx.strokeStyle = rgba(c.accent, 0.55);
  ctx.lineWidth = 1.25;
  ctx.stroke(lines);
  for (const o of poles.slice(0, 2)) {
    ctx.fillStyle = rgba(o.q > 0 ? c.accent : c.ink, 0.14);
    ctx.beginPath(); ctx.arc(o.x, o.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = o.q > 0 ? c.accent : c.ink;
    ctx.beginPath(); ctx.arc(o.x, o.y, 5, 0, Math.PI * 2); ctx.fill();
  }
};

/** Molecules: a cold lattice on the left that melts into a hot gas on the right. The pointer adds heat. */
const matter: Scene = (w, h) => {
  const gap = w < 600 ? 16 : 20;
  const parts: { hx: number; hy: number; x: number; y: number; vx: number; vy: number }[] = [];
  for (let y = gap; y < h - gap / 2; y += gap) for (let x = gap; x < w - gap / 2; x += gap) {
    if (Math.random() < 0.18) continue;
    parts.push({ hx: x, hy: y, x, y, vx: 0, vy: 0 });
  }
  let last = 0;
  return (ctx, W, H, t, p, c) => {
    const dt = Math.max(0, Math.min(0.05, last ? t - last : 0.016));
    last = t;
    const hotBody = new Path2D(), body = new Path2D();
    for (const q of parts) {
      let T = Math.max(0, Math.min(1, (q.x / W - 0.3) / 0.6));
      if (p.on) T = Math.min(1, T + Math.max(0, 1 - Math.hypot(q.x - p.x, q.y - p.y) / 140));
      const kick = 40 + 520 * T * T;
      q.vx += (Math.random() - 0.5) * kick * dt * 6;
      q.vy += (Math.random() - 0.5) * kick * dt * 6;
      const spring = 30 * (1 - T) * (1 - T);
      q.vx += (q.hx - q.x) * spring * dt;
      q.vy += (q.hy - q.y) * spring * dt;
      q.vx *= 1 - 2.2 * dt; q.vy *= 1 - 2.2 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.x < 4 || q.x > W - 4) { q.vx *= -1; q.x = Math.max(4, Math.min(W - 4, q.x)); }
      if (q.y < 4 || q.y > H - 4) { q.vy *= -1; q.y = Math.max(4, Math.min(H - 4, q.y)); }
      const r = 2.6;
      const path = T > 0.6 ? hotBody : body;
      path.moveTo(q.x + r, q.y);
      path.arc(q.x, q.y, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = rgba(c.ink, 0.55); ctx.fill(body);
    ctx.fillStyle = rgba(c.accent, 0.9); ctx.fill(hotBody);
  };
};

/** Layered travelling waves that interfere; the pointer raises the pitch where it is. */
const sound: Scene = () => (ctx, w, h, t, p, c) => {
  const mid = h / 2;
  const lines = 14;
  ctx.lineWidth = 1.25;
  for (let i = 0; i < lines; i++) {
    const f = 0.009 + i * 0.0011;
    const amp = h * (0.06 + 0.34 * (1 - i / lines));
    ctx.beginPath();
    for (let x = 0; x <= w; x += 3) {
      const env = Math.sin((Math.PI * x) / w) ** 2;
      const bend = p.on ? Math.exp(-(((x - p.x) / 120) ** 2)) : 0;
      const y = mid + env * amp * Math.sin(x * f * (1 + bend * 1.6) - t * (1.6 + i * 0.22) + i * 0.7) * Math.cos(t * 0.4 + i);
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i === 0 ? rgba(c.accent, 0.95) : rgba(c.ink, 0.06 + 0.26 * (1 - i / lines));
    ctx.lineWidth = i === 0 ? 2 : 1.25;
    ctx.stroke();
  }
};

/** Breath plumes: puffs of carbon dioxide rising and curling; the pointer is a breeze that pushes them aside. */
const air: Scene = (w) => {
  type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; co2: boolean };
  const parts: P[] = [];
  const sources = w < 600 ? [0.3, 0.72] : [0.2, 0.5, 0.8];
  let last = 0;
  return (ctx, W, H, t, p, c) => {
    const dt = Math.max(0, Math.min(0.05, last ? t - last : 0.016));
    last = t;
    sources.forEach((sx, i) => {
      // A steady trickle plus a stronger puff on each exhale.
      const breath = Math.max(0, Math.sin(t * 1.1 + i * 2.1)) ** 2;
      const rate = (W < 600 ? 40 : 70) * (0.35 + breath);
      const n = Math.floor(rate * dt + Math.random());
      for (let k = 0; k < n; k++) {
        parts.push({ x: sx * W + (Math.random() - 0.5) * 24, y: H + 4, vx: (Math.random() - 0.5) * 70, vy: -(45 + Math.random() * 55) * (0.7 + breath * 0.6), life: 0, max: 4.5 + Math.random() * 3, co2: Math.random() < 0.45 });
      }
    });
    if (parts.length > 1400) parts.splice(0, parts.length - 1400);
    const buckets = [new Path2D(), new Path2D(), new Path2D()];
    const hot = [new Path2D(), new Path2D(), new Path2D()];
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i]!;
      q.life += dt;
      if (q.life > q.max || q.y < -10) { parts.splice(i, 1); continue; }
      // A gentle swirling flow; plumes widen and slow as they rise.
      const swirl = Math.sin(q.y * 0.022 + t * 0.9 + q.x * 0.004) * 42 + Math.cos(q.x * 0.016 - t * 0.6) * 22;
      q.vx += swirl * dt; q.vy *= 1 - 0.18 * dt; q.vx *= 1 - 0.5 * dt;
      if (p.on) {
        const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d < 150) { const k = (1 - d / 150) * 900 * dt; q.vx += (dx / d) * k; q.vy += (dy / d) * k; }
      }
      q.x += q.vx * dt; q.y += q.vy * dt;
      const fade = Math.min(1, q.life * 3) * (1 - q.life / q.max);
      const bi = Math.min(2, Math.floor(fade * 3));
      const r = q.co2 ? 2.4 : 1.6;
      const path = (q.co2 ? hot : buckets)[bi]!;
      path.moveTo(q.x + r, q.y);
      path.arc(q.x, q.y, r, 0, Math.PI * 2);
    }
    buckets.forEach((b, i) => { ctx.fillStyle = rgba(c.ink, 0.12 + i * 0.14); ctx.fill(b); });
    hot.forEach((b, i) => { ctx.fillStyle = rgba(c.accent, 0.25 + i * 0.3); ctx.fill(b); });
  };
};

/** A seismograph: stacked traces that ring as a quake passes through; the pointer sets off a tremor. */
const earth: Scene = () => {
  const quakes: { t0: number; x: number; m: number }[] = [];
  let next = 0.4;
  let poke = 0;
  return (ctx, w, h, t, p, c) => {
    if (t > next) { quakes.push({ t0: t, x: Math.random() * w, m: 0.6 + Math.random() * 0.6 }); next = t + 2.6 + Math.random() * 2; }
    if (p.on && t - poke > 0.9) { quakes.push({ t0: t, x: p.x, m: 1 }); poke = t; }
    while (quakes.length > 6) quakes.shift();
    const rows = 6;
    for (let i = 0; i < rows; i++) {
      const y0 = (h / (rows + 1)) * (i + 1);
      ctx.beginPath();
      for (let x = 0; x <= w; x += 2) {
        let d = Math.sin(x * 0.09 + t * 7 + i) * 0.6;
        for (const q of quakes) {
          const age = t - q.t0 - Math.abs(x - q.x) / 420 - i * 0.05;
          if (age > 0) d += q.m * (1 - Math.exp(-age * 18)) * Math.exp(-age * 1.8) * Math.sin(age * 38) * (h / (rows + 1)) * 0.4;
        }
        if (x === 0) ctx.moveTo(x, y0 + d); else ctx.lineTo(x, y0 + d);
      }
      ctx.strokeStyle = i === 2 ? rgba(c.accent, 0.95) : rgba(c.ink, 0.16 + 0.05 * i);
      ctx.lineWidth = i === 2 ? 1.75 : 1.1;
      ctx.stroke();
    }
  };
};

/** The moment shown as the still frame when motion is reduced. */
const STILL_T = 5;

const SCENES: Record<CourseId, Scene> = {
  'forces-fields': forces,
  'mixing-matter': matter,
  'sound-waves': sound,
  'air-life': air,
  'earth-space': earth,
};

/** Theme colours as #rrggbb (the canvas normalises any CSS colour it understands). */
function readPalette(el: Element, ctx: CanvasRenderingContext2D): Palette {
  const s = getComputedStyle(el);
  const v = (name: string, fb: string) => {
    ctx.fillStyle = fb;
    ctx.fillStyle = s.getPropertyValue(name).trim() || fb;
    return String(ctx.fillStyle);
  };
  return { ink: v('--ink', '#17181b'), accent: v('--ac', '#1d5fe0') };
}

export function AreaStrip({ course }: { course: CourseId }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-reduced-motion');
    const pointer: Pointer = { x: 0, y: 0, on: false };
    let palette = readPalette(canvas, ctx);
    let w = 0, h = 0, draw: Draw | null = null, raf = 0, visible = true;
    let t0 = performance.now();
    const warm = course === 'air-life' ? 4 : 0;

    const frame = (now: number) => {
      raf = 0;
      if (!draw || !w) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      draw(ctx, w, h, reduced ? STILL_T : warm + (now - t0) / 1000, pointer, palette);
      if (!reduced && visible) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (Math.round(r.width) === w && Math.round(r.height) === h) return;
      w = Math.round(r.width); h = Math.round(r.height);
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      draw = SCENES[course](w, h);
      // Run particle scenes forward unseen so the first frame (or the one still frame) already looks alive.
      const ahead = reduced ? (course === 'air-life' || course === 'mixing-matter' ? STILL_T : 0) : warm;
      for (let i = 0; i < ahead * 60; i++) draw(ctx, w, h, i / 60, pointer, palette);
      t0 = performance.now();
      kick();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible) kick(); });
    io.observe(canvas);
    const themeWatch = new MutationObserver(() => { palette = readPalette(canvas, ctx); kick(); });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const move = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; pointer.on = true;
      if (reduced) kick();
    };
    const leave = () => { pointer.on = false; if (reduced) kick(); };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerdown', move);
    canvas.addEventListener('pointerleave', leave);
    const up = (e: PointerEvent) => { if (e.pointerType !== 'mouse') leave(); };
    canvas.addEventListener('pointerup', up);
    resize();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect(); themeWatch.disconnect();
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerdown', move);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('pointerup', up);
    };
  }, [course]);

  return <canvas ref={ref} className="strip" aria-hidden="true" />;
}
