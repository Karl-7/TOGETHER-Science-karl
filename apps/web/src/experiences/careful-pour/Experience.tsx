import { useCallback, useEffect, useRef, useState } from 'react';
import { useProp } from '../../props';
import { useCanvas2D, usePointerDrag } from '../../sims/kit';
import type { ExperienceProps } from '../registry';
import { BUDGET, GENTLE, LIQUIDS, cellColor, createState, grade, liquidAt, step, type PourState } from './model';
import {
  drawBackdrop,
  drawFoam,
  drawGlass,
  drawJug,
  drawLiquid,
  drawShadow,
  drawStream,
  kickWaves,
  landingX,
  lighten,
  makeGeo,
  makeWaves,
  rgb,
  stepWaves,
  surfaceY,
  type Geo,
  type Waves,
} from './scene';
import './careful-pour.css';

type Kind = 'drop' | 'foam' | 'puff' | 'spark';
interface Part {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  c: readonly number[];
  kind: Kind;
  age: number;
  life: number;
}
interface World {
  s: PourState;
  waves: Waves;
  parts: Part[];
  angle: number;
  refill: number;
  puddleW: number;
  puddleX: number;
  puddleC: [number, number, number];
  boomT: number;
  shine: number;
  fired: boolean;
  acc: number;
  seed: number;
}

const newWorld = (): World => ({
  s: createState(),
  waves: makeWaves(),
  parts: [],
  angle: 0,
  refill: 1,
  puddleW: 0,
  puddleX: 0,
  puddleC: [236, 150, 18],
  boomT: -1,
  shine: -1,
  fired: false,
  acc: 0,
  seed: 1,
});

type Hint = 'start' | 'keep' | 'gentle' | 'slower' | 'fast' | 'over' | 'perfect' | 'murky' | 'boom';
const HINTS: Record<Hint, { text: string; tone: 'info' | 'good' | 'warn' | 'bad' }> = {
  start: { text: 'Tip the jug to pour', tone: 'info' },
  keep: { text: 'Keep tipping gently', tone: 'info' },
  gentle: { text: 'Lovely and slow', tone: 'good' },
  slower: { text: 'A bit slower', tone: 'warn' },
  fast: { text: 'Too fast!', tone: 'bad' },
  over: { text: 'It is overflowing!', tone: 'bad' },
  perfect: { text: 'A perfect rainbow!', tone: 'good' },
  murky: { text: 'Murky. Pour slower.', tone: 'warn' },
  boom: { text: 'Try slower', tone: 'bad' },
};

interface Ui {
  hint: Hint;
  stage: number;
  started: boolean;
  ended: boolean;
}

export default function Experience({ running, onGoal }: ExperienceProps) {
  const prop = useProp('pourRate');
  const propRef = useRef(prop);
  propRef.current = prop;
  const goalRef = useRef(onGoal);
  goalRef.current = onGoal;
  const world = useRef<World>(newWorld());
  const geoRef = useRef<Geo | null>(null);
  const [ui, setUi] = useState<Ui>({ hint: 'start', stage: 0, started: false, ended: false });
  const uiRef = useRef(ui);
  const drag = useRef({ on: false, y0: 0, base: 0 });

  const { ref, invalidate } = useCanvas2D(
    (f) => {
      const { ctx, width: w, height: h, dt, time } = f;
      let g = geoRef.current;
      if (!g || g.w !== w || g.h !== h) g = geoRef.current = makeGeo(w, h);
      const W = world.current;
      const s = W.s;
      const rate = Math.max(0, Math.min(1, propRef.current.read().normalized));
      const live = running && dt > 0;
      let flow = 0;
      let turb = 0;

      if (live) {
        const info = step(s, rate, dt);
        flow = info.flow;
        turb = info.turbulence;
        simulate(W, g, info, dt, rate, f.reduced);
        if (!W.fired && grade(s) === 'perfect') {
          W.fired = true;
          W.shine = 0;
          for (let i = 0; i < 26; i++) spawnSpark(W, g);
          goalRef.current?.();
        }
      }
      const ended = s.phase === 'done' || s.phase === 'boom';
      stepWaves(W.waves, dt, 1);
      W.refill = Math.min(1, W.refill + dt * 2.2);
      const tilt = s.phase === 'boom' || s.phase === 'done' ? 0 : rate;
      W.angle += (tilt * 1.4 - W.angle) * (1 - Math.exp(-dt * 14));
      if (W.shine >= 0) W.shine += dt;
      if (W.boomT >= 0) W.boomT += dt;
      updateParts(W, g, dt);

      // ----- paint -----
      const shake = W.boomT >= 0 && !f.reduced ? Math.exp(-W.boomT * 4.5) : 0;
      ctx.save();
      if (shake > 0.01) ctx.translate(Math.sin(time * 71) * 8 * shake * g.u, Math.cos(time * 83) * 6 * shake * g.u);
      drawBackdrop(ctx, g, time);
      drawPuddle(ctx, g, W);
      drawShadow(ctx, g);
      drawLiquid(ctx, g, s, W.waves, W.shine >= 0 && W.shine < 1.6 ? W.shine / 1.6 : -1);

      const stage = Math.min(s.stage, LIQUIDS.length - 1);
      const liq = liquidAt(stage).color;
      if (flow > 0) {
        const thick = Math.max(2.5, g.bw * 0.012 + (flow / 0.27) * g.bw * 0.09);
        const ex = landingX(g, rate);
        const sy = surfaceY(g, s);
        drawStream(ctx, g, liq, thick, sy, ex, time, turb);
        // impact crown
        ctx.fillStyle = rgb(lighten(liq, 0.5), 0.8);
        const cr = thick * (0.8 + turb * 1.2);
        ctx.beginPath();
        ctx.ellipse(ex, sy, cr, cr * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      drawGlass(ctx, g);
      const topIdx = Math.max(0, Math.min(59, Math.ceil(s.volume * 60) - 1));
      drawFoam(ctx, g, s, cellColor(s, topIdx), time);

      const done = s.stage >= LIQUIDS.length;
      drawJug(ctx, g, {
        angle: W.angle,
        color: liq,
        fill: done ? 0 : (1 - s.poured / BUDGET) * W.refill,
        tip: Math.min(1, W.angle / 1.1),
        handle: ended ? undefined : time,
      });
      if (!ended && s.volume === 0 && running) drawTipHint(ctx, g, time);
      drawParts(ctx, g, W);
      ctx.restore();

      // ----- ui sync -----
      let hint: Hint = 'start';
      if (s.phase === 'boom') hint = 'boom';
      else if (s.phase === 'done') hint = grade(s) === 'perfect' ? 'perfect' : 'murky';
      else if (s.phase === 'pouring') {
        if (s.spilled > 0.03) hint = 'over';
        else if (rate > 0.62) hint = 'fast';
        else if (rate > GENTLE) hint = 'slower';
        else if (flow > 0) hint = 'gentle';
        else hint = 'keep';
      }
      const cur = uiRef.current;
      if (cur.hint !== hint || cur.stage !== s.stage || cur.ended !== ended || cur.started !== s.volume > 0) {
        const next = { hint, stage: s.stage, ended, started: s.volume > 0 || s.phase !== 'ready' };
        uiRef.current = next;
        setUi(next);
      }
    },
    { running },
  );

  const restart = useCallback(() => {
    world.current = newWorld();
    uiRef.current = { hint: 'start', stage: 0, started: false, ended: false };
    setUi(uiRef.current);
    propRef.current.setTouch(0);
    invalidate();
  }, [invalidate]);

  useEffect(() => {
    if (!running) propRef.current.setTouch(0);
  }, [running]);

  usePointerDrag(ref, {
    onDown() {
      if (!running || world.current.s.phase === 'boom' || world.current.s.phase === 'done') return false;
      drag.current = { on: true, y0: -1, base: propRef.current.read().normalized };
      return true;
    },
    onMove(_x, y) {
      const d = drag.current;
      if (!d.on) return;
      if (d.y0 < 0) d.y0 = y;
      const h = geoRef.current?.h ?? 600;
      propRef.current.setTouch(Math.max(0, Math.min(1, d.base + (y - d.y0) / (h * 0.3))));
    },
    onUp() {
      drag.current.on = false;
      propRef.current.setTouch(0);
    },
  });

  const liquid = liquidAt(ui.stage);
  const hint = HINTS[ui.hint];
  return (
    <div className="cp-root">
      <canvas ref={ref} className="cp-canvas" aria-label="Beaker and jug" role="img" />
      {ui.stage < LIQUIDS.length && ui.hint !== 'boom' && (
        <div className="cp-liquid" aria-live="polite">
          <span className="cp-swatch" style={{ background: rgb(liquid.color) }} />
          <span className="cp-liquid-name">{liquid.name}</span>
        </div>
      )}
      <div className="cp-msg" role="status">
        <span className={`cp-hint cp-${hint.tone}`} key={ui.hint}>
          {hint.text}
        </span>
        {ui.ended && (
          <button type="button" className="cp-restart" onClick={restart}>
            Restart
          </button>
        )}
      </div>
      <input
        className="sr-only"
        type="range"
        min={0}
        max={100}
        defaultValue={0}
        aria-label="Pour rate"
        onChange={(e) => prop.setTouch(Number(e.target.value) / 100)}
      />
    </div>
  );
}

/* ---------------- simulation helpers (visual side) ---------------- */

const rand = (W: World) => {
  W.seed = (W.seed * 16807) % 2147483647;
  return (W.seed - 1) / 2147483646;
};

function simulate(
  W: World,
  g: Geo,
  info: { flow: number; turbulence: number; spilled: number; boomed: boolean },
  dt: number,
  rate: number,
  reduced: boolean,
) {
  const s = W.s;
  const iw = g.innerR - g.innerL;
  const liq = liquidAt(Math.min(s.stage === 0 && s.poured === 0 ? 0 : s.stage, LIQUIDS.length - 1)).color;
  if (info.flow > 0) {
    const ex = landingX(g, rate);
    const sy = surfaceY(g, s);
    const imp = -info.flow * 1500 * g.u * (0.25 + info.turbulence * 1.6) * Math.sign(Math.sin(s.time * 31) || 1);
    kickWaves(W.waves, (ex - g.innerL) / iw, imp);
    W.puddleX = W.puddleX || g.bx;
    // splash droplets
    W.acc += dt * Math.pow(info.turbulence, 1.2) * 190 * (info.flow / 0.27 + 0.25);
    while (W.acc >= 1 && W.parts.length < 420) {
      W.acc -= 1;
      const a = -Math.PI / 2 + (rand(W) - 0.5) * 2.3;
      const sp = (160 + rand(W) * 380) * g.u * (0.5 + info.turbulence * 0.8);
      W.parts.push({
        x: ex + (rand(W) - 0.5) * 8 * g.u,
        y: sy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: (1.6 + rand(W) * 3.6) * Math.max(0.8, g.u),
        c: liq,
        kind: 'drop',
        age: 0,
        life: 4,
      });
    }
    W.acc = Math.min(W.acc, 3);
  }
  // foam spilling over the rim
  if (info.spilled > 0) {
    const n = Math.min(10, 1 + Math.round(info.spilled * 600));
    for (let i = 0; i < n && W.parts.length < 420; i++) {
      const side = rand(W) < 0.5 ? -1 : 1;
      W.parts.push({
        x: side < 0 ? g.innerL : g.innerR,
        y: g.top - g.bw * 0.02,
        vx: side * (40 + rand(W) * 110) * g.u,
        vy: -(30 + rand(W) * 140) * g.u,
        r: g.bw * (0.026 + rand(W) * 0.034),
        c: lighten(liq, 0.7),
        kind: 'foam',
        age: 0,
        life: 4,
      });
    }
  }
  if (info.boomed) {
    W.boomT = 0;
    const cx = g.bx;
    const cy = g.top - g.bw * 0.1;
    const tints: [number, number, number][] = [
      [255, 255, 255],
      [255, 200, 224],
      [200, 222, 255],
      [255, 232, 170],
    ];
    for (let i = 0; i < 20; i++) {
      const a = rand(W) * Math.PI * 2;
      const sp = (60 + rand(W) * 220) * g.u;
      W.parts.push({
        x: cx + Math.cos(a) * g.bw * 0.2,
        y: cy + Math.sin(a) * g.bw * 0.12,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.8 - 80 * g.u,
        r: g.bw * (0.18 + rand(W) * 0.2),
        c: tints[i % tints.length] as [number, number, number],
        kind: 'puff',
        age: 0,
        life: 1.6 + rand(W) * 0.9,
      });
    }
    for (let i = 0; i < 70; i++) {
      const a = -Math.PI / 2 + (rand(W) - 0.5) * 2.6;
      const sp = (200 + rand(W) * 560) * g.u;
      W.parts.push({
        x: cx + (rand(W) - 0.5) * g.bw * 0.6,
        y: g.top,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: (2 + rand(W) * 5) * Math.max(0.8, g.u),
        c: liquidAt(i % 3).color,
        kind: i % 4 === 0 ? 'foam' : 'drop',
        age: 0,
        life: 4,
      });
    }
    kickWaves(W.waves, 0.5, -900 * g.u);
    if (reduced) W.boomT = 0.6;
  }
}

function spawnSpark(W: World, g: Geo) {
  const cols = [
    [255, 214, 90],
    [255, 255, 255],
    [255, 160, 190],
    [150, 220, 255],
  ];
  W.parts.push({
    x: g.innerL + rand(W) * (g.innerR - g.innerL),
    y: g.innerBottom - rand(W) * g.innerH * 0.9,
    vx: (rand(W) - 0.5) * 60 * g.u,
    vy: -(60 + rand(W) * 140) * g.u,
    r: (4 + rand(W) * 7) * Math.max(0.8, g.u),
    c: cols[Math.floor(rand(W) * cols.length)] as number[],
    kind: 'spark',
    age: -rand(W) * 0.5,
    life: 1.4 + rand(W) * 0.8,
  });
}

function updateParts(W: World, g: Geo, dt: number) {
  if (dt <= 0) return;
  const sy = surfaceY(g, W.s);
  const l = g.bx - g.bw / 2;
  const r = g.bx + g.bw / 2;
  const benchLand = g.benchY + (g.h - g.benchY) * 0.12;
  const out: Part[] = [];
  for (const p of W.parts) {
    p.age += dt;
    if (p.age < 0) {
      out.push(p);
      continue;
    }
    if (p.age > p.life) continue;
    const px = p.x;
    if (p.kind === 'drop' || p.kind === 'foam') {
      p.vy += (p.kind === 'foam' ? 900 : 1500) * g.u * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const wasIn = px > g.innerL && px < g.innerR;
      const isIn = p.x > g.innerL && p.x < g.innerR;
      if (p.y > g.top && p.y < g.bottom) {
        if (wasIn && !isIn) {
          p.x = px;
          p.vx *= -0.3;
        } else if (!wasIn && p.x > l && p.x < r && !isIn) {
          p.x = px;
          p.vx *= -0.3;
        }
      }
      if (isIn && p.y > sy && p.y < g.innerBottom && p.kind === 'drop') {
        kickWaves(W.waves, (p.x - g.innerL) / (g.innerR - g.innerL), -p.r * 18);
        continue;
      }
      if (p.y >= benchLand) {
        const add = p.r * (p.kind === 'foam' ? 1.5 : 1.1);
        W.puddleW = Math.min(g.bw * 0.95, W.puddleW + add);
        W.puddleX += (p.x - W.puddleX) * 0.05;
        const t = Math.min(0.5, add / 18);
        for (let k = 0; k < 3; k++) W.puddleC[k] = Math.round(W.puddleC[k]! + ((p.c[k] as number) - W.puddleC[k]!) * t);
        continue;
      }
    } else if (p.kind === 'puff') {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-dt * 1.6);
      p.vy *= Math.exp(-dt * 1.6);
      p.r += dt * g.bw * 0.22;
    } else {
      p.x += p.vx * dt + Math.sin(p.age * 5 + p.r) * 0.4;
      p.y += p.vy * dt;
    }
    out.push(p);
  }
  W.parts = out;
}

function drawPuddle(ctx: CanvasRenderingContext2D, g: Geo, W: World) {
  if (W.puddleW < 2) return;
  const y = g.benchY + (g.h - g.benchY) * 0.2;
  const x = W.puddleX || g.bx;
  ctx.fillStyle = rgb(W.puddleC, 0.85);
  ctx.beginPath();
  ctx.ellipse(x, y, W.puddleW * 0.7, W.puddleW * 0.075 + 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath();
  ctx.ellipse(x - W.puddleW * 0.15, y - 1, W.puddleW * 0.3, W.puddleW * 0.022 + 1, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawParts(ctx: CanvasRenderingContext2D, g: Geo, W: World) {
  // starburst for the boom
  if (W.boomT >= 0 && W.boomT < 0.8) {
    const t = W.boomT / 0.8;
    const R = g.bw * (0.25 + t * 0.85);
    const cx = g.bx;
    const cy = g.top - g.bw * 0.12;
    ctx.save();
    ctx.globalAlpha = 1 - t;
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.4);
    ctx.fillStyle = '#ffe36e';
    ctx.beginPath();
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const rr = i % 2 ? R * 0.58 : R;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(-t * 0.4);
    ctx.fillStyle = '#e8590c';
    ctx.font = `900 ${Math.round(R * 0.36)}px var(--font-display, system-ui, sans-serif)`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Boom!', 0, 0);
    ctx.restore();
  }
  for (const p of W.parts) {
    if (p.age < 0) continue;
    if (p.kind === 'puff') {
      const k = 1 - p.age / p.life;
      const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      grad.addColorStop(0, rgb(p.c, 0.95 * k));
      grad.addColorStop(0.7, rgb(p.c, 0.7 * k));
      grad.addColorStop(1, rgb(p.c, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'spark') {
      const k = Math.sin((p.age / p.life) * Math.PI);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.age * 2);
      ctx.fillStyle = rgb(p.c, k);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rr = i % 2 ? p.r * 0.28 : p.r;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = rgb(p.c, p.kind === 'foam' ? 0.95 : 0.92);
      ctx.fill();
      if (p.kind === 'foam') {
        ctx.strokeStyle = 'rgba(255,255,255,.9)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,.7)';
      ctx.beginPath();
      ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawTipHint(ctx: CanvasRenderingContext2D, g: Geo, time: number) {
  const pulse = 0.55 + 0.45 * Math.sin(time * 3.2);
  const cx = g.lipX - g.jw * 0.55;
  const cy = g.lipY - g.jh * 0.18;
  const R = g.jw * 0.42;
  const a0 = -Math.PI * 0.82;
  const a1 = -Math.PI * 0.25 + Math.sin(time * 3.2) * 0.08;
  ctx.save();
  ctx.globalAlpha = 0.5 + 0.5 * pulse;
  ctx.strokeStyle = '#e8590c';
  ctx.fillStyle = '#e8590c';
  ctx.lineWidth = Math.max(4, g.bw * 0.022);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, R, a0, a1);
  ctx.stroke();
  const ex = cx + Math.cos(a1) * R;
  const ey = cy + Math.sin(a1) * R;
  const tx = -Math.sin(a1);
  const ty = Math.cos(a1);
  const hs = g.bw * 0.07;
  ctx.beginPath();
  ctx.moveTo(ex + tx * hs * 1.3, ey + ty * hs * 1.3);
  ctx.lineTo(ex - tx * hs * 0.2 + ty * hs, ey - ty * hs * 0.2 - tx * hs);
  ctx.lineTo(ex - tx * hs * 0.2 - ty * hs, ey - ty * hs * 0.2 + tx * hs);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
