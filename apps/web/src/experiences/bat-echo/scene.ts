// Drawing for the bat cave. All screen pixels. The sonar axis runs along the long side of the stage.
type Ctx = CanvasRenderingContext2D;

export interface Geo {
  portrait: boolean;
  /** The bat's mouth. */
  ox: number;
  oy: number;
  /** Unit vector along the sonar axis. */
  dx: number;
  dy: number;
  /** Axis length in px. */
  len: number;
  /** Bat body radius in px. */
  u: number;
  w: number;
  h: number;
}

export function makeGeo(w: number, h: number): Geo {
  const portrait = h > w * 1.05;
  const u = portrait ? Math.min(60, w * 0.12) : Math.min(72, h * 0.08);
  if (portrait) {
    const oy = h * 0.16;
    return { portrait, ox: w / 2, oy, dx: 0, dy: 1, len: h * 0.8 - u * 0.3, u, w, h };
  }
  const ox = Math.max(w * 0.12, u * 3.7);
  return { portrait, ox, oy: h * 0.5, dx: 1, dy: 0, len: w * 0.96 - ox, u, w, h };
}

export const at = (g: Geo, pos: number, side = 0): [number, number] => {
  // `side` pushes sideways off the axis (screen up in landscape, screen right in portrait).
  const px = g.portrait ? 1 : 0;
  const py = g.portrait ? 0 : -1;
  return [g.ox + g.dx * g.len * pos + px * side, g.oy + g.dy * g.len * pos + py * side];
};

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---- cave -----------------------------------------------------------------------------------------------------

function spikes(ctx: Ctx, edge: 'top' | 'bottom' | 'left' | 'right', w: number, h: number, maxDepth: number, seed: number, fill: string, from = 0, to = 1) {
  const r = rng(seed);
  const run = edge === 'top' || edge === 'bottom' ? w : h;
  const p = (t: number, d: number): [number, number] =>
    edge === 'top' ? [t, d] : edge === 'bottom' ? [t, h - d] : edge === 'left' ? [d, t] : [w - d, t];
  ctx.beginPath();
  let t = run * from;
  ctx.moveTo(...p(t, -20));
  while (t < run * to) {
    const step = 36 + r() * 90;
    const depth = maxDepth * (0.12 + Math.pow(r(), 1.6) * 0.88);
    const mid = p(t + step / 2, depth);
    const a = p(t + step * 0.2, depth * 0.35);
    const b = p(t + step * 0.8, depth * 0.35);
    const end = p(t + step, 0);
    ctx.lineTo(...p(t, 0));
    ctx.quadraticCurveTo(a[0], a[1], mid[0], mid[1]);
    ctx.quadraticCurveTo(b[0], b[1], end[0], end[1]);
    t += step;
  }
  ctx.lineTo(...p(t, -20));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function crystal(ctx: Ctx, x: number, y: number, s: number, hue: number) {
  const g = ctx.createRadialGradient(x, y - s, 0, x, y - s, s * 4);
  g.addColorStop(0, `hsla(${hue},90%,65%,0.35)`);
  g.addColorStop(1, `hsla(${hue},90%,65%,0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - s * 4, y - s * 5, s * 8, s * 8);
  for (const [dx, hh, ww] of [[-0.5, 1.6, 0.42], [0, 2.4, 0.5], [0.55, 1.3, 0.38]] as const) {
    ctx.beginPath();
    ctx.moveTo(x + dx * s - ww * s, y);
    ctx.lineTo(x + dx * s - ww * s * 0.55, y - hh * s * 0.8);
    ctx.lineTo(x + dx * s, y - hh * s);
    ctx.lineTo(x + dx * s + ww * s * 0.55, y - hh * s * 0.8);
    ctx.lineTo(x + dx * s + ww * s, y);
    ctx.closePath();
    const f = ctx.createLinearGradient(0, y - hh * s, 0, y);
    f.addColorStop(0, `hsla(${hue},85%,78%,0.95)`);
    f.addColorStop(1, `hsla(${hue},70%,40%,0.9)`);
    ctx.fillStyle = f;
    ctx.fill();
  }
}

/** The whole static cave painted once into an offscreen canvas. */
export function paintCave(w: number, h: number, g: Geo, dpr: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#171034');
  bg.addColorStop(0.5, '#1f1747');
  bg.addColorStop(1, '#0c0820');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const cx = g.ox + g.dx * g.len * 0.5;
  const cy = g.oy + g.dy * g.len * 0.5;
  const pool = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.6);
  pool.addColorStop(0, 'rgba(96,72,190,0.38)');
  pool.addColorStop(1, 'rgba(96,72,190,0)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, w, h);

  const deep = Math.min(w, h);
  if (g.portrait) {
    spikes(ctx, 'left', w, h, deep * 0.28, 11, '#251b52', 0.12, 1);
    spikes(ctx, 'right', w, h, deep * 0.28, 12, '#251b52', 0.12, 1);
    spikes(ctx, 'bottom', w, h, deep * 0.3, 13, '#241a50');
    spikes(ctx, 'left', w, h, deep * 0.17, 21, '#120d2c', 0.12, 1);
    spikes(ctx, 'right', w, h, deep * 0.17, 22, '#120d2c', 0.12, 1);
    spikes(ctx, 'bottom', w, h, deep * 0.2, 23, '#0e0a24');
  } else {
    spikes(ctx, 'top', w, h, deep * 0.3, 1, '#251b52', 0.2, 1);
    spikes(ctx, 'bottom', w, h, deep * 0.26, 2, '#241a50', 0.2, 1);
    spikes(ctx, 'top', w, h, deep * 0.19, 3, '#120d2c', 0.2, 1);
    spikes(ctx, 'bottom', w, h, deep * 0.17, 4, '#0e0a24', 0.2, 1);
    spikes(ctx, 'left', w, h, deep * 0.1, 5, '#120d2c');
  }
  // Glowing crystals near the floor.
  const r = rng(77);
  const n = g.portrait ? 4 : 7;
  for (let i = 0; i < n; i++) {
    const hue = [176, 292, 200, 330][i % 4]!;
    const s = deep * (0.016 + r() * 0.016);
    if (g.portrait) crystal(ctx, w * (0.12 + r() * 0.76), h - deep * (0.02 + r() * 0.06), s, hue);
    else crystal(ctx, w * (0.2 + (i / n) * 0.75 + r() * 0.04), h - deep * (0.02 + r() * 0.05), s, hue);
  }
  return c;
}

export interface Dust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  p: number;
}

export function makeDust(n: number, w: number, h: number): Dust[] {
  const r = rng(5);
  return Array.from({ length: n }, () => ({
    x: r() * w,
    y: r() * h,
    vx: (r() - 0.5) * 6,
    vy: -2 - r() * 6,
    r: 0.8 + r() * 1.8,
    p: r() * 6.28,
  }));
}

export function drawDust(ctx: Ctx, dust: Dust[], dt: number, time: number, w: number, h: number) {
  for (const d of dust) {
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    if (d.y < -4) d.y = h + 4;
    if (d.x < -4) d.x = w + 4;
    if (d.x > w + 4) d.x = -4;
    const a = 0.12 + 0.18 * (0.5 + 0.5 * Math.sin(time * 1.2 + d.p));
    ctx.fillStyle = `rgba(190,170,255,${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---- sonar ----------------------------------------------------------------------------------------------------

/** An arc train: a few thin concentric arcs, brightest at the front. */
export function drawWave(ctx: Ctx, cx: number, cy: number, radius: number, facing: number, spread: number, rgb: string, alpha: number, width: number) {
  if (radius < 2 || alpha < 0.01) return;
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgba(${rgb},${(alpha * 0.16).toFixed(3)})`;
  ctx.lineWidth = width * 5;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1, radius - width * 2.5), facing - spread, facing + spread);
  ctx.stroke();
  for (let k = 0; k < 3; k++) {
    const rr = radius - k * width * 3.2;
    if (rr < 2) break;
    const a = alpha * (1 - k * 0.32);
    ctx.strokeStyle = `rgba(${rgb},${a.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, width * (1 - k * 0.28));
    ctx.beginPath();
    ctx.arc(cx, cy, rr, facing - spread, facing + spread);
    ctx.stroke();
  }
}

// ---- characters -----------------------------------------------------------------------------------------------

export interface BatPose {
  time: number;
  /** 0..1 mouth open. */
  mouth: number;
  /** 0..1 ears pricked by an echo. */
  ear: number;
  /** Pupils look this way (unit vector). */
  lookX: number;
  lookY: number;
}

export function drawBat(ctx: Ctx, x: number, y: number, u: number, p: BatPose) {
  const bob = Math.sin(p.time * 2.2) * u * 0.06;
  ctx.save();
  ctx.translate(x, y + bob);

  // Soft glow under the bat.
  const halo = ctx.createRadialGradient(0, 0, u * 0.5, 0, 0, u * 3.6);
  halo.addColorStop(0, `rgba(150,120,255,${(0.2 + p.mouth * 0.25).toFixed(3)})`);
  halo.addColorStop(1, 'rgba(150,120,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(-u * 4, -u * 4, u * 8, u * 8);

  const flap = Math.sin(p.time * 7.5);
  for (const s of [-1, 1] as const) {
    const sx = s * u * 0.72;
    const sy = u * 0.05;
    const rot = -0.1 + flap * 0.32;
    const rp = (px: number, py: number): [number, number] => {
      const cs = Math.cos(rot);
      const sn = Math.sin(rot);
      return [sx + s * (px * cs - py * sn), sy + (px * sn + py * cs)];
    };
    // Tips, relative to the shoulder, for the right wing (mirrored by s).
    const t1 = rp(2.6 * u, -1.05 * u);
    const t2 = rp(2.35 * u, 0.55 * u);
    const t3 = rp(1.5 * u, 1.55 * u);
    const body: [number, number] = [s * u * 0.5, u * 0.95];
    const sh: [number, number] = [sx, sy];
    ctx.beginPath();
    ctx.moveTo(...sh);
    ctx.lineTo(...t1);
    ctx.quadraticCurveTo((t1[0] + t2[0]) / 2 - s * u * 0.55, (t1[1] + t2[1]) / 2 - u * 0.08, ...t2);
    ctx.quadraticCurveTo((t2[0] + t3[0]) / 2 - s * u * 0.5, (t2[1] + t3[1]) / 2 - u * 0.1, ...t3);
    ctx.quadraticCurveTo((t3[0] + body[0]) / 2 - s * u * 0.2, (t3[1] + body[1]) / 2 + u * 0.1, ...body);
    ctx.closePath();
    const wg = ctx.createLinearGradient(sx, 0, sx + s * u * 2.8, 0);
    wg.addColorStop(0, '#5b43a6');
    wg.addColorStop(1, '#3a2a7a');
    ctx.fillStyle = wg;
    ctx.fill();
    ctx.lineWidth = u * 0.07;
    ctx.strokeStyle = 'rgba(190,170,255,0.55)';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.lineWidth = u * 0.06;
    ctx.strokeStyle = 'rgba(210,195,255,0.35)';
    for (const t of [t1, t2, t3]) {
      ctx.beginPath();
      ctx.moveTo(...sh);
      ctx.lineTo(...t);
      ctx.stroke();
    }
  }

  // Ears.
  const prick = 1 + p.ear * 0.4;
  for (const s of [-1, 1] as const) {
    ctx.save();
    ctx.translate(s * u * 0.52, -u * 0.8);
    ctx.rotate(s * (0.18 + p.ear * 0.18));
    ctx.scale(prick, prick);
    ctx.beginPath();
    ctx.moveTo(-u * 0.34, 0);
    ctx.quadraticCurveTo(-u * 0.4, -u * 1.0, s * u * 0.12, -u * 1.55);
    ctx.quadraticCurveTo(u * 0.42, -u * 0.8, u * 0.34, 0);
    ctx.closePath();
    ctx.fillStyle = '#5a40a4';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-u * 0.18, -u * 0.05);
    ctx.quadraticCurveTo(-u * 0.2, -u * 0.7, s * u * 0.08, -u * 1.15);
    ctx.quadraticCurveTo(u * 0.24, -u * 0.6, u * 0.18, -u * 0.05);
    ctx.closePath();
    ctx.fillStyle = `rgba(255,${(150 + p.ear * 70) | 0},${(190 + p.ear * 20) | 0},${0.85 + p.ear * 0.15})`;
    ctx.fill();
    ctx.restore();
  }

  // Body.
  const bg = ctx.createRadialGradient(-u * 0.3, -u * 0.4, u * 0.1, 0, 0, u * 1.2);
  bg.addColorStop(0, '#a287e6');
  bg.addColorStop(0.6, '#6d4fba');
  bg.addColorStop(1, '#43308a');
  ctx.beginPath();
  ctx.ellipse(0, 0, u * 1.05, u * 0.98, 0, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = u * 0.05;
  ctx.strokeStyle = 'rgba(210,195,255,0.45)';
  ctx.stroke();
  // Belly fur.
  ctx.beginPath();
  ctx.ellipse(0, u * 0.45, u * 0.62, u * 0.46, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(214,196,255,0.4)';
  ctx.fill();

  // Eyes.
  for (const s of [-1, 1] as const) {
    const ex = s * u * 0.4;
    const ey = -u * 0.14;
    ctx.beginPath();
    ctx.ellipse(ex, ey, u * 0.31, u * 0.36, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    const px = ex + p.lookX * u * 0.1;
    const py = ey + p.lookY * u * 0.1;
    ctx.beginPath();
    ctx.arc(px, py, u * 0.19, 0, Math.PI * 2);
    ctx.fillStyle = '#1c1240';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px - u * 0.06, py - u * 0.07, u * 0.065, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(s * u * 0.62, u * 0.22, u * 0.14, u * 0.09, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,140,190,0.45)';
    ctx.fill();
  }
  // Nose and mouth.
  ctx.beginPath();
  ctx.ellipse(0, u * 0.2, u * 0.11, u * 0.08, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ff8fb5';
  ctx.fill();
  const mo = p.mouth;
  ctx.beginPath();
  ctx.ellipse(0, u * 0.5, u * (0.14 + mo * 0.1), u * (0.04 + mo * 0.17), 0, 0, Math.PI * 2);
  ctx.fillStyle = '#1c1240';
  ctx.fill();
  ctx.fillStyle = '#fff';
  for (const s of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(s * u * 0.1, u * (0.44 + mo * 0.02));
    ctx.lineTo(s * u * 0.2, u * (0.44 + mo * 0.02));
    ctx.lineTo(s * u * 0.15, u * (0.6 + mo * 0.03));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export interface MothPose {
  time: number;
  /** 0..1 visibility. */
  alpha: number;
  /** 0..1 golden glow. */
  glow: number;
}

export function drawMoth(ctx: Ctx, x: number, y: number, s: number, p: MothPose) {
  if (p.alpha < 0.01 && p.glow < 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  if (p.glow > 0.01) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 4.2);
    g.addColorStop(0, `rgba(255,214,110,${(0.75 * p.glow).toFixed(3)})`);
    g.addColorStop(0.4, `rgba(255,190,80,${(0.25 * p.glow).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-s * 4.4, -s * 4.4, s * 8.8, s * 8.8);
  }
  ctx.globalAlpha = Math.min(1, p.alpha);
  const flap = 0.78 + 0.22 * Math.sin(p.time * (6 + p.glow * 5));
  for (const sd of [-1, 1] as const) {
    ctx.save();
    ctx.scale(sd * flap, 1);
    for (const [ang, w, h, col] of [[-0.55, 1.5, 1.05, '#f0d9a8'], [0.5, 1.15, 0.85, '#e3c58c']] as const) {
      ctx.save();
      ctx.rotate(ang * 0.6);
      ctx.beginPath();
      ctx.ellipse(s * 0.95, ang * s * 0.45, s * w, s * h * 0.62, ang * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = s * 0.07;
      ctx.strokeStyle = 'rgba(120,80,30,0.55)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s * (0.95 + w * 0.3), ang * s * 0.45, s * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(120,80,30,0.45)';
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.3, s * 0.95, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#b48a52';
  ctx.fill();
  ctx.strokeStyle = '#8a6636';
  ctx.lineWidth = s * 0.08;
  for (const sd of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(sd * s * 0.1, -s * 0.8);
    ctx.quadraticCurveTo(sd * s * 0.5, -s * 1.5, sd * s * 0.85, -s * 1.55);
    ctx.stroke();
  }
  ctx.restore();
}

/** A rounded boulder that is only seen when sound touches it. */
export function drawRock(ctx: Ctx, x: number, y: number, r: number, lit: number) {
  ctx.save();
  ctx.translate(x, y);
  const rn = rng(31);
  const pts: [number, number][] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.86 + rn() * 0.28);
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr * 0.88]);
  }
  const path = () => {
    ctx.beginPath();
    const mid = (i: number): [number, number] => {
      const a = pts[i % n]!;
      const b = pts[(i + 1) % n]!;
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    };
    const m0 = mid(n - 1);
    ctx.moveTo(m0[0], m0[1]);
    for (let i = 0; i < n; i++) {
      const m = mid(i);
      ctx.quadraticCurveTo(pts[i]![0], pts[i]![1], m[0], m[1]);
    }
    ctx.closePath();
  };
  if (lit > 0.02) {
    const g = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 2.4);
    g.addColorStop(0, `rgba(120,230,255,${(0.28 * lit).toFixed(3)})`);
    g.addColorStop(1, 'rgba(120,230,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-r * 2.5, -r * 2.5, r * 5, r * 5);
  }
  path();
  const f = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.1, 0, 0, r * 1.1);
  const a = 0.1 + 0.9 * lit;
  f.addColorStop(0, `rgba(${(120 + 100 * lit) | 0},${(120 + 130 * lit) | 0},${(170 + 80 * lit) | 0},${a.toFixed(3)})`);
  f.addColorStop(1, `rgba(${(30 + 20 * lit) | 0},${(28 + 40 * lit) | 0},${(70 + 60 * lit) | 0},${a.toFixed(3)})`);
  ctx.fillStyle = f;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = `rgba(160,235,255,${(0.12 + 0.75 * lit).toFixed(3)})`;
  ctx.stroke();
  ctx.restore();
}
