/** Procedural textures drawn on a canvas at runtime: brushed metal, paper fibre, a compass dial and pole letters. */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace, type Texture } from 'three';

let seed = 1234567;
const rand = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** A tangent-space normal map of fine streaks running along u, like brushed or ground metal. */
export function brushedNormal(): Texture {
  const W = 256;
  const H = 256;
  const h = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const row = rand() * 0.6;
    let v = rand();
    for (let x = 0; x < W; x++) {
      v += (rand() - 0.5) * 0.08;
      v *= 0.995;
      h[y * W + x] = row + v * 0.4 + rand() * 0.05;
    }
  }
  const [c, g] = canvas(W, H);
  const img = g.createImageData(W, H);
  const at = (x: number, y: number) => h[((y + H) % H) * W + ((x + W) % W)]!;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * 1.5;
      const ny = (at(x, y - 1) - at(x, y + 1)) * 1.5;
      const l = Math.hypot(nx, ny, 1);
      const i = (y * W + x) * 4;
      img.data[i] = ((nx / l) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = NoColorSpace;
  return t;
}

/** Off-white drawing paper with fine grain and scattered fibres. Returns the colour map and a matching bump map. */
export function paperTextures(): { map: Texture; bump: Texture } {
  const W = 2048;
  const H = 1448;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#f5f3ee';
  g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 7;
    d[i] = d[i]! + n;
    d[i + 1] = d[i + 1]! + n;
    d[i + 2] = d[i + 2]! + n * 1.1;
  }
  g.putImageData(img, 0, 0);
  g.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const len = 6 + rand() * 26;
    const a = rand() * Math.PI * 2;
    const dark = rand() < 0.55;
    g.strokeStyle = dark ? `rgba(120,110,95,${0.05 + rand() * 0.07})` : `rgba(255,255,255,${0.25 + rand() * 0.3})`;
    g.lineWidth = 0.6 + rand() * 0.9;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a + 0.6) * len * 0.5, y + Math.sin(a + 0.6) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  // Soft cloudy formation of the sheet.
  for (let i = 0; i < 140; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 30 + rand() * 120;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(200,192,178,${0.025 + rand() * 0.03})`);
    grad.addColorStop(1, 'rgba(200,192,178,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new CanvasTexture(c);
  bump.colorSpace = NoColorSpace;
  return { map, bump };
}

/** A white compass card with degree ticks and the four cardinal letters; north is at the top of the canvas. */
export function compassDial(): Texture {
  const S = 512;
  const [c, g] = canvas(S, S);
  const r = S / 2;
  g.fillStyle = '#fbfaf6';
  g.beginPath();
  g.arc(r, r, r, 0, Math.PI * 2);
  g.fill();
  g.translate(r, r);
  for (let deg = 0; deg < 360; deg += 5) {
    const a = (deg * Math.PI) / 180;
    const major = deg % 30 === 0;
    g.strokeStyle = '#22262c';
    g.lineWidth = major ? 4 : 2;
    g.beginPath();
    g.moveTo(Math.sin(a) * (r - 8), -Math.cos(a) * (r - 8));
    g.lineTo(Math.sin(a) * (r - (major ? 46 : 28)), -Math.cos(a) * (r - (major ? 46 : 28)));
    g.stroke();
  }
  g.font = '600 58px system-ui, Segoe UI, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const letters: [string, number][] = [
    ['N', 0],
    ['E', 90],
    ['S', 180],
    ['W', 270],
  ];
  for (const [L, deg] of letters) {
    const a = (deg * Math.PI) / 180;
    g.save();
    g.translate(Math.sin(a) * (r - 92), -Math.cos(a) * (r - 92));
    g.rotate(a);
    g.fillStyle = L === 'N' ? '#c8262b' : '#22262c';
    g.fillText(L, 0, 0);
    g.restore();
  }
  g.strokeStyle = '#9aa0a8';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, r - 130, 0, Math.PI * 2);
  g.stroke();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A letter stamped into the paint: a recessed shadow edge with a bright metal fill, on a transparent ground. */
export function poleLetter(letter: string): Texture {
  const S = 256;
  const [c, g] = canvas(S, S);
  g.font = '700 190px system-ui, Segoe UI, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillText(letter, S / 2 - 5, S / 2 + 12);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillText(letter, S / 2 + 4, S / 2 + 4);
  g.fillStyle = '#e9eaec';
  g.fillText(letter, S / 2, S / 2 + 8);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A soft round shadow for an object resting on the paper: dark in the middle, fading to nothing at the edge. */
export function blobShadow(): Texture {
  const S = 128;
  const [c, g] = canvas(S, S);
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const t = new CanvasTexture(c);
  t.colorSpace = NoColorSpace;
  return t;
}
