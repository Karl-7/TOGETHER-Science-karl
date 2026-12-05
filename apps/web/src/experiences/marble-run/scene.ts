// Drawing for Roll the marble. The board is painted in metres (x right, y down) inside a transform that is turned
// a quarter turn on wide screens. Everything that never moves (table, rails, grain, posts, blocks) is painted once
// into a layer per size; each frame only adds the tilt light, the marble and its shadow.
import { BOARD_H, BOARD_W, MARBLE_R, type Board, type Marble, type Tilt } from './model';

type Ctx = CanvasRenderingContext2D;

/** Rail width around the board (m). */
export const RAIL = 0.024;
/** Light comes from the top left of the screen. */
export const LIGHT: [number, number] = [-0.55, -0.83];

export interface Frame {
  s: number;
  cx: number;
  cy: number;
  /** 0 on tall screens, -PI/2 on wide ones. */
  rot: number;
}

export function frameFor(w: number, h: number, padTop = 12, padBottom = 12): Frame {
  const tall = h >= w * 0.95;
  const span = 2 * RAIL + 0.012;
  const avail = h - padTop - padBottom;
  const cy = padTop + avail / 2;
  if (tall) {
    const s = Math.min((w - 20) / (BOARD_W + span), avail / (BOARD_H + span));
    return { s, cx: w / 2, cy, rot: 0 };
  }
  const s = Math.min((w - 40) / (BOARD_H + span), avail / (BOARD_W + span));
  return { s, cx: w / 2, cy, rot: -Math.PI / 2 };
}

/** A vector on the screen to the board's frame. */
export const toBoard = (rot: number, sx: number, sy: number): [number, number] => (rot === 0 ? [sx, sy] : [-sy, sx]);

export function enterBoard(ctx: Ctx, f: Frame) {
  ctx.translate(f.cx, f.cy);
  ctx.rotate(f.rot);
  ctx.scale(f.s, f.s);
  ctx.translate(-BOARD_W / 2, -BOARD_H / 2);
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function paintTable(ctx: Ctx, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#eceae6');
  g.addColorStop(1, '#dedad3');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const v = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(255,255,255,0.35)');
  v.addColorStop(1, 'rgba(60,50,40,0.12)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
}

/** Maple planks with wavy grain, a couple of knots and a satin varnish. */
function paintWood(ctx: Ctx, s: number) {
  const rand = rng(7);
  const planks = 3;
  const pw = BOARD_W / planks;
  const tones = ['#d8b388', '#cfa77a', '#dbb98f'];
  const px = 1 / s;
  for (let p = 0; p < planks; p++) {
    const x0 = p * pw;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, pw, BOARD_H);
    ctx.clip();
    const base = ctx.createLinearGradient(x0, 0, x0 + pw, 0);
    base.addColorStop(0, tones[p]!);
    base.addColorStop(0.5, tones[(p + 1) % 3]!);
    base.addColorStop(1, tones[p]!);
    ctx.fillStyle = base;
    ctx.fillRect(x0, 0, pw, BOARD_H);
    // Knot centres bend the grain around them.
    const knots = Array.from({ length: p === 1 ? 1 : 0 }, () => ({ x: x0 + pw * (0.3 + rand() * 0.4), y: BOARD_H * (0.2 + rand() * 0.6) }));
    const phase = rand() * 10;
    const lines = Math.round(pw / 0.0032);
    for (let i = 0; i < lines; i++) {
      const gx = x0 + (i + rand() * 0.6) * (pw / lines);
      const amp = 0.002 + rand() * 0.004;
      const freq = 9 + rand() * 6;
      const dark = rand();
      ctx.strokeStyle = dark > 0.82 ? `rgba(120,72,34,${(0.22 + rand() * 0.12).toFixed(3)})` : `rgba(140,90,48,${(0.07 + rand() * 0.1).toFixed(3)})`;
      ctx.lineWidth = (dark > 0.82 ? 1.6 : 0.8 + rand()) * px;
      ctx.beginPath();
      for (let y = -0.01; y <= BOARD_H + 0.01; y += 0.012) {
        let x = gx + amp * Math.sin(y * freq + phase + i * 0.07) + 0.0015 * Math.sin(y * 41 + i);
        for (const k of knots) {
          const dy = y - k.y;
          const dx = x - k.x;
          const f = Math.exp(-(dy * dy) / 0.0009) * Math.exp(-(dx * dx) / 0.0012);
          x += Math.sign(dx || 1) * f * 0.012;
        }
        if (y < 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (const k of knots) {
      for (let r = 5; r >= 1; r--) {
        ctx.strokeStyle = `rgba(110,62,26,${(0.1 + 0.07 * (5 - r)).toFixed(3)})`;
        ctx.lineWidth = 1.2 * px;
        ctx.beginPath();
        ctx.ellipse(k.x, k.y, r * 0.0016, r * 0.0034, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(96,52,20,0.55)';
      ctx.beginPath();
      ctx.ellipse(k.x, k.y, 0.0016, 0.0032, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    if (p > 0) {
      ctx.fillStyle = 'rgba(80,45,20,0.35)';
      ctx.fillRect(x0 - 0.6 * px, 0, 1.2 * px, BOARD_H);
      ctx.fillStyle = 'rgba(255,240,220,0.35)';
      ctx.fillRect(x0 + 0.6 * px, 0, 1 * px, BOARD_H);
    }
  }
  const sheen = ctx.createLinearGradient(0, 0, BOARD_W, BOARD_H);
  sheen.addColorStop(0, 'rgba(255,250,240,0.16)');
  sheen.addColorStop(0.45, 'rgba(255,250,240,0.02)');
  sheen.addColorStop(1, 'rgba(60,30,10,0.08)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);
}

function paintRails(ctx: Ctx, s: number, lb: [number, number]) {
  const px = 1 / s;
  // Rails cast a soft shadow onto the board on the side away from the light.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, BOARD_W, BOARD_H);
  ctx.clip();
  const sh = 0.012;
  const edges: Array<[number, number, number, number, number, number, number, number]> = [
    [0, 0, BOARD_W, sh, 0, 0, 0, sh],
    [0, 0, sh, BOARD_H, 0, 0, sh, 0],
    [0, BOARD_H - sh, BOARD_W, sh, 0, BOARD_H, 0, BOARD_H - sh],
    [BOARD_W - sh, 0, sh, BOARD_H, BOARD_W, 0, BOARD_W - sh, 0],
  ];
  const weights = [Math.max(0, -lb[1]), Math.max(0, -lb[0]), Math.max(0, lb[1]), Math.max(0, lb[0])];
  edges.forEach(([x, y, w, h, gx0, gy0, gx1, gy1], i) => {
    const a = 0.1 + 0.32 * weights[i]!;
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    g.addColorStop(0, `rgba(40,22,8,${a.toFixed(3)})`);
    g.addColorStop(1, 'rgba(40,22,8,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  });
  ctx.restore();

  // Walnut frame with a rounded outer edge and a lit bevel.
  const o = RAIL;
  ctx.save();
  rr(ctx, -o, -o, BOARD_W + 2 * o, BOARD_H + 2 * o, o * 0.6);
  ctx.rect(BOARD_W, 0, -BOARD_W, BOARD_H);
  const g = ctx.createLinearGradient(-o + lb[0] * 0.2, -o, BOARD_W + o, BOARD_H + o);
  g.addColorStop(0, '#8a5a34');
  g.addColorStop(0.5, '#6c4224');
  g.addColorStop(1, '#4e2e17');
  ctx.fillStyle = g;
  ctx.fill('evenodd');
  ctx.clip('evenodd');
  const rand = rng(31);
  ctx.lineWidth = px;
  for (let i = 0; i < 70; i++) {
    const t = rand();
    ctx.strokeStyle = `rgba(30,14,4,${(0.08 + rand() * 0.14).toFixed(3)})`;
    ctx.beginPath();
    const off = -o + rand() * o;
    if (i % 2) {
      ctx.moveTo(-o, off + t * 0.002);
      ctx.bezierCurveTo(BOARD_W * 0.3, off + 0.004 * rand(), BOARD_W * 0.7, off - 0.004 * rand(), BOARD_W + o, off);
      ctx.moveTo(-o, BOARD_H - off);
      ctx.bezierCurveTo(BOARD_W * 0.3, BOARD_H - off + 0.004 * rand(), BOARD_W * 0.7, BOARD_H - off, BOARD_W + o, BOARD_H - off);
    } else {
      ctx.moveTo(off, -o);
      ctx.bezierCurveTo(off + 0.004 * rand(), BOARD_H * 0.3, off - 0.004 * rand(), BOARD_H * 0.7, off, BOARD_H + o);
      ctx.moveTo(BOARD_W - off, -o);
      ctx.bezierCurveTo(BOARD_W - off + 0.004 * rand(), BOARD_H * 0.3, BOARD_W - off, BOARD_H * 0.7, BOARD_W - off, BOARD_H + o);
    }
    ctx.stroke();
  }
  ctx.restore();
  // Inner bevel: lit on the edges facing the light, dark on the others.
  ctx.lineWidth = 2 * px;
  ctx.strokeStyle = 'rgba(255,225,190,0.5)';
  ctx.beginPath();
  ctx.moveTo(BOARD_W + px, -px);
  ctx.lineTo(BOARD_W + px, BOARD_H + px);
  ctx.lineTo(-px, BOARD_H + px);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(30,14,4,0.55)';
  ctx.beginPath();
  ctx.moveTo(-px, BOARD_H + px);
  ctx.lineTo(-px, -px);
  ctx.lineTo(BOARD_W + px, -px);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,230,200,0.28)';
  ctx.lineWidth = 1.5 * px;
  rr(ctx, -o + px, -o + px, BOARD_W + 2 * o - 2 * px, BOARD_H + 2 * o - 2 * px, o * 0.55);
  ctx.stroke();
}

function paintPost(ctx: Ctx, x: number, y: number, r: number, lb: [number, number]) {
  const sx = -lb[0] * r * 0.5;
  const sy = -lb[1] * r * 0.5;
  const sh = ctx.createRadialGradient(x + sx, y + sy, r * 0.6, x + sx, y + sy, r * 1.5);
  sh.addColorStop(0, 'rgba(40,20,5,0.4)');
  sh.addColorStop(1, 'rgba(40,20,5,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(x + sx, y + sy, r * 1.5, 0, Math.PI * 2);
  ctx.fill();
  // Black rubber ring.
  const ring = ctx.createRadialGradient(x + lb[0] * r * 0.4, y + lb[1] * r * 0.4, r * 0.1, x, y, r);
  ring.addColorStop(0, '#555');
  ring.addColorStop(0.7, '#222');
  ring.addColorStop(1, '#0d0d0d');
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // Brass cap.
  const c = r * 0.62;
  const cap = ctx.createRadialGradient(x + lb[0] * c * 0.45, y + lb[1] * c * 0.45, c * 0.05, x, y, c);
  cap.addColorStop(0, '#fff3c8');
  cap.addColorStop(0.35, '#e0b55a');
  cap.addColorStop(0.8, '#9a6c1e');
  cap.addColorStop(1, '#5e3f0c');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(x, y, c, 0, Math.PI * 2);
  ctx.fill();
}

function paintBlock(ctx: Ctx, b: { x: number; y: number; w: number; h: number }, s: number, lb: [number, number]) {
  const px = 1 / s;
  const d = 0.006;
  ctx.fillStyle = 'rgba(40,20,5,0.3)';
  rr(ctx, b.x - lb[0] * d, b.y - lb[1] * d, b.w, b.h, 0.003);
  ctx.fill();
  const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
  g.addColorStop(0, '#87562f');
  g.addColorStop(1, '#55321a');
  ctx.fillStyle = g;
  rr(ctx, b.x, b.y, b.w, b.h, 0.003);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,225,190,0.45)';
  ctx.lineWidth = 1.5 * px;
  ctx.stroke();
}

/** The static scene for one size, painted once and copied every frame. */
export class StaticLayer {
  private canvas: HTMLCanvasElement | null = null;
  private key = '';

  /** Copy a rectangle (CSS px) of the cached scene back onto the canvas. Call after `draw` has built it. */
  blit(ctx: Ctx, x: number, y: number, w: number, h: number, dpr: number) {
    if (!this.canvas) return;
    const sx = Math.max(0, Math.floor(x * dpr));
    const sy = Math.max(0, Math.floor(y * dpr));
    const sw = Math.min(this.canvas.width - sx, Math.ceil(w * dpr) + 2);
    const sh = Math.min(this.canvas.height - sy, Math.ceil(h * dpr) + 2);
    if (sw <= 0 || sh <= 0) return;
    ctx.drawImage(this.canvas, sx, sy, sw, sh, sx / dpr, sy / dpr, sw / dpr, sh / dpr);
  }

  /** True when the next `draw` would rebuild the layer. */
  stale(w: number, h: number, dpr: number, f: Frame) {
    return `${w}x${h}@${dpr}|${f.s.toFixed(3)}|${f.rot}` !== this.key || !this.canvas;
  }

  draw(ctx: Ctx, w: number, h: number, dpr: number, f: Frame, board: Board) {
    const key = `${w}x${h}@${dpr}|${f.s.toFixed(3)}|${f.rot}`;
    if (key !== this.key || !this.canvas) {
      const c = this.canvas ?? document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      const lc = c.getContext('2d');
      if (lc) {
        lc.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintTable(lc, w, h);
        const lb = toBoard(f.rot, LIGHT[0], LIGHT[1]);
        lc.save();
        enterBoard(lc, f);
        // Board drop shadow on the table.
        lc.save();
        lc.shadowColor = 'rgba(40,28,16,0.32)';
        lc.shadowBlur = 0.03 * f.s;
        const off = toScreen(f.rot, -lb[0] * 0.012 * f.s, -lb[1] * 0.012 * f.s);
        lc.shadowOffsetX = off[0];
        lc.shadowOffsetY = off[1];
        lc.fillStyle = '#5a3820';
        rr(lc, -RAIL, -RAIL, BOARD_W + 2 * RAIL, BOARD_H + 2 * RAIL, RAIL * 0.6);
        lc.fill();
        lc.restore();
        paintWood(lc, f.s);
        paintRails(lc, f.s, lb);
        for (const b of board.blocks) paintBlock(lc, b, f.s, lb);
        for (const p of board.posts) paintPost(lc, p.x, p.y, p.r, lb);
        lc.restore();
      }
      this.canvas = c;
      this.key = key;
    }
    ctx.drawImage(this.canvas, 0, 0, w, h);
  }
}

/** A board-frame vector back to the screen (shadow offsets are in screen space). */
const toScreen = (rot: number, bx: number, by: number): [number, number] => (rot === 0 ? [bx, by] : [by, -bx]);

/** Tilt light: the half of the board turned toward the light brightens, the other half dims. Board frame. */
/** A coarse key for the tilt light, so the whole board is only repainted when it visibly changes. */
export function tiltLightKey(tilt: Tilt): string {
  const sx = Math.sin(tilt.x);
  const sy = Math.sin(tilt.y);
  const mag = Math.hypot(sx, sy);
  if (mag < 0.004) return 'flat';
  return `${Math.round(Math.atan2(sy, sx) * 30)}|${Math.round(Math.min(0.2, mag * 0.55) * 250)}`;
}

/** Where the marble and its shadow sit on screen (CSS px), as [x, y, w, h]. */
export function marbleBox(f: Frame, mx: number, my: number): [number, number, number, number] {
  const u = f.s * (mx - BOARD_W / 2);
  const v = f.s * (my - BOARD_H / 2);
  const x = f.rot === 0 ? f.cx + u : f.cx + v;
  const y = f.rot === 0 ? f.cy + v : f.cy - u;
  const r = MARBLE_R * f.s * 2.1 + 3;
  return [x - r, y - r, 2 * r, 2 * r];
}

export function drawTiltLight(ctx: Ctx, tilt: Tilt, lb: [number, number]) {
  const sx = Math.sin(tilt.x);
  const sy = Math.sin(tilt.y);
  const mag = Math.hypot(sx, sy);
  if (mag < 0.004) return;
  // The low side faces the light when it points away from where the light comes from.
  const facing = -(sx * lb[0] + sy * lb[1]) / mag;
  const a = Math.min(0.2, mag * 0.55);
  const g = ctx.createLinearGradient(BOARD_W / 2 - (sx / mag) * BOARD_H * 0.6, BOARD_H / 2 - (sy / mag) * BOARD_H * 0.6, BOARD_W / 2 + (sx / mag) * BOARD_H * 0.6, BOARD_H / 2 + (sy / mag) * BOARD_H * 0.6);
  const lit = `rgba(255,248,232,${(a * Math.max(0, facing)).toFixed(3)})`;
  const dim = `rgba(40,20,6,${(a * 0.8).toFixed(3)})`;
  g.addColorStop(0, facing > 0 ? dim : lit);
  g.addColorStop(0.5, 'rgba(0,0,0,0)');
  g.addColorStop(1, facing > 0 ? lit : dim);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);
}

// The swirl inside the glass: three coloured vanes on a sphere of 0.7 r, in the marble's own frame.
const VANES: Array<{ pts: Array<[number, number, number]>; col: string }> = (() => {
  const out: Array<{ pts: Array<[number, number, number]>; col: string }> = [];
  const cols = ['232,96,40', '40,120,220', '250,250,245'];
  for (let v = 0; v < 3; v++) {
    const pts: Array<[number, number, number]> = [];
    const tw = (v * 2 * Math.PI) / 3;
    for (let i = 0; i <= 14; i++) {
      const t = -1 + (2 * i) / 14;
      const rad = 0.72 * Math.sqrt(1 - 0.35 * t * t);
      const a = tw + t * 1.3;
      pts.push([rad * Math.cos(a) * Math.cos(t * 0.6), rad * Math.sin(a) * Math.cos(t * 0.6), t * 0.62]);
    }
    out.push({ pts, col: cols[v]! });
  }
  return out;
})();

/** Contact shadow on the board, plus the bright caustic a glass ball focuses inside it. */
export function drawMarbleShadow(ctx: Ctx, m: Marble, lb: [number, number]) {
  const R = MARBLE_R;
  const sx = m.x - lb[0] * R * 0.55;
  const sy = m.y - lb[1] * R * 0.55;
  const g = ctx.createRadialGradient(sx, sy, R * 0.15, sx, sy, R * 1.35);
  g.addColorStop(0, 'rgba(30,16,4,0.55)');
  g.addColorStop(0.55, 'rgba(30,16,4,0.22)');
  g.addColorStop(1, 'rgba(30,16,4,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(sx, sy, R * 1.35, 0, Math.PI * 2);
  ctx.fill();
  const cx = m.x - lb[0] * R * 0.7;
  const cy = m.y - lb[1] * R * 0.7;
  const c = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42);
  c.addColorStop(0, 'rgba(255,250,215,0.75)');
  c.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.42, 0, Math.PI * 2);
  ctx.fill();
}

/** A clear glass marble with a coloured swirl that turns as it rolls, a Fresnel rim and a specular highlight. */
export function drawMarble(ctx: Ctx, m: Marble, lb: [number, number], s: number) {
  const R = MARBLE_R;
  const { x, y, rot } = m;
  const body = ctx.createRadialGradient(x + lb[0] * R * 0.25, y + lb[1] * R * 0.25, R * 0.1, x, y, R);
  body.addColorStop(0, 'rgba(225,245,240,0.35)');
  body.addColorStop(0.7, 'rgba(120,180,175,0.45)');
  body.addColorStop(1, 'rgba(25,70,70,0.85)');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.fill();

  // Vanes: back halves faint (seen through the glass), front halves bright. z < 0 faces the viewer.
  ctx.lineCap = 'round';
  const lw = Math.max(1.2 / s, R * 0.16);
  for (let pass = 0; pass < 2; pass++) {
    for (const v of VANES) {
      let prev: [number, number, number] | null = null;
      for (const p of v.pts) {
        const wx = rot[0]! * p[0] + rot[1]! * p[1] + rot[2]! * p[2];
        const wy = rot[3]! * p[0] + rot[4]! * p[1] + rot[5]! * p[2];
        const wz = rot[6]! * p[0] + rot[7]! * p[1] + rot[8]! * p[2];
        const cur: [number, number, number] = [wx, wy, wz];
        if (prev) {
          const z = (prev[2] + wz) / 2;
          const front = z < 0;
          if (front === (pass === 1)) {
            ctx.strokeStyle = `rgba(${v.col},${front ? (0.6 + 0.35 * Math.min(1, -z / 0.7)).toFixed(3) : '0.28'})`;
            ctx.lineWidth = lw * (front ? 1 + 0.3 * Math.min(1, -z / 0.7) : 0.8);
            ctx.beginPath();
            ctx.moveTo(x + prev[0] * R, y + prev[1] * R);
            ctx.lineTo(x + wx * R, y + wy * R);
            ctx.stroke();
          }
        }
        prev = cur;
      }
    }
  }

  // Fresnel rim and the window reflection.
  const rim = ctx.createRadialGradient(x, y, R * 0.72, x, y, R);
  rim.addColorStop(0, 'rgba(255,255,255,0)');
  rim.addColorStop(1, 'rgba(10,40,40,0.45)');
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.fill();
  const hx = x + lb[0] * R * 0.42;
  const hy = y + lb[1] * R * 0.42;
  const hl = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 0.42);
  hl.addColorStop(0, 'rgba(255,255,255,0.98)');
  hl.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.beginPath();
  ctx.arc(hx, hy, R * 0.42, 0, Math.PI * 2);
  ctx.fill();
  // Soft bounce light on the far rim.
  ctx.strokeStyle = 'rgba(255,250,235,0.45)';
  ctx.lineWidth = R * 0.1;
  const ang = Math.atan2(-lb[1], -lb[0]);
  ctx.beginPath();
  ctx.arc(x, y, R * 0.86, ang - 0.7, ang + 0.7);
  ctx.stroke();
}
