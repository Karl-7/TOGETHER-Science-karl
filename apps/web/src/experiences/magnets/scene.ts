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

/** Painted pole colours, the usual red north and blue south, toned down to read as enamel on steel. */
export const RED = '#c8323c';
export const RED_LIGHT = '#e8636a';
export const RED_DEEP = '#7e1520';
export const BLUE = '#2f5fb8';
export const BLUE_LIGHT = '#6b93dc';
export const BLUE_DEEP = '#16306a';

/** A matte graphite bench under a soft overhead light, with a fine grain. Cached per canvas size. */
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
  const g = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, '#2c333e');
  g.addColorStop(0.5, '#20262f');
  g.addColorStop(1, '#12151b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Fine grain so the surface reads as a material rather than a flat fill.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const tc = tile.getContext('2d');
  if (!tc) return;
  const img = tc.createImageData(128, 128);
  let seed = 7;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = seed >>> 24;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 10;
  }
  tc.putImageData(img, 0, 0);
  const pat = ctx.createPattern(tile, 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
  }
}

/** Cumulative arc length along each traced line, computed once per line. */
const arcCache = new WeakMap<FieldLine, Float32Array>();
function arcOf(l: FieldLine): Float32Array {
  let a = arcCache.get(l);
  if (a) return a;
  const p = l.pts;
  const n = p.length / 2;
  a = new Float32Array(n);
  for (let i = 1; i < n; i++) a[i] = a[i - 1]! + Math.hypot(p[i * 2]! - p[i * 2 - 2]!, p[i * 2 + 1]! - p[i * 2 - 1]!);
  arcCache.set(l, a);
  return a;
}

/** Field lines: thin, anti-aliased curves, tinted from north (warm) to south (cool). */
export function strokeFieldLines(ctx: Ctx, lines: FieldLine[], pxPerUnit: number) {
  const px = 1 / pxPerUnit;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.lineWidth = 1.35 * px;
  for (const l of lines) {
    const p = l.pts;
    const n = p.length / 2;
    if (n < 3) continue;
    const x0 = p[0]!;
    const y0 = p[1]!;
    const grad = ctx.createLinearGradient(x0, y0, p[p.length - 2]!, p[p.length - 1]!);
    if (l.fromFar) {
      grad.addColorStop(0, 'rgba(150,180,230,0)');
      grad.addColorStop(1, 'rgba(165,195,245,0.75)');
    } else if (l.closed) {
      grad.addColorStop(0, 'rgba(245,170,170,0.8)');
      grad.addColorStop(0.5, 'rgba(225,228,238,0.5)');
      grad.addColorStop(1, 'rgba(165,195,245,0.8)');
    } else {
      grad.addColorStop(0, 'rgba(245,170,170,0.8)');
      grad.addColorStop(1, 'rgba(225,228,238,0)');
    }
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (let i = 1; i < n; i++) ctx.lineTo(p[i * 2]!, p[i * 2 + 1]!);
    ctx.strokeStyle = grad;
    ctx.stroke();
  }
}

/** Small arrowheads along every line showing the field direction, drifting slowly north to south (`flow` 0 holds them). */
export function drawFieldArrows(ctx: Ctx, lines: FieldLine[], time: number, pxPerUnit: number, flow: number) {
  const px = 1 / pxPerUnit;
  const spacing = 96 * px;
  const shift = (((time * flow * 22 * px) % spacing) + spacing) % spacing;
  const head = 4.2 * px;
  ctx.beginPath();
  for (const l of lines) {
    const p = l.pts;
    const n = p.length / 2;
    if (n < 3) continue;
    const arc = arcOf(l);
    const total = arc[n - 1]!;
    let j = 1;
    for (let s = shift + spacing * 0.5; s < total - spacing * 0.3; s += spacing) {
      if (s < 0.22 || (l.closed && total - s < 0.22)) continue;
      while (j < n - 1 && arc[j]! < s) j++;
      const ax = p[j * 2]!;
      const ay = p[j * 2 + 1]!;
      const dx = ax - p[j * 2 - 2]!;
      const dy = ay - p[j * 2 - 1]!;
      const m = Math.hypot(dx, dy) || 1;
      const ux = dx / m;
      const uy = dy / m;
      ctx.moveTo(ax - ux * head - uy * head * 0.62, ay - uy * head + ux * head * 0.62);
      ctx.lineTo(ax, ay);
      ctx.lineTo(ax - ux * head + uy * head * 0.62, ay - uy * head - ux * head * 0.62);
    }
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(236,240,248,0.72)';
  ctx.lineWidth = 1.3 * px;
  ctx.stroke();
}

/** Lines and arrows together (course cards). */
export function drawFieldLines(ctx: Ctx, lines: FieldLine[], time: number, pxPerUnit: number, flow: number) {
  strokeFieldLines(ctx, lines, pxPerUnit);
  drawFieldArrows(ctx, lines, time, pxPerUnit, flow);
}

/** Iron filings: fine steel slivers that turn to follow the field and catch more light where it is strong. */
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
      const alpha = Math.min(0.8, 0.02 + 0.8 * Math.sqrt(m));
      buckets[Math.min(4, Math.floor(alpha * 6.5))]!.push(i);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.1 * px;
    for (let k = 0; k < buckets.length; k++) {
      const idx = buckets[k]!;
      if (!idx.length) continue;
      ctx.strokeStyle = `rgba(168,178,192,${(0.08 + k * 0.075).toFixed(3)})`;
      ctx.beginPath();
      for (const i of idx) {
        const half = 3.6 * px * this.len[i]!;
        const c = Math.cos(this.a[i]!) * half;
        const s = Math.sin(this.a[i]!) * half;
        ctx.moveTo(this.x[i]! - c, this.y[i]! - s);
        ctx.lineTo(this.x[i]! + c, this.y[i]! + s);
      }
      ctx.stroke();
    }
  }
}

/** A faint pool of light reflected onto the bench around each magnet; stronger as they near. */
export function drawGlow(ctx: Ctx, m: Magnet, glow: number) {
  const a = 0.05 + 0.1 * glow;
  ctx.save();
  ctx.translate(m.cx, m.cy);
  ctx.rotate(m.angle);
  for (const [sx, col] of [[1, '232,99,106'], [-1, '107,147,220']] as const) {
    const g = ctx.createRadialGradient(sx * 0.3, 0, 0, sx * 0.3, 0, 0.75);
    g.addColorStop(0, `rgba(${col},${a.toFixed(3)})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(sx * 0.3 - 0.75, -0.75, 1.5, 1.5);
  }
  ctx.restore();
}

/**
 * A bar magnet: enamelled steel, red north and blue south, lit from the top of the screen. `screenRot` is the
 * rotation of the world on screen, so the light and the letters stay put when the stage turns for portrait.
 */
export function drawMagnet(ctx: Ctx, m: Magnet, pxPerUnit: number, screenRot: number, dpr: number) {
  void dpr;
  const L = MAGNET_LENGTH;
  const T = MAGNET_THICKNESS;
  const px = 1 / pxPerUnit;
  const th = m.angle + screenRot;
  // Direction toward the light (screen upper left) expressed in the magnet's own frame.
  const lx = -0.42;
  const ly = -0.91;
  const upx = lx * Math.cos(th) + ly * Math.sin(th);
  const upy = -lx * Math.sin(th) + ly * Math.cos(th);
  ctx.save();
  ctx.translate(m.cx, m.cy);
  ctx.rotate(m.angle);
  const rad = 0.04;

  // Contact shadow: a tight dark core plus a wide soft falloff, offset away from the light.
  const sox = -upx * 10 * px;
  const soy = -upy * 10 * px;
  for (const [grow, a] of [[0.12, 0.05], [0.07, 0.08], [0.035, 0.12], [0.012, 0.2]] as const) {
    ctx.beginPath();
    ctx.roundRect(-L / 2 - grow + sox, -T / 2 - grow + soy, L + 2 * grow, T + 2 * grow, rad + grow);
    ctx.fillStyle = `rgba(0,0,0,${a})`;
    ctx.fill();
  }

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-L / 2, -T / 2, L, T, rad);
  ctx.clip();
  // Base enamel, slightly darker toward each end face.
  const south = ctx.createLinearGradient(-L / 2, 0, 0, 0);
  south.addColorStop(0, BLUE_DEEP);
  south.addColorStop(0.12, BLUE);
  south.addColorStop(1, BLUE);
  ctx.fillStyle = south;
  ctx.fillRect(-L / 2, -T / 2, L / 2, T);
  const north = ctx.createLinearGradient(0, 0, L / 2, 0);
  north.addColorStop(0, RED);
  north.addColorStop(0.88, RED);
  north.addColorStop(1, RED_DEEP);
  ctx.fillStyle = north;
  ctx.fillRect(0, -T / 2, L / 2, T);

  // Shading across the bar along the light direction: lit top face, shadowed lower edge.
  const ext = Math.abs(upx) * (L / 2) + Math.abs(upy) * (T / 2);
  const sh = ctx.createLinearGradient(upx * ext, upy * ext, -upx * ext, -upy * ext);
  sh.addColorStop(0, 'rgba(255,255,255,0.34)');
  sh.addColorStop(0.18, 'rgba(255,255,255,0.10)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0)');
  sh.addColorStop(0.82, 'rgba(0,0,0,0.16)');
  sh.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = sh;
  ctx.fillRect(-L / 2, -T / 2, L, T);

  // Specular streak just inside the long edge that faces the light.
  const edge = upy <= 0 ? -1 : 1;
  const sy = edge * (T / 2 - 0.035);
  const spec = ctx.createLinearGradient(-L / 2, 0, L / 2, 0);
  spec.addColorStop(0, 'rgba(255,255,255,0)');
  spec.addColorStop(0.25, 'rgba(255,255,255,0.42)');
  spec.addColorStop(0.6, 'rgba(255,255,255,0.22)');
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = spec;
  ctx.globalAlpha = Math.min(1, Math.abs(upy) * 1.2);
  ctx.fillRect(-L / 2 + 0.03, sy - 0.012, L - 0.06, 0.024);
  ctx.globalAlpha = 1;

  // Painted boundary between the two halves.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(-0.003, -T / 2, 0.006, T);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(0.003, -T / 2, 0.004, T);
  ctx.restore();

  // Fine bevel line around the body.
  ctx.beginPath();
  ctx.roundRect(-L / 2 + 0.5 * px, -T / 2 + 0.5 * px, L - px, T - px, rad);
  ctx.lineWidth = px;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(-L / 2, -T / 2, L, T, rad);
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.stroke();

  // Stamped letters, upright on screen however the magnet turns.
  for (const [lx, ch] of [[L * 0.3, 'N'], [-L * 0.3, 'S']] as const) {
    ctx.save();
    ctx.translate(lx, 0);
    ctx.rotate(-th);
    ctx.font = `600 ${(T * 0.46).toFixed(3)}px system-ui, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillText(ch, 0, 0.012);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(ch, 0, 0.002);
    ctx.restore();
  }
  ctx.restore();
}

/** Contact: a brief, faint flash of light where the two ends meet. */
export function drawClick(ctx: Ctx, age: number, pxPerUnit: number) {
  if (age > 0.5) return;
  void pxPerUnit;
  const t = age / 0.5;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.45);
  g.addColorStop(0, `rgba(255,248,230,${(0.35 * (1 - t)).toFixed(3)})`);
  g.addColorStop(1, 'rgba(255,248,230,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-0.45, -0.45, 0.9, 0.9);
}
