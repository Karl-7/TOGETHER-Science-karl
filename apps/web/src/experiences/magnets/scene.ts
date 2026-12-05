// Drawing for the magnet stage. Everything here draws in WORLD units (one magnet = 1 unit long) on a context that
// already has the world transform applied, except `drawBackdrop` which works in screen pixels.
import {
  MAGNET_LENGTH,
  MAGNET_THICKNESS,
  fieldAt,
  fieldStrength,
  type FieldLine,
  type Magnet,
  type Pole,
} from './model';

type Ctx = CanvasRenderingContext2D;

export const RED = '#ff4b5c';
export const RED_DEEP = '#c4142f';
export const BLUE = '#3f86ff';
export const BLUE_DEEP = '#1a45c4';

/** Warm museum paper with a soft pool of light in the middle. */
let bdCache: HTMLCanvasElement | null = null;
export function drawBackdrop(ctx: Ctx, w: number, h: number) {
  const bw = ctx.canvas.width;
  const bh = ctx.canvas.height;
  if (!bdCache || bdCache.width !== bw || bdCache.height !== bh) {
    bdCache = document.createElement('canvas');
    bdCache.width = bw;
    bdCache.height = bh;
    const c = bdCache.getContext('2d');
    if (c) paintBackdrop(c, bw, bh);
  }
  ctx.drawImage(bdCache, 0, 0, w, h);
}

function paintBackdrop(ctx: Ctx, w: number, h: number) {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, '#fffefa');
  g.addColorStop(0.55, '#fbf5e8');
  g.addColorStop(1, '#eadfc8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Field lines: a faint steady line plus bright dashes that flow from north to south. */
export function drawFieldLines(ctx: Ctx, lines: FieldLine[], time: number, pxPerUnit: number, flow: number) {
  const px = 1 / pxPerUnit;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const l of lines) {
    const p = l.pts;
    const n = p.length / 2;
    if (n < 3) continue;
    const x0 = p[0]!;
    const y0 = p[1]!;
    const x1 = p[p.length - 2]!;
    const y1 = p[p.length - 1]!;
    const grad = ctx.createLinearGradient(x0, y0, x1, y1);
    if (l.fromFar) {
      grad.addColorStop(0.3, 'rgba(63,134,255,0)');
      grad.addColorStop(1, BLUE);
    } else {
      grad.addColorStop(0, RED);
      grad.addColorStop(l.closed ? 1 : 0.7, l.closed ? BLUE : 'rgba(255,75,92,0.0)');
    }
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (let i = 1; i < n; i++) ctx.lineTo(p[i * 2]!, p[i * 2 + 1]!);
    ctx.strokeStyle = grad;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1.7 * px;
    ctx.setLineDash([]);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 3 * px;
    ctx.setLineDash([9 * px, 25 * px]);
    ctx.lineDashOffset = -time * flow * 70 * px;
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** Iron filings: little rods that turn to follow the field and darken where it is strong. */
export class Filings {
  x = new Float32Array(0);
  y = new Float32Array(0);
  a = new Float32Array(0);
  len = new Float32Array(0);
  private key = '';

  ensure(bx: number, by: number, spacing: number, pxPerUnit: number) {
    const key = `${bx.toFixed(2)}|${by.toFixed(2)}|${spacing}|${pxPerUnit.toFixed(1)}`;
    if (key === this.key) return;
    this.key = key;
    const step = spacing / pxPerUnit;
    const nx = Math.ceil((bx * 2) / step);
    const ny = Math.ceil((by * 2) / step);
    const n = nx * ny;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.a = new Float32Array(n);
    this.len = new Float32Array(n);
    let seed = 1337;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let k = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        this.x[k] = -bx + (i + 0.15 + rnd() * 0.7) * step;
        this.y[k] = -by + (j + 0.15 + rnd() * 0.7) * step;
        this.a[k] = rnd() * Math.PI;
        this.len[k] = 0.75 + rnd() * 0.6;
        k++;
      }
    }
  }

  draw(ctx: Ctx, poles: readonly Pole[], dt: number, pxPerUnit: number, snapTurn: boolean) {
    const px = 1 / pxPerUnit;
    const rate = snapTurn ? 1 : Math.min(1, dt * 14);
    const buckets: number[][] = [[], [], [], [], []];
    const n = this.x.length;
    for (let i = 0; i < n; i++) {
      const x = this.x[i]!;
      const y = this.y[i]!;
      const b = fieldAt(poles, x, y);
      const m = fieldStrength(b);
      const target = Math.atan2(b.y, b.x);
      let d = target - this.a[i]!;
      d = ((((d + Math.PI / 2) % Math.PI) + Math.PI) % Math.PI) - Math.PI / 2;
      this.a[i] = this.a[i]! + d * rate;
      const alpha = Math.min(0.8, 0.02 + 0.8 * Math.pow(m, 0.7));
      buckets[Math.min(4, Math.floor(alpha * 6.5))]!.push(i);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.25 * px;
    for (let k = 0; k < buckets.length; k++) {
      const idx = buckets[k]!;
      if (!idx.length) continue;
      ctx.strokeStyle = `rgba(52,44,56,${(0.12 + k * 0.15).toFixed(2)})`;
      ctx.beginPath();
      for (const i of idx) {
        const half = 3.8 * px * this.len[i]!;
        const c = Math.cos(this.a[i]!) * half;
        const s = Math.sin(this.a[i]!) * half;
        ctx.moveTo(this.x[i]! - c, this.y[i]! - s);
        ctx.lineTo(this.x[i]! + c, this.y[i]! + s);
      }
      ctx.stroke();
    }
  }
}

/** Pools of coloured light around each pole; draw both magnets' glow before either body. */
export function drawGlow(ctx: Ctx, m: Magnet, glow: number) {
  if (glow < 0.01) return;
  ctx.save();
  ctx.translate(m.cx, m.cy);
  ctx.rotate(m.angle);
  for (const [sx, col] of [[1, '255,75,92'], [-1, '63,134,255']] as const) {
    const g = ctx.createRadialGradient(sx * 0.5, 0, 0, sx * 0.5, 0, 0.9);
    g.addColorStop(0, `rgba(${col},${(0.34 * glow).toFixed(3)})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(sx * 0.5 - 0.9, -0.9, 1.8, 1.8);
  }
  ctx.restore();
}

/** A bar magnet: red north, blue south, glossy. `screenRot` is the rotation of the world on screen. */
export function drawMagnet(ctx: Ctx, m: Magnet, pxPerUnit: number, screenRot: number, dpr: number) {
  const L = MAGNET_LENGTH;
  const T = MAGNET_THICKNESS;
  const px = 1 / pxPerUnit;
  ctx.save();
  ctx.translate(m.cx, m.cy);
  ctx.rotate(m.angle);

  const rad = 0.075;
  const path = () => {
    ctx.beginPath();
    ctx.roundRect(-L / 2, -T / 2, L, T, rad);
  };

  // Body with a soft shadow that stays below on screen.
  ctx.save();
  void dpr;
  for (const [grow, a] of [[0.07, 0.07], [0.04, 0.09], [0.015, 0.12]] as const) {
    ctx.beginPath();
    ctx.roundRect(-L / 2 - grow + 14 * px * Math.sin(m.angle), -T / 2 - grow + 14 * px * Math.cos(m.angle), L + 2 * grow, T + 2 * grow, rad + grow);
    ctx.fillStyle = `rgba(70,45,10,${a})`;
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  path();
  ctx.clip();
  const south = ctx.createLinearGradient(-L / 2, 0, 0, 0);
  south.addColorStop(0, BLUE_DEEP);
  south.addColorStop(1, BLUE);
  ctx.fillStyle = south;
  ctx.fillRect(-L / 2, -T / 2, L / 2, T);
  const north = ctx.createLinearGradient(0, 0, L / 2, 0);
  north.addColorStop(0, RED);
  north.addColorStop(1, RED_DEEP);
  ctx.fillStyle = north;
  ctx.fillRect(0, -T / 2, L / 2, T);
  // Round gloss across the thickness; the light comes from the upper left of the screen.
  const th = m.angle + screenRot;
  const d = Math.max(-1, Math.min(1, (-0.45 * Math.sin(th) + 0.9 * Math.cos(th)) / 0.8));
  for (const [rot, weight] of [[0, (1 + d) / 2], [Math.PI, (1 - d) / 2]] as const) {
    if (weight < 0.01) continue;
    ctx.save();
    ctx.rotate(rot);
    ctx.globalAlpha = weight;
    const gl = ctx.createLinearGradient(0, -T * 0.7, 0, T * 0.7);
    gl.addColorStop(0, 'rgba(255,255,255,0.62)');
    gl.addColorStop(0.28, 'rgba(255,255,255,0.12)');
    gl.addColorStop(0.55, 'rgba(0,0,0,0)');
    gl.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = gl;
    ctx.fillRect(-L, -L, L * 2, L * 2);
    ctx.restore();
  }
  // Seam and end caps.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(-0.004, -T / 2, 0.008, T);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(-L / 2, -T / 2, 0.025, T);
  ctx.fillRect(L / 2 - 0.025, -T / 2, 0.025, T);
  ctx.restore();

  path();
  ctx.lineWidth = 1.5 * px;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.stroke();

  // Letters stay upright on screen however the magnet turns.
  for (const [lx, ch] of [[L * 0.27, 'N'], [-L * 0.27, 'S']] as const) {
    ctx.save();
    ctx.translate(lx, 0);
    ctx.rotate(-m.angle - screenRot);
    ctx.font = `800 ${T * 0.52}px system-ui, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillText(ch, 0.006, 0.014);
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.fillText(ch, 0, 0.004);
    ctx.restore();
  }
  ctx.restore();
}

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

export function drawSparks(ctx: Ctx, sparks: Spark[], pxPerUnit: number) {
  const px = 1 / pxPerUnit;
  ctx.lineCap = 'round';
  for (const s of sparks) {
    const a = Math.max(0, s.life);
    ctx.strokeStyle = `rgba(255,170,40,${a.toFixed(2)})`;
    ctx.lineWidth = 3 * px * a + px;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x - s.vx * 0.05, s.y - s.vy * 0.05);
    ctx.stroke();
  }
}

/** The click: an expanding ring where the magnets meet. */
export function drawClick(ctx: Ctx, age: number, pxPerUnit: number) {
  if (age > 0.7) return;
  const px = 1 / pxPerUnit;
  const t = age / 0.7;
  const r = 0.12 + t * 0.9;
  ctx.strokeStyle = `rgba(255,170,40,${(0.9 * (1 - t) * (1 - t)).toFixed(3)})`;
  ctx.lineWidth = (6 * (1 - t) + 1) * px;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.5);
  g.addColorStop(0, `rgba(255,236,170,${(0.8 * (1 - t)).toFixed(3)})`);
  g.addColorStop(1, 'rgba(255,236,170,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-0.5, -0.5, 1, 1);
}
