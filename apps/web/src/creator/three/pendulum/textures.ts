/**
 * Procedural surface detail for the pendulum scene, painted on canvases at runtime so the lab needs no image files:
 * hammered cast iron, worn oak for the bench, a braided cord, knurling for the clamp screws and the engraved scale
 * of the protractor.
 */
import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Tileable fractal value noise in the range 0 to 1. */
function fbm(w: number, h: number, cellsX: number, cellsY: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(w * h);
  const r = rng(seed);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cx = cellsX << o;
    const cy = cellsY << o;
    const lat = new Float32Array(cx * cy);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    for (let y = 0; y < h; y++) {
      const fy = (y / h) * cy;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cy) * cx;
      const r1 = ((y0 + 1) % cy) * cx;
      for (let x = 0; x < w; x++) {
        const fx = (x / w) * cx;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const x1 = (x0 + 1) % cx;
        const a = lat[r0 + x0]! + (lat[r0 + x1]! - lat[r0 + x0]!) * sx;
        const b = lat[r1 + x0]! + (lat[r1 + x1]! - lat[r1 + x0]!) * sx;
        out[y * w + x]! += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= total;
  return out;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function paint(w: number, h: number, px: (i: number, x: number, y: number) => [number, number, number]) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const [r, g, b] = px(i, x, y);
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = g;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function normalFromHeight(hgt: Float32Array, w: number, h: number, strength: number) {
  return paint(w, h, (_i, x, y) => {
    const l = hgt[y * w + ((x - 1 + w) % w)]!;
    const r = hgt[y * w + ((x + 1) % w)]!;
    const u = hgt[((y - 1 + h) % h) * w + x]!;
    const d = hgt[((y + 1) % h) * w + x]!;
    const nx = (l - r) * strength;
    const ny = (d - u) * strength;
    const len = Math.hypot(nx, ny, 1);
    return [((nx / len) * 0.5 + 0.5) * 255, ((ny / len) * 0.5 + 0.5) * 255, ((1 / len) * 0.5 + 0.5) * 255];
  });
}

function tex(c: HTMLCanvasElement, color: boolean, repeat = 1): Texture {
  const t = new CanvasTexture(c);
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

const clamp255 = (v: number) => Math.max(0, Math.min(255, v));

/** Hammered, satin cast iron: colour variation, a dimpled normal map and patchy roughness. */
export function castIronTextures() {
  const S = 256;
  const coarse = fbm(S, S, 10, 10, 4, 7);
  const fine = fbm(S, S, 48, 48, 2, 11);
  const hgt = new Float32Array(S * S);
  for (let i = 0; i < hgt.length; i++) hgt[i] = coarse[i]! * 0.9 + fine[i]! * 0.05;
  const normal = normalFromHeight(hgt, S, S, 1.6);
  const rough = paint(S, S, (i) => {
    const v = clamp255((0.58 + (coarse[i]! - 0.5) * 0.25 + (fine[i]! - 0.5) * 0.1) * 255);
    return [v, v, v];
  });
  const color = paint(S, S, (i) => {
    const v = 0.9 + coarse[i]! * 0.1 + (fine[i]! - 0.5) * 0.04;
    return [clamp255(255 * v), clamp255(255 * v), clamp255(255 * v * 1.02)];
  });
  return { map: tex(color, true, 4), normalMap: tex(normal, false, 4), roughnessMap: tex(rough, false, 4) };
}

/** Oak grain with soft wear near the front of the bench, faint scratches and matching roughness. */
export function benchTextures() {
  const W = 1024;
  const H = 512;
  const streak = fbm(W, H, 2, 160, 3, 21);
  const warp = fbm(W, H, 4, 8, 3, 23);
  const blot = fbm(W, H, 6, 3, 4, 29);
  const grain = new Float32Array(W * H);
  const wear = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const rings = Math.pow(0.5 + 0.5 * Math.sin((y / H) * 300 + warp[i]! * 30), 3);
      grain[i] = rings * 0.4 + streak[i]! * 0.6;
      // Wear gathers around the working area: centre front of the bench (canvas bottom is the front edge).
      const dx = (x / W - 0.5) / 0.32;
      const dy = (y / H - 0.78) / 0.3;
      wear[i] = Math.max(0, blot[i]! - 0.42) * 2.2 * Math.exp(-(dx * dx + dy * dy));
    }
  }
  const color = paint(W, H, (i) => {
    const g = grain[i]!;
    const k = 0.95 - g * 0.11 - wear[i]! * 0.08;
    return [clamp255(255 * k), clamp255(255 * k * 0.97), clamp255(255 * k * 0.95)];
  });
  const ctx = color.getContext('2d')!;
  const r = rng(31);
  ctx.lineCap = 'round';
  for (let s = 0; s < 140; s++) {
    const x = W * (0.2 + r() * 0.6);
    const y = H * (0.45 + r() * 0.5);
    const len = 8 + r() * 60;
    const a = (r() - 0.5) * 0.9;
    ctx.strokeStyle = r() < 0.5 ? `rgba(255,250,240,${0.08 + r() * 0.12})` : `rgba(60,40,20,${0.05 + r() * 0.08})`;
    ctx.lineWidth = 0.6 + r() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const rough = paint(W, H, (i) => {
    const v = clamp255((0.5 + grain[i]! * 0.12 - wear[i]! * 0.18) * 255);
    return [v, v, v];
  });
  const bump = paint(W, H, (i) => {
    const v = clamp255((1 - grain[i]!) * 255);
    return [v, v, v];
  });
  return { map: tex(color, true), roughnessMap: tex(rough, false), bumpMap: tex(bump, false) };
}

/** Braided cord: interleaved diagonal strands, used as colour and bump along the string. */
export function braidTexture() {
  const W = 64;
  const H = 64;
  const c = paint(W, H, (_i, x, y) => {
    const a = Math.abs(Math.sin(((x + y) / W) * Math.PI * 4));
    const b = Math.abs(Math.sin(((x - y) / W) * Math.PI * 4));
    const over = ((Math.floor((x + y) / 8) + Math.floor((x - y + 64) / 8)) & 1) === 0;
    const v = 0.55 + 0.45 * (over ? a : b);
    return [255 * v, 255 * v, 255 * v];
  });
  const t = tex(c, false);
  return t;
}

/** Diamond knurling for the clamp screw heads. */
export function knurlTexture() {
  const S = 64;
  const c = paint(S, S, (_i, x, y) => {
    const a = Math.abs(Math.sin(((x + y) / S) * Math.PI * 3));
    const b = Math.abs(Math.sin(((x - y) / S) * Math.PI * 3));
    const v = Math.min(a, b);
    return [255 * v, 255 * v, 255 * v];
  });
  const t = tex(c, false);
  t.repeat.set(6, 1);
  return t;
}

/**
 * The engraved scale of a half-circle protractor hanging below its centre: degree ticks with longer marks every
 * 5 and 10 degrees, numbered from 0 at the bottom to 90 at each side. Transparent outside the marks.
 */
export function protractorTexture() {
  const S = 1024;
  const c = canvas(S, S);
  const ctx = c.getContext('2d')!;
  const cx = S / 2;
  const cy = S / 2;
  const R = S / 2 - 4;
  const ink = 'rgba(160,196,255,0.95)';
  const glint = 'rgba(255,255,255,0.25)';
  const pass = (style: string, off: number) => {
    ctx.strokeStyle = style;
    ctx.fillStyle = style;
    ctx.lineCap = 'butt';
    for (let d = -90; d <= 90; d++) {
      const a = (d * Math.PI) / 180;
      const sx = Math.sin(a);
      const sy = Math.cos(a);
      const len = d % 10 === 0 ? 0.13 : d % 5 === 0 ? 0.09 : 0.05;
      ctx.lineWidth = d % 10 === 0 ? 3.2 : d % 5 === 0 ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + sx * R * 0.965 + off, cy + sy * R * 0.965 + off);
      ctx.lineTo(cx + sx * R * (0.965 - len) + off, cy + sy * R * (0.965 - len) + off);
      ctx.stroke();
    }
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx + off, cy + off, R * 0.965, 0, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + off, cy + off, R * 0.62, 0.02, Math.PI - 0.02);
    ctx.stroke();
    ctx.font = '600 34px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let d = -80; d <= 80; d += 10) {
      const a = (d * Math.PI) / 180;
      ctx.save();
      ctx.translate(cx + Math.sin(a) * R * 0.74 + off, cy + Math.cos(a) * R * 0.74 + off);
      ctx.rotate(-a);
      ctx.fillText(String(Math.abs(d)), 0, 0);
      ctx.restore();
    }
    // Centre mark and the vertical zero line.
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 18 + off, cy + 6 + off);
    ctx.lineTo(cx + 18 + off, cy + 6 + off);
    ctx.moveTo(cx + off, cy + off);
    ctx.lineTo(cx + off, cy + R * 0.6 + off);
    ctx.stroke();
  };
  pass(glint, 1.5);
  pass(ink, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
