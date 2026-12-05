// Drawing for the sonar stage. World units are metres (see model.ts); `Layout` maps them to the screen. In portrait
// the cave turns so the bat calls downward. The echo trace at the bottom is drawn in screen pixels.
import { CAVE, CAVE_HALF, TRACE_MS, WALL_X, type Echo, type Reflector } from './model';

type Ctx = CanvasRenderingContext2D;

export interface Layout {
  portrait: boolean;
  w: number;
  h: number;
  /** Screen position of the world origin (the bat's mouth). */
  ox: number;
  oy: number;
  /** Pixels per metre. */
  s: number;
  /** World rotation on screen (0 landscape, pi/2 portrait). */
  rot: number;
  /** Echo trace box in screen pixels. */
  trace: { x: number; y: number; w: number; h: number };
}

/** World extent shown: from behind the bat to just past the back wall. */
const X0 = -0.75;
const X1 = WALL_X + 0.35;
const Y_HALF = CAVE_HALF + 0.12;

export function makeLayout(w: number, h: number, withTrace = true): Layout {
  const portrait = h > w * 1.05;
  const pad = withTrace ? 14 : 0;
  if (portrait) {
    const top = withTrace ? 104 : 8;
    const th = withTrace ? Math.max(118, Math.min(170, h * 0.2)) : 0;
    const along = h - top - th - pad * 2;
    const s = Math.min(along / (X1 - X0), w / (2 * Y_HALF));
    return {
      portrait,
      w,
      h,
      ox: w / 2,
      oy: top - X0 * s,
      s,
      rot: Math.PI / 2,
      trace: { x: pad, y: h - th - pad, w: w - pad * 2, h: th },
    };
  }
  const th = withTrace ? Math.max(112, Math.min(176, h * 0.22)) : 0;
  const across = h - th - pad * 2;
  const s = Math.min(w / (X1 - X0), across / (2 * Y_HALF));
  const left = (w - (X1 - X0) * s) / 2;
  return {
    portrait,
    w,
    h,
    ox: left - X0 * s,
    oy: across / 2,
    s,
    rot: 0,
    trace: { x: pad + 8, y: h - th - pad, w: w - pad * 2 - 16, h: th },
  };
}

/** World to screen. */
export function toScreen(L: Layout, x: number, y: number): [number, number] {
  return L.portrait ? [L.ox - y * L.s, L.oy + x * L.s] : [L.ox + x * L.s, L.oy + y * L.s];
}

/** Screen to world x (distance along the beam). */
export function worldXAt(L: Layout, sx: number, sy: number): number {
  return L.portrait ? (sy - L.oy) / L.s : (sx - L.ox) / L.s;
}

/** Apply the world transform (call inside save/restore). */
export function enterWorld(ctx: Ctx, L: Layout) {
  ctx.translate(L.ox, L.oy);
  ctx.rotate(L.rot);
  ctx.scale(L.s, L.s);
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---- cave (cached) ----------------------------------------------------------------------------------------------

/** Rugged rock edge between x0 and x1 at depth `y` (sign picks ceiling or floor). */
function rockEdge(ctx: Ctx, x0: number, x1: number, y: number, sign: number, seed: number) {
  const r = rng(seed);
  ctx.beginPath();
  ctx.moveTo(x0, sign * (Y_HALF + 2));
  ctx.lineTo(x0, y);
  let x = x0;
  while (x < x1) {
    const step = 0.12 + r() * 0.3;
    const d = (r() - 0.35) * 0.12;
    ctx.quadraticCurveTo(x + step / 2, y - sign * d * 1.6, x + step, y - sign * d * 0.4);
    x += step;
  }
  ctx.lineTo(x1, sign * (Y_HALF + 2));
  ctx.closePath();
}

function rockFill(ctx: Ctx, y0: number, y1: number, light: string, dark: string) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  return g;
}

/** Paint the whole cave once: air, ceiling, floor, back wall, grain and vignette. */
export function paintCave(L: Layout, dpr: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(L.w * dpr));
  c.height = Math.max(1, Math.round(L.h * dpr));
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(dpr, dpr);
  const { w, h } = L;
  const air = ctx.createRadialGradient(w * 0.35, h * 0.4, 0, w * 0.4, h * 0.45, Math.hypot(w, h) * 0.7);
  air.addColorStop(0, '#223042');
  air.addColorStop(0.55, '#16202e');
  air.addColorStop(1, '#0a0e15');
  ctx.fillStyle = air;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  enterWorld(ctx, L);
  const ceil = -CAVE_HALF;
  const floor = CAVE_HALF;
  rockEdge(ctx, X0 - 2, X1 + 2, ceil, -1, 11);
  ctx.fillStyle = rockFill(ctx, ceil - 0.6, ceil, '#06080c', '#1d2532');
  ctx.fill();
  rockEdge(ctx, X0 - 2, X1 + 2, floor, 1, 23);
  ctx.fillStyle = rockFill(ctx, floor, floor + 0.6, '#222b38', '#07090d');
  ctx.fill();
  // Back wall: a rough vertical face.
  const r = rng(5);
  ctx.beginPath();
  ctx.moveTo(X1 + 3, -Y_HALF - 2);
  ctx.lineTo(WALL_X, -Y_HALF - 2);
  for (let y = -Y_HALF - 0.2; y < Y_HALF + 0.2; y += 0.14 + r() * 0.16) ctx.lineTo(WALL_X + (r() - 0.3) * 0.08, y);
  ctx.lineTo(WALL_X, Y_HALF + 2);
  ctx.lineTo(X1 + 3, Y_HALF + 2);
  ctx.closePath();
  const wg = ctx.createLinearGradient(WALL_X, 0, WALL_X + 0.5, 0);
  wg.addColorStop(0, '#273141');
  wg.addColorStop(1, '#0b0e14');
  ctx.fillStyle = wg;
  ctx.fill();
  ctx.restore();

  // Mineral grain.
  const rr = rng(99);
  const n = Math.round((w * h) / 900);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(200,215,235,${(0.02 + rr() * 0.04).toFixed(3)})`;
    ctx.fillRect(rr() * w, rr() * h, 1, 1);
  }
  const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
  return c;
}

// ---- reflectors -----------------------------------------------------------------------------------------------

/** A tapered limestone spike: from the floor (dir 1) or the ceiling (dir -1), tip at (x, tipY). */
function spike(ctx: Ctx, x: number, tipY: number, dir: number, width: number, lit: number) {
  const base = dir * (CAVE_HALF + 0.15);
  ctx.beginPath();
  ctx.moveTo(x - width, base);
  ctx.bezierCurveTo(x - width * 0.45, base - dir * 0.2, x - width * 0.18, tipY + dir * 0.18, x - 0.015, tipY);
  ctx.quadraticCurveTo(x, tipY - dir * 0.02, x + 0.015, tipY);
  ctx.bezierCurveTo(x + width * 0.2, tipY + dir * 0.22, x + width * 0.5, base - dir * 0.18, x + width, base);
  ctx.closePath();
  const g = ctx.createLinearGradient(x - width, 0, x + width, 0);
  g.addColorStop(0, `rgba(${Math.round(70 + 60 * lit)},${Math.round(80 + 70 * lit)},${Math.round(96 + 80 * lit)},1)`);
  g.addColorStop(0.55, `rgba(${Math.round(38 + 40 * lit)},${Math.round(45 + 46 * lit)},${Math.round(58 + 54 * lit)},1)`);
  g.addColorStop(1, '#141920');
  ctx.fillStyle = g;
  ctx.fill();
}

/** Stalagmite and stalactite, brightening as sound washes over them (lit 0..1 per reflector id). */
export function drawRocks(ctx: Ctx, lit: Record<string, number>) {
  const mite = CAVE[0]!;
  const tite = CAVE[1]!;
  spike(ctx, mite.x, mite.y - 0.12, 1, 0.34, lit[mite.id] ?? 0);
  spike(ctx, tite.x, tite.y + 0.12, -1, 0.3, lit[tite.id] ?? 0);
}

/** Pale wash on a surface the sound just reached. */
export function drawHit(ctx: Ctx, r: Reflector, lit: number, warm = false) {
  if (lit < 0.02) return;
  const R = r.kind === 'wall' ? 0.9 : r.size * 1.6;
  const x = r.kind === 'wall' ? WALL_X : r.x;
  const g = ctx.createRadialGradient(x, r.y, 0, x, r.y, R);
  const col = warm ? '255,214,160' : '170,215,255';
  g.addColorStop(0, `rgba(${col},${(0.22 * lit).toFixed(3)})`);
  g.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - R, r.y - R, R * 2, R * 2);
}

// ---- sound ------------------------------------------------------------------------------------------------------

/**
 * One call: three close, thin wavefronts (a short chirp) spreading in a cone. Radius in metres; px is one screen
 * pixel in metres.
 */
export function drawCall(ctx: Ctx, cx: number, cy: number, r: number, facing: number, spread: number, alpha: number, px: number, rgb: string) {
  if (r <= 0 || alpha <= 0.01) return;
  ctx.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const rr = r - k * 7 * px;
    if (rr <= 0) continue;
    ctx.strokeStyle = `rgba(${rgb},${(alpha * (1 - k * 0.3)).toFixed(3)})`;
    ctx.lineWidth = (k === 0 ? 1.6 : 1.1) * px;
    ctx.beginPath();
    ctx.arc(cx, cy, rr, facing - spread, facing + spread);
    ctx.stroke();
  }
}

// ---- the bat ----------------------------------------------------------------------------------------------------

/**
 * A bat seen from above, flying toward +x, mouth at the origin. `flap` 0..1 is the wingbeat phase (wings fold toward
 * the body and back). Size in metres is the half wingspan.
 */
export function drawBat(ctx: Ctx, size: number, flap: number, px: number, calling: number) {
  const k = 0.62 + 0.38 * Math.cos(flap * Math.PI * 2);
  ctx.save();
  ctx.translate(-0.13 * size, 0);
  ctx.scale(size, size);
  const p = px / size;

  for (const sg of [-1, 1]) {
    const Y = (y: number) => sg * y * k;
    const sh = [0.1, sg * 0.07] as const;
    const wrist = [0.22 - 0.06 * (1 - k), Y(0.52)] as const;
    const t1 = [-0.08, Y(1)] as const;
    const t2 = [-0.3, Y(0.84)] as const;
    const t3 = [-0.4, Y(0.52)] as const;
    const hip = [-0.24, sg * 0.1] as const;
    ctx.beginPath();
    ctx.moveTo(sh[0], sh[1]);
    ctx.quadraticCurveTo(0.24, Y(0.25), wrist[0], wrist[1]);
    ctx.quadraticCurveTo(0.1, Y(0.85), t1[0], t1[1]);
    ctx.quadraticCurveTo(-0.12, Y(0.82), t2[0], t2[1]);
    ctx.quadraticCurveTo(-0.26, Y(0.62), t3[0], t3[1]);
    ctx.quadraticCurveTo(-0.26, Y(0.3), hip[0], hip[1]);
    ctx.closePath();
    const mg = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    mg.addColorStop(0, 'rgba(78,66,66,0.97)');
    mg.addColorStop(1, 'rgba(46,40,44,0.93)');
    ctx.fillStyle = mg;
    ctx.fill();
    // Finger bones.
    ctx.strokeStyle = 'rgba(120,108,110,0.55)';
    ctx.lineWidth = 1.1 * p;
    ctx.beginPath();
    ctx.moveTo(sh[0], sh[1]);
    ctx.lineTo(wrist[0], wrist[1]);
    for (const t of [t1, t2, t3]) {
      ctx.moveTo(wrist[0], wrist[1]);
      ctx.lineTo(t[0], t[1]);
    }
    ctx.stroke();
    // Cool rim light along the leading edge.
    ctx.strokeStyle = 'rgba(170,195,230,0.32)';
    ctx.lineWidth = 1.2 * p;
    ctx.beginPath();
    ctx.moveTo(sh[0], sh[1]);
    ctx.quadraticCurveTo(0.24, Y(0.25), wrist[0], wrist[1]);
    ctx.quadraticCurveTo(0.1, Y(0.85), t1[0], t1[1]);
    ctx.stroke();
  }
  // Tail membrane.
  ctx.beginPath();
  ctx.moveTo(-0.2, -0.09);
  ctx.quadraticCurveTo(-0.38, -0.06, -0.46, 0);
  ctx.quadraticCurveTo(-0.38, 0.06, -0.2, 0.09);
  ctx.closePath();
  ctx.fillStyle = 'rgba(52,45,48,0.95)';
  ctx.fill();
  // Body and head: soft fur.
  const fur = ctx.createRadialGradient(0.02, -0.03, 0.01, 0, 0, 0.3);
  fur.addColorStop(0, '#6d5a50');
  fur.addColorStop(1, '#2e2522');
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.ellipse(-0.04, 0, 0.22, 0.095, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0.2, 0, 0.085, 0.075, 0, 0, Math.PI * 2);
  ctx.fill();
  // Ears.
  ctx.fillStyle = '#3b302d';
  for (const sg of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0.2, sg * 0.03);
    ctx.quadraticCurveTo(0.27, sg * 0.15, 0.33, sg * 0.13);
    ctx.quadraticCurveTo(0.27, sg * 0.07, 0.25, sg * 0.02);
    ctx.closePath();
    ctx.fill();
  }
  // Muzzle, glowing faintly while calling.
  ctx.fillStyle = '#4a3c37';
  ctx.beginPath();
  ctx.ellipse(0.29, 0, 0.04, 0.035, 0, 0, Math.PI * 2);
  ctx.fill();
  if (calling > 0.01) {
    const g = ctx.createRadialGradient(0.33, 0, 0, 0.33, 0, 0.18);
    g.addColorStop(0, `rgba(170,215,255,${(0.35 * calling).toFixed(3)})`);
    g.addColorStop(1, 'rgba(170,215,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0.15, -0.18, 0.36, 0.36);
  }
  ctx.restore();
}

// ---- the moth ---------------------------------------------------------------------------------------------------

/** A small moth seen from above, head toward -x (facing the bat). Size in metres is the half wingspan. */
export function drawMoth(ctx: Ctx, x: number, y: number, size: number, flutter: number, lit: number, px: number) {
  const k = 0.55 + 0.45 * Math.abs(Math.cos(flutter * Math.PI * 2));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  const p = px / size;
  const b = 0.55 + 0.45 * lit;
  const wing = (r: number, g: number, bl: number, a = 1) =>
    `rgba(${Math.round(r * b)},${Math.round(g * b)},${Math.round(bl * b)},${a})`;
  for (const sg of [-1, 1]) {
    // Forewing.
    ctx.beginPath();
    ctx.moveTo(-0.05, sg * 0.05);
    ctx.quadraticCurveTo(-0.35, sg * 0.75 * k, 0.1, sg * 1.0 * k);
    ctx.quadraticCurveTo(0.42, sg * 0.82 * k, 0.28, sg * 0.42 * k);
    ctx.quadraticCurveTo(0.2, sg * 0.15, 0.05, sg * 0.05);
    ctx.closePath();
    const fg = ctx.createLinearGradient(0, 0, 0.1, sg * k);
    fg.addColorStop(0, wing(150, 128, 100));
    fg.addColorStop(1, wing(196, 176, 144));
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = wing(90, 74, 58, 0.6);
    ctx.lineWidth = 0.8 * p;
    ctx.stroke();
    // Hindwing.
    ctx.beginPath();
    ctx.moveTo(0.1, sg * 0.05);
    ctx.quadraticCurveTo(0.5, sg * 0.25 * k, 0.48, sg * 0.55 * k);
    ctx.quadraticCurveTo(0.3, sg * 0.62 * k, 0.15, sg * 0.3 * k);
    ctx.closePath();
    ctx.fillStyle = wing(176, 156, 126);
    ctx.fill();
  }
  ctx.fillStyle = wing(92, 76, 60);
  ctx.beginPath();
  ctx.ellipse(0.12, 0, 0.3, 0.07, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = wing(120, 100, 80, 0.8);
  ctx.lineWidth = 0.9 * p;
  ctx.beginPath();
  ctx.moveTo(-0.16, -0.02);
  ctx.quadraticCurveTo(-0.32, -0.12, -0.4, -0.26);
  ctx.moveTo(-0.16, 0.02);
  ctx.quadraticCurveTo(-0.32, 0.12, -0.4, 0.26);
  ctx.stroke();
  ctx.restore();
}

// ---- echo trace -------------------------------------------------------------------------------------------------

export interface TraceMark {
  echo: Echo;
  label: string;
  highlight: boolean;
}

/**
 * Oscilloscope-style echo trace: received amplitude against time since the call, 0..TRACE_MS. The trace is drawn up
 * to `sweepMs` (the sweep follows the slowed sound); echoes already received show as pulses, labelled.
 */
export function drawTrace(ctx: Ctx, box: Layout['trace'], marks: TraceMark[], sweepMs: number, noise: Float32Array, fade: number) {
  const { x, y, w, h } = box;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fillStyle = 'rgba(8,11,17,0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const padL = 14;
  const padR = 14;
  const padT = 26;
  const padB = 24;
  const gx = x + padL;
  const gw = w - padL - padR;
  const gy = y + padT;
  const gh = h - padT - padB;
  const base = gy + gh;
  const mx = (ms: number) => gx + (ms / TRACE_MS) * gw;

  // Grid and time axis.
  ctx.font = '500 11px system-ui, "Segoe UI", sans-serif';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(160,190,220,0.1)';
  ctx.beginPath();
  for (let ms = 0; ms <= TRACE_MS; ms += 5) {
    const X = Math.round(mx(ms)) + 0.5;
    ctx.moveTo(X, gy);
    ctx.lineTo(X, base);
  }
  ctx.moveTo(gx, Math.round(base) + 0.5);
  ctx.lineTo(gx + gw, Math.round(base) + 0.5);
  ctx.stroke();
  ctx.fillStyle = 'rgba(200,214,232,0.55)';
  const step = gw < 300 ? 10 : 5;
  for (let ms = 0; ms <= TRACE_MS; ms += step) ctx.fillText(`${ms}`, mx(ms), base + 6);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(200,214,232,0.7)';
  ctx.font = '600 11px system-ui, "Segoe UI", sans-serif';
  ctx.fillText('ECHOES  ·  ms after the call', gx, y + 9);

  // Signal.
  const n = noise.length;
  const shown = Math.min(TRACE_MS, sweepMs);
  const pulse = (ms: number) => {
    let v = 0;
    for (const m of marks) {
      const dt = (ms - m.echo.delayMs) / 0.35;
      if (dt > -4 && dt < 6) v += m.echo.strength * Math.exp(-dt * dt) * Math.cos(dt * 4.2);
    }
    return v;
  };
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const ms = (i / (n - 1)) * TRACE_MS;
    if (ms > shown) break;
    const v = pulse(ms) + noise[i]! * 0.03;
    const Y = base - gh * 0.5 - v * gh * 0.46;
    if (i === 0) ctx.moveTo(mx(ms), Y);
    else ctx.lineTo(mx(ms), Y);
  }
  ctx.lineJoin = 'round';
  ctx.strokeStyle = `rgba(120,220,200,${(0.18 * fade).toFixed(3)})`;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = `rgba(150,240,220,${(0.95 * fade).toFixed(3)})`;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Sweep cursor.
  if (sweepMs < TRACE_MS) {
    const X = mx(sweepMs);
    const cg = ctx.createLinearGradient(X - 24, 0, X, 0);
    cg.addColorStop(0, 'rgba(150,240,220,0)');
    cg.addColorStop(1, 'rgba(150,240,220,0.18)');
    ctx.fillStyle = cg;
    ctx.fillRect(X - 24, gy, 24, gh);
  }

  // Labels over received echoes.
  ctx.font = '600 11px system-ui, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  let lastX = -1e9;
  for (const m of marks) {
    if (m.echo.delayMs > shown) continue;
    const X = mx(m.echo.delayMs);
    if (!m.highlight && Math.abs(X - lastX) < 44) continue;
    const top = base - gh * 0.5 - m.echo.strength * gh * 0.46 - 4;
    ctx.fillStyle = m.highlight ? `rgba(255,206,140,${fade.toFixed(3)})` : `rgba(200,214,232,${(0.7 * fade).toFixed(3)})`;
    ctx.fillText(m.label, Math.min(gx + gw - 20, Math.max(gx + 20, X)), Math.max(gy + 2, top));
    if (m.highlight) {
      ctx.fillRect(Math.round(X) - 0.5, base - 4, 1, 8);
    }
    lastX = X;
  }
  ctx.restore();
}
