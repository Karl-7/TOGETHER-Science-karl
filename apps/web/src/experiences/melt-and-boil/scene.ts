// Drawing for melt and boil: a glass beaker on a temperature-controlled plate, with ice, water, bubbles, steam,
// a thermometer and a temperature trace. Everything that does not change frame to frame (wall, bench, plate body,
// glass, graduations, chart frame) is painted once into two cached layers, behind and in front of the contents.
import {
  BEAKER_D,
  BEAKER_H,
  PLATE_MAX,
  PLATE_MIN,
  T_BOIL,
  boilStrength,
  clamp,
  contents,
  iceOf,
  nucleation,
  rng,
  stateOf,
  tempOf,
  type Sample,
  type Trace,
} from './model';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const ELL = 0.16; // ellipse ry/rx for the round beaker seen slightly from above
const T_LO = -30;
const T_HI = 110;
const TRACE_SPAN = 600; // simulated seconds shown on the trace

export interface Layout {
  w: number;
  h: number;
  /** px per cm */
  k: number;
  cx: number;
  /** inner left, right, floor, rim (px) */
  il: number;
  ir: number;
  floor: number;
  rim: number;
  plateTop: number;
  thermoX: number;
  thermoTop: number;
  thermoBot: number;
  chart: { x: number; y: number; w: number; h: number } | null;
}

export function layout(w: number, h: number, opts: { chart: boolean; top?: number; bottom?: number } = { chart: true }): Layout {
  const portrait = h > w * 1.1;
  const top = opts.top ?? 0;
  const bottom = opts.bottom ?? 0;
  let chart: Layout['chart'] = null;
  let sx = 0;
  let sw = w;
  let sy = top;
  let sh = h - top - bottom;
  if (opts.chart) {
    if (portrait) {
      const ch = clamp(sh * 0.2, 110, 170);
      chart = { x: 14, y: h - bottom - ch - 6, w: w - 28, h: ch };
      sh -= ch + 10;
    } else {
      const cw = clamp(w * 0.3, 240, 380);
      const ch = clamp(cw * 0.6, 150, 230);
      const kk = Math.min(sh / 22.5, (w - cw - 30) / 15);
      const group = Math.min(w - 20, 15 * kk + 40 + cw);
      const gx = (w - group) / 2;
      sw = group - cw - 40;
      sx = gx;
      chart = { x: gx + sw + 40, y: Math.max(top, (h - ch) / 2 - 20), w: cw, h: ch };
    }
  }
  // Scene stack, in cm: steam room 6, beaker 11.6, plate 4.4.
  const k = Math.min(sh / 22.5, sw / 15);
  const cx = sx + sw / 2;
  const plateTop = sy + sh - 4.6 * k;
  const floor = plateTop - 0.55 * k;
  const rim = floor - BEAKER_H * k;
  const il = cx - (BEAKER_D / 2) * k;
  const ir = cx + (BEAKER_D / 2) * k;
  return {
    w,
    h,
    k,
    cx,
    il,
    ir,
    floor,
    rim,
    plateTop,
    thermoX: ir - 1.5 * k,
    thermoTop: rim - 3.2 * k,
    thermoBot: floor - 1.0 * k,
    chart,
  };
}

/* ---------------- cached layers ---------------- */

export interface Layers {
  key: string;
  back: HTMLCanvasElement;
  front: HTMLCanvasElement;
}

function makeCanvas(w: number, h: number, dpr: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [c, g] as const;
}

export function buildLayers(L: Layout, dpr: number, key: string): Layers {
  const [back, b] = makeCanvas(L.w, L.h, dpr);
  const [front, f] = makeCanvas(L.w, L.h, dpr);
  drawBack(b, L);
  drawFront(f, L);
  return { key, back, front };
}

function drawBack(c: CanvasRenderingContext2D, L: Layout) {
  const { w, h, k, cx } = L;
  const bench = L.plateTop + 4.1 * k;
  const wall = c.createLinearGradient(0, 0, 0, bench);
  wall.addColorStop(0, '#f3f5f7');
  wall.addColorStop(1, '#e3e8ec');
  c.fillStyle = wall;
  c.fillRect(0, 0, w, bench);
  const top = c.createLinearGradient(0, bench, 0, h);
  top.addColorStop(0, '#cfd5db');
  top.addColorStop(0.04, '#bfc6cd');
  top.addColorStop(1, '#a9b1b9');
  c.fillStyle = top;
  c.fillRect(0, bench, w, h - bench);
  // soft shadow of the plate on the bench
  const sh = c.createRadialGradient(cx, bench + 0.2 * k, 0, cx, bench + 0.2 * k, 8 * k);
  sh.addColorStop(0, 'rgba(30,40,50,.32)');
  sh.addColorStop(1, 'rgba(30,40,50,0)');
  c.fillStyle = sh;
  c.save();
  c.translate(cx, bench + 0.2 * k);
  c.scale(1, 0.18);
  c.beginPath();
  c.arc(0, 0, 8 * k, 0, Math.PI * 2);
  c.fill();
  c.restore();

  // plate body
  const pw = 13 * k;
  const px = cx - pw / 2;
  const py = L.plateTop + 0.5 * k;
  const ph = 3.5 * k;
  const body = c.createLinearGradient(0, py, 0, py + ph);
  body.addColorStop(0, '#f7f8f9');
  body.addColorStop(0.5, '#e4e7ea');
  body.addColorStop(1, '#c9ced3');
  c.fillStyle = body;
  c.beginPath();
  c.roundRect(px, py, pw, ph, 0.5 * k);
  c.fill();
  c.strokeStyle = 'rgba(40,50,60,.25)';
  c.lineWidth = 1;
  c.stroke();
  // control strip
  c.fillStyle = '#2a3038';
  c.beginPath();
  c.roundRect(px + 0.7 * k, py + 1.1 * k, 3.6 * k, 1.5 * k, 0.25 * k);
  c.fill();
  // knob
  const kx = px + pw - 2.0 * k;
  const ky = py + ph * 0.55;
  const kn = c.createRadialGradient(kx - 0.3 * k, ky - 0.3 * k, 0, kx, ky, 1.0 * k);
  kn.addColorStop(0, '#fdfdfd');
  kn.addColorStop(1, '#9aa2aa');
  c.fillStyle = kn;
  c.beginPath();
  c.arc(kx, ky, 0.95 * k, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = 'rgba(40,50,60,.35)';
  c.stroke();
  // ceramic top plate (base colour; heat glow is drawn live over it)
  c.fillStyle = '#d9dcdf';
  c.beginPath();
  c.roundRect(cx - 6 * k, L.plateTop, 12 * k, 0.6 * k, 0.15 * k);
  c.fill();
  c.strokeStyle = 'rgba(40,50,60,.3)';
  c.stroke();

  // back wall of the beaker
  const gl = c.createLinearGradient(L.il, 0, L.ir, 0);
  gl.addColorStop(0, 'rgba(255,255,255,.35)');
  gl.addColorStop(0.5, 'rgba(255,255,255,.08)');
  gl.addColorStop(1, 'rgba(255,255,255,.3)');
  c.fillStyle = gl;
  c.fillRect(L.il, L.rim, L.ir - L.il, L.floor - L.rim);
  c.strokeStyle = 'rgba(120,140,155,.35)';
  c.lineWidth = 1;
  c.beginPath();
  c.ellipse(cx, L.rim, (L.ir - L.il) / 2, (L.ir - L.il) * ELL * 0.5, 0, Math.PI, Math.PI * 2);
  c.stroke();
}

function drawFront(c: CanvasRenderingContext2D, L: Layout) {
  const { k, cx, il, ir, floor, rim } = L;
  const rx = (ir - il) / 2;
  const ry = rx * ELL;
  const wall = 0.22 * k;
  // glass outline: two walls, curved base and lip
  c.strokeStyle = 'rgba(110,130,145,.55)';
  c.lineWidth = Math.max(1.2, 0.06 * k);
  c.beginPath();
  c.moveTo(il - wall, rim - 0.1 * k);
  c.lineTo(il - wall, floor);
  c.ellipse(cx, floor, rx + wall, ry + wall * 0.5, 0, Math.PI, 0, true);
  c.lineTo(ir + wall, rim - 0.1 * k);
  c.stroke();
  c.beginPath();
  c.ellipse(cx, rim, rx + wall * 0.5, ry, 0, 0, Math.PI);
  c.stroke();
  c.strokeStyle = 'rgba(110,130,145,.3)';
  c.beginPath();
  c.ellipse(cx, floor, rx, ry, 0, 0, Math.PI);
  c.stroke();
  // pouring lip
  c.beginPath();
  c.moveTo(il - wall, rim - 0.1 * k);
  c.quadraticCurveTo(il - wall - 0.5 * k, rim - 0.4 * k, il - wall - 0.7 * k, rim - 0.5 * k);
  c.stroke();
  // highlights
  const hl = c.createLinearGradient(il, 0, il + 1.4 * k, 0);
  hl.addColorStop(0, 'rgba(255,255,255,0)');
  hl.addColorStop(0.5, 'rgba(255,255,255,.55)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = hl;
  c.fillRect(il + 0.3 * k, rim + 0.6 * k, 1.4 * k, (floor - rim) * 0.8);
  c.fillStyle = 'rgba(255,255,255,.28)';
  c.fillRect(ir - 0.9 * k, rim + 0.8 * k, 0.25 * k, (floor - rim) * 0.7);
  // graduations every 50 ml (beaker area 50.3 cm² so ~1 cm per 50 ml)
  c.strokeStyle = 'rgba(70,85,100,.55)';
  c.fillStyle = 'rgba(70,85,100,.7)';
  c.lineWidth = 1;
  c.font = `500 ${Math.max(8, 0.5 * k).toFixed(1)}px ${FONT}`;
  c.textBaseline = 'middle';
  for (let ml = 50; ml <= 400; ml += 50) {
    const y = floor - (ml / 50.27) * k;
    const major = ml % 100 === 0;
    c.beginPath();
    c.moveTo(il + 2.2 * k, y);
    c.lineTo(il + (major ? 3.4 : 2.9) * k, y);
    c.stroke();
  }

  // thermometer glass (column is drawn live)
  const tx = L.thermoX;
  const tw = 0.42 * k;
  c.fillStyle = 'rgba(255,255,255,.55)';
  c.strokeStyle = 'rgba(110,130,145,.6)';
  c.beginPath();
  c.roundRect(tx - tw / 2, L.thermoTop, tw, L.thermoBot - L.thermoTop, tw / 2);
  c.fill();
  c.stroke();
  c.fillStyle = 'rgba(70,85,100,.8)';
  c.font = `500 ${Math.max(8, 0.44 * k).toFixed(1)}px ${FONT}`;
  c.textAlign = 'right';
  for (let t = -20; t <= 110; t += 10) {
    const y = thermoY(L, t);
    const major = t % 50 === 0;
    c.beginPath();
    c.moveTo(tx - tw / 2, y);
    c.lineTo(tx - tw / 2 - (major ? 0.4 : 0.22) * k, y);
    c.strokeStyle = 'rgba(70,85,100,.6)';
    c.stroke();
    if (major) c.fillText(`${t}`, tx - tw / 2 - 0.5 * k, y);
  }
  c.textAlign = 'left';

  if (L.chart) drawChartFrame(c, L.chart);
}

const thermoY = (L: Layout, t: number) => {
  const top = L.thermoTop + 0.5 * L.k;
  const bot = L.thermoBot - 0.9 * L.k;
  return bot - ((t - T_LO) / (T_HI - T_LO)) * (bot - top);
};

function chartInner(ch: NonNullable<Layout['chart']>) {
  return { x: ch.x + 38, y: ch.y + 16, w: ch.w - 52, h: ch.h - 40 };
}
const chartY = (r: ReturnType<typeof chartInner>, t: number) => r.y + r.h - ((t - T_LO) / (T_HI - T_LO)) * r.h;

function drawChartFrame(c: CanvasRenderingContext2D, ch: NonNullable<Layout['chart']>) {
  c.fillStyle = 'rgba(255,255,255,.82)';
  c.strokeStyle = 'rgba(20,30,50,.1)';
  c.lineWidth = 1;
  c.beginPath();
  c.roundRect(ch.x, ch.y, ch.w, ch.h, 12);
  c.fill();
  c.stroke();
  c.fillStyle = 'rgba(27,34,48,.62)';
  c.textBaseline = 'middle';
  const r = chartInner(ch);
  c.font = `500 11px ${FONT}`;
  c.textAlign = 'right';
  for (const t of [0, 50, 100]) {
    const y = chartY(r, t);
    c.strokeStyle = t === 50 ? 'rgba(20,30,50,.08)' : 'rgba(20,30,50,.2)';
    c.setLineDash(t === 50 ? [] : [4, 4]);
    c.beginPath();
    c.moveTo(r.x, y);
    c.lineTo(r.x + r.w, y);
    c.stroke();
    if (t !== 50) c.fillText(`${t}°`, r.x - 6, y);
  }
  c.setLineDash([]);
  c.textAlign = 'left';
  c.fillText('−10 min', r.x, r.y + r.h + 12);
  c.textAlign = 'right';
  c.fillText('now', r.x + r.w, r.y + r.h + 12);
  c.textAlign = 'left';
}

/* ---------------- live effects ---------------- */

interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  stuck: number;
  grow: number;
  on: boolean;
}
interface Puff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  on: boolean;
}

/** Bubbles and steam, in cm relative to the beaker floor centre (y up). */
export class Effects {
  bubbles: Bubble[] = [];
  puffs: Puff[] = [];
  private r = rng(17);
  private sites: number[];
  private bAcc = 0;
  private pAcc = 0;
  constructor(maxBubbles = 70, maxPuffs = 34) {
    for (let i = 0; i < maxBubbles; i++) this.bubbles.push({ x: 0, y: 0, r: 0, vy: 0, stuck: 0, grow: 0, on: false });
    for (let i = 0; i < maxPuffs; i++) this.puffs.push({ x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 1, on: false });
    this.sites = Array.from({ length: 14 }, () => (this.r() - 0.5) * (BEAKER_D - 1.2));
  }
  reset() {
    for (const b of this.bubbles) b.on = false;
    for (const p of this.puffs) p.on = false;
  }
  step(s: Sample, dt: number, time: number, reduced: boolean) {
    if (dt <= 0) return;
    const T = tempOf(s.h);
    const { level } = contents(s);
    const nuc = nucleation(s);
    const boil = boilStrength(s);
    const r = this.r;
    const scale = reduced ? 0.35 : 1;
    // spawn bubbles at fixed nucleation sites on the hot floor
    this.bAcc += dt * (nuc * 28 + boil * 70) * scale;
    while (this.bAcc >= 1) {
      this.bAcc -= 1;
      const b = this.bubbles.find((q) => !q.on);
      if (!b) break;
      b.on = true;
      b.x = this.sites[Math.floor(r() * this.sites.length)]! + (r() - 0.5) * 0.3;
      b.y = 0.08;
      b.r = 0.04;
      b.vy = 0;
      b.stuck = 0.15 + r() * (0.5 - boil * 0.4);
      b.grow = 0.12 + boil * 0.35 + r() * 0.1;
    }
    for (const b of this.bubbles) {
      if (!b.on) continue;
      if (b.stuck > 0) {
        b.stuck -= dt;
        b.r = Math.min(b.r + b.grow * dt * 1.4, 0.12 + boil * 0.25);
        if (level < 0.3) b.on = false;
        continue;
      }
      b.vy = Math.min(b.vy + 30 * dt, 6 + boil * 5);
      b.y += b.vy * dt;
      b.x += reduced ? 0 : Math.sin(time * 9 + b.y * 3) * 0.6 * dt;
      // below boiling the vapour condenses again as it rises into cooler water
      if (T < T_BOIL - 0.5) b.r -= dt * (0.6 + (T_BOIL - T) * 0.02);
      else b.r += dt * 0.1;
      if (b.r <= 0.02 || b.y >= level - b.r * 0.5) b.on = false;
    }
    // steam: faint evaporation from hot water, thick plumes while boiling
    const hot = iceOf(s.h) > 0 ? 0 : clamp((T - 60) / 40, 0, 1);
    this.pAcc += dt * (hot * 3 + boil * 14) * (reduced ? 0.5 : 1);
    while (this.pAcc >= 1) {
      this.pAcc -= 1;
      const p = this.puffs.find((q) => !q.on);
      if (!p) break;
      p.on = true;
      p.x = (r() - 0.5) * (BEAKER_D - 2);
      p.y = BEAKER_H - 0.2;
      p.vx = (r() - 0.5) * 0.8;
      p.vy = 1.8 + r() * 1.4 + boil * 1.2;
      p.age = 0;
      p.life = 2.2 + r() * 1.6;
      p.size = 0.9 + r() * 0.8 + boil * 0.6;
    }
    for (const p of this.puffs) {
      if (!p.on) continue;
      p.age += dt;
      p.x += (p.vx + (reduced ? 0 : Math.sin(time * 1.3 + p.y * 0.8) * 0.5)) * dt;
      p.y += p.vy * dt;
      p.vy *= 1 - 0.25 * dt;
      if (p.age >= p.life) p.on = false;
    }
  }
}

let puffSprite: HTMLCanvasElement | null = null;
function sprite() {
  if (puffSprite) return puffSprite;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,.9)');
  gr.addColorStop(0.5, 'rgba(255,255,255,.4)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  puffSprite = c;
  return c;
}

/* ---------------- one frame ---------------- */

export interface FrameState {
  s: Sample;
  fx: Effects;
  trace: Trace | null;
  setpoint: number;
  time: number;
  reduced: boolean;
}

export function drawFrame(c: CanvasRenderingContext2D, L: Layout, layers: Layers, st: FrameState) {
  const { s, fx, time, reduced } = st;
  const { k, cx, il, ir, floor } = L;
  const rx = (ir - il) / 2;
  const ry = rx * ELL;
  c.drawImage(layers.back, 0, 0, L.w, L.h);

  // plate heat glow / frost
  const heat = clamp((s.plate - 60) / (PLATE_MAX - 60), 0, 1);
  if (heat > 0.01) {
    c.fillStyle = `rgba(${Math.round(200 + 55 * heat)},${Math.round(90 - 40 * heat)},30,${(0.15 + 0.7 * heat).toFixed(3)})`;
    c.beginPath();
    c.roundRect(cx - 5.6 * k, L.plateTop + 0.05 * k, 11.2 * k, 0.5 * k, 0.15 * k);
    c.fill();
    const g = c.createRadialGradient(cx, L.plateTop, 0, cx, L.plateTop, 6 * k);
    g.addColorStop(0, `rgba(255,120,40,${(0.22 * heat).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,120,40,0)');
    c.fillStyle = g;
    c.fillRect(cx - 6 * k, L.plateTop - 6 * k, 12 * k, 6.6 * k);
  } else if (s.plate < 2) {
    const cold = clamp((2 - s.plate) / (2 - PLATE_MIN), 0, 1);
    c.fillStyle = `rgba(200,230,255,${(0.3 + 0.6 * cold).toFixed(3)})`;
    c.beginPath();
    c.roundRect(cx - 5.6 * k, L.plateTop + 0.05 * k, 11.2 * k, 0.5 * k, 0.15 * k);
    c.fill();
  }
  // plate display and indicator
  const px = cx - 6.5 * k;
  const py = L.plateTop + 0.5 * k;
  c.fillStyle = '#7fe0a8';
  c.font = `600 ${Math.max(9, 0.8 * k).toFixed(1)}px ui-monospace, Menlo, Consolas, monospace`;
  c.textBaseline = 'middle';
  c.textAlign = 'right';
  c.fillText(`${Math.round(s.plate)}°`, px + 4.0 * k, py + 1.85 * k);
  c.textAlign = 'left';
  const diff = st.setpoint - s.plate;
  c.fillStyle = diff > 3 ? '#ff5a36' : diff < -3 ? '#4aa3ff' : 'rgba(60,70,80,.35)';
  c.beginPath();
  c.arc(px + 5.2 * k, py + 1.85 * k, 0.22 * k, 0, Math.PI * 2);
  c.fill();
  // knob pointer follows the setpoint
  const kx = px + 13 * k - 2.0 * k;
  const ky = py + 3.5 * k * 0.55;
  const a = -Math.PI * 1.25 + ((st.setpoint - PLATE_MIN) / (PLATE_MAX - PLATE_MIN)) * Math.PI * 1.5;
  c.strokeStyle = '#3a424c';
  c.lineWidth = Math.max(1.5, 0.12 * k);
  c.beginPath();
  c.moveTo(kx + Math.cos(a) * 0.3 * k, ky + Math.sin(a) * 0.3 * k);
  c.lineTo(kx + Math.cos(a) * 0.8 * k, ky + Math.sin(a) * 0.8 * k);
  c.stroke();

  // contents
  const T = tempOf(s.h);
  const ct = contents(s);
  const boil = boilStrength(s);
  const levelY = floor - ct.level * k;
  if (ct.side > 0) drawIce(c, L, ct, s, time);
  if (ct.level > 0.02) {
    const warm = clamp(T / 100, 0, 1);
    const g = c.createLinearGradient(0, levelY, 0, floor + ry);
    g.addColorStop(0, `rgba(${Math.round(172 + 18 * warm)},${Math.round(214 + 8 * warm)},236,.42)`);
    g.addColorStop(1, `rgba(${Math.round(112 + 20 * warm)},${Math.round(172 + 12 * warm)},212,.55)`);
    c.fillStyle = g;
    c.beginPath();
    const wav = reduced ? 0 : boil * 0.18 * k;
    c.moveTo(il, levelY);
    if (wav > 0.3) {
      for (let i = 1; i <= 12; i++) {
        const x = il + ((ir - il) * i) / 12;
        c.lineTo(x, levelY + Math.sin(time * 11 + i * 1.9) * wav * Math.sin((i / 12) * Math.PI));
      }
    } else c.lineTo(ir, levelY);
    c.lineTo(ir, floor);
    c.ellipse(cx, floor, rx, ry, 0, 0, Math.PI);
    c.closePath();
    c.fill();
    // surface: the far half of the meniscus ellipse
    c.fillStyle = 'rgba(225,240,250,.35)';
    c.beginPath();
    c.ellipse(cx, levelY, rx, Math.min(ry, ct.level * k * 0.5 + 1), 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,.75)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.ellipse(cx, levelY, rx, Math.min(ry, ct.level * k * 0.5 + 1), 0, 0, Math.PI);
    c.stroke();

    // convection shimmer: warm water rising off the floor bends the light
    const flux = Math.abs(s.flow);
    if (!reduced && flux > 30 && ct.level > 1 && boil < 0.6) {
      const a2 = clamp((flux - 30) / 600, 0, 1) * 0.22;
      c.strokeStyle = `rgba(255,255,255,${a2.toFixed(3)})`;
      c.lineWidth = Math.max(1, 0.08 * k);
      const up = s.flow > 0 ? -1 : 1;
      for (let i = 0; i < 5; i++) {
        const x0 = il + (ir - il) * (0.18 + i * 0.16);
        c.beginPath();
        for (let j = 0; j <= 8; j++) {
          const yy = floor - (ct.level * k * j) / 8;
          const xx = x0 + Math.sin(j * 0.9 + time * 4 * -up + i * 2.1) * 0.35 * k;
          if (j === 0) c.moveTo(xx, yy);
          else c.lineTo(xx, yy);
        }
        c.stroke();
      }
    }
  }
  // bubbles
  c.lineWidth = Math.max(1, 0.05 * k);
  for (const b of fx.bubbles) {
    if (!b.on) continue;
    const x = cx + b.x * k;
    const y = floor - b.y * k;
    const r = Math.max(1, b.r * k);
    c.fillStyle = 'rgba(255,255,255,.18)';
    c.strokeStyle = 'rgba(255,255,255,.85)';
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }
  // thermometer column, a red spirit thermometer standing in the water
  c.drawImage(layers.front, 0, 0, L.w, L.h);
  const tw = 0.18 * k;
  const yT = thermoY(L, clamp(T, T_LO, T_HI));
  c.fillStyle = '#d6332a';
  c.fillRect(L.thermoX - tw / 2, yT, tw, L.thermoBot - 0.5 * k - yT);
  c.beginPath();
  c.arc(L.thermoX, L.thermoBot - 0.4 * k, 0.32 * k, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,.5)';
  c.beginPath();
  c.arc(L.thermoX - 0.1 * k, L.thermoBot - 0.5 * k, 0.1 * k, 0, Math.PI * 2);
  c.fill();

  // steam
  const sp = sprite();
  for (const p of fx.puffs) {
    if (!p.on) continue;
    const u = p.age / p.life;
    const alpha = Math.sin(Math.PI * Math.min(1, u * 1.2)) * (0.42 + 0.5 * boil) * (1 - u);
    if (alpha < 0.01) continue;
    const sz = p.size * (1 + u * 2.2) * k;
    c.globalAlpha = alpha;
    c.drawImage(sp, cx + p.x * k - sz / 2, floor - p.y * k - sz / 2, sz, sz);
  }
  c.globalAlpha = 1;

  if (st.trace && L.chart) drawTrace(c, L.chart, st.trace, s.clock);
}

function drawIce(c: CanvasRenderingContext2D, L: Layout, ct: ReturnType<typeof contents>, s: Sample, time: number) {
  const { k, cx, floor } = L;
  const side = ct.side * k;
  const melt = 1 - ct.side / 5.97;
  const x = cx - side / 2 - 0.25 * k;
  const yb = floor - ct.iceBottom * k + (ct.floating ? Math.sin(time * 0.8) * 0.04 * k : 0);
  const y = yb - side * 0.9;
  const depth = side * 0.32;
  const rad = Math.min(side * 0.45, side * (0.08 + 0.35 * melt));
  // top face
  c.fillStyle = 'rgba(244,251,255,.78)';
  c.beginPath();
  c.moveTo(x + rad * 0.5, y);
  c.lineTo(x + side * 0.22 + rad * 0.3, y - depth * 0.5);
  c.lineTo(x + side * 1.12 - rad * 0.3, y - depth * 0.5);
  c.lineTo(x + side - rad * 0.5, y);
  c.closePath();
  c.fill();
  // side face
  c.fillStyle = 'rgba(175,212,234,.55)';
  c.beginPath();
  c.moveTo(x + side - rad * 0.3, y);
  c.lineTo(x + side * 1.12, y - depth * 0.5 + rad * 0.3);
  c.lineTo(x + side * 1.12, yb - depth * 0.5 - rad * 0.3);
  c.lineTo(x + side, yb - rad * 0.3);
  c.closePath();
  c.fill();
  // front face: translucent with a cloudy core where air was trapped as it froze
  const g = c.createLinearGradient(x, y, x + side, yb);
  g.addColorStop(0, 'rgba(236,247,255,.82)');
  g.addColorStop(0.55, 'rgba(200,228,245,.62)');
  g.addColorStop(1, 'rgba(176,214,238,.7)');
  c.fillStyle = g;
  c.beginPath();
  c.roundRect(x, y, side, side * 0.9, rad);
  c.fill();
  const core = c.createRadialGradient(x + side * 0.5, y + side * 0.45, 0, x + side * 0.5, y + side * 0.45, side * 0.42);
  core.addColorStop(0, 'rgba(255,255,255,.55)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = core;
  c.fillRect(x, y, side, side * 0.9);
  c.strokeStyle = 'rgba(255,255,255,.9)';
  c.lineWidth = Math.max(1, 0.05 * k);
  c.stroke();
  // fine fracture lines
  c.strokeStyle = 'rgba(255,255,255,.55)';
  c.beginPath();
  c.moveTo(x + side * 0.2, y + side * 0.15);
  c.lineTo(x + side * 0.42, y + side * 0.38);
  c.lineTo(x + side * 0.36, y + side * 0.6);
  c.moveTo(x + side * 0.7, y + side * 0.5);
  c.lineTo(x + side * 0.82, y + side * 0.72);
  c.stroke();
  // melt water running down the faces
  if (stateOf(s) === 'melting') {
    c.fillStyle = 'rgba(150,200,235,.75)';
    for (let i = 0; i < 3; i++) {
      const u = (time * 0.45 + i * 0.33) % 1;
      c.beginPath();
      c.ellipse(x + side * (0.2 + 0.3 * i), y + side * 0.9 * u, 0.07 * k, 0.12 * k, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
}

function drawTrace(c: CanvasRenderingContext2D, ch: NonNullable<Layout['chart']>, tr: Trace, now: number) {
  const r = chartInner(ch);
  if (tr.n < 2) return;
  const t0 = now - TRACE_SPAN;
  c.save();
  c.beginPath();
  c.rect(r.x, r.y - 4, r.w, r.h + 8);
  c.clip();
  c.strokeStyle = '#d6332a';
  c.lineWidth = 2;
  c.lineJoin = 'round';
  c.beginPath();
  let started = false;
  for (let i = 0; i < tr.n; i++) {
    const [t, v] = tr.at(i);
    if (t < t0 - 5) continue;
    const x = r.x + ((t - t0) / TRACE_SPAN) * r.w;
    const y = chartY(r, clamp(v, T_LO, T_HI));
    if (!started) {
      c.moveTo(x, y);
      started = true;
    } else c.lineTo(x, y);
  }
  c.stroke();
  const [, last] = tr.at(tr.n - 1);
  c.fillStyle = '#d6332a';
  c.beginPath();
  c.arc(r.x + r.w, chartY(r, clamp(last, T_LO, T_HI)), 3.5, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
