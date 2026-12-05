import { useRef } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useProp } from '../_forces/input';
import '../_forces/forces.css';
import { drawDragCue } from '../_forces/cue';
import {
  DIST_MAX,
  DIST_MIN,
  HOLD_SECONDS,
  PING_EVERY,
  axisPosition,
  clamp,
  frontRadius,
  mmFromAxis,
  nearness,
  pickMoth,
  stepDwell,
  type Dwell,
} from './model';
import {
  at,
  drawBat,
  drawDust,
  drawMoth,
  drawRock,
  drawWave,
  makeDust,
  makeGeo,
  paintCave,
  type Dust,
  type Geo,
} from './scene';

interface Echo {
  born: number | null;
  done: boolean;
}
interface Ping {
  age: number;
  rock: Echo;
  moth: Echo;
}

interface Sim {
  pings: Ping[];
  untilPing: number;
  rockPos: number;
  rockLit: number;
  mothLit: number;
  ear: number;
  mouth: number;
  mothMm: number;
  dwell: Dwell;
  goal: boolean;
  foundAge: number;
  cave: HTMLCanvasElement | null;
  caveKey: string;
  dust: Dust[];
  dragN: number | null;
  dragUntil: number;
  seeded: boolean;
  touched: boolean;
  motes: { x: number; y: number; vx: number; vy: number; life: number }[];
}

const makeSim = (): Sim => ({
  pings: [],
  untilPing: 0.2,
  rockPos: 0.5,
  rockLit: 0,
  mothLit: 0,
  ear: 0,
  mouth: 0,
  mothMm: pickMoth(),
  dwell: { held: 0, found: false },
  goal: false,
  foundAge: 0,
  cave: null,
  caveKey: '',
  dust: [],
  dragN: null,
  dragUntil: 0,
  seeded: false,
  touched: false,
  motes: [],
});

const CYAN = '140,225,255';
const AMBER = '255,205,120';

export default function Experience({ running, onGoal }: ExperienceProps) {
  const dist = useProp('distance', { min: DIST_MIN, max: DIST_MAX, initial: 0.5 });
  const distRef = useRef(dist);
  distRef.current = dist;
  const onGoalRef = useRef(onGoal);
  onGoalRef.current = onGoal;
  const sim = useRef<Sim>(makeSim()).current;
  const geoRef = useRef<Geo | null>(null);

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, dt, time, dpr, reduced } = f;
      const g = makeGeo(w, h);
      geoRef.current = g;
      const key = `${w}x${h}@${dpr}`;
      if (sim.caveKey !== key || !sim.cave) {
        sim.cave = paintCave(w, h, g, dpr);
        sim.caveKey = key;
        sim.dust = makeDust(w < 520 ? 26 : 46, w, h);
      }

      // ---- input ----------------------------------------------------------------------------------------
      const now = performance.now();
      const n = sim.dragN !== null && now < sim.dragUntil ? sim.dragN : distRef.current.read().normalized;
      const mm = DIST_MIN + n * (DIST_MAX - DIST_MIN);
      const target = axisPosition(mm);
      if (!sim.seeded) {
        sim.seeded = true;
        sim.rockPos = target;
      }

      // ---- simulation -----------------------------------------------------------------------------------
      const d = Math.min(dt, 0.033);
      sim.rockPos += (target - sim.rockPos) * Math.min(1, d * 14);
      const mothPos = axisPosition(sim.mothMm);
      if (d > 0) {
        sim.untilPing -= d;
        if (sim.untilPing <= 0) {
          sim.untilPing = PING_EVERY;
          sim.pings.push({ age: 0, rock: { born: null, done: false }, moth: { born: null, done: false } });
          sim.mouth = 1;
        }
        sim.mouth = Math.max(0, sim.mouth - d * 3.2);
        sim.ear = Math.max(0, sim.ear - d * 2.4);
        sim.rockLit = Math.max(0, sim.rockLit - d * 1.1);
        sim.mothLit = Math.max(0, sim.mothLit - d * 0.7);
        for (const p of sim.pings) {
          p.age += d;
          const r = frontRadius(p.age);
          if (p.rock.born === null && r >= sim.rockPos) {
            p.rock.born = p.age;
            sim.rockLit = 1;
          }
          if (p.moth.born === null && r >= mothPos) {
            p.moth.born = p.age;
            sim.mothLit = 1;
          }
          if (p.rock.born !== null && !p.rock.done && frontRadius(p.age - p.rock.born) >= sim.rockPos) {
            p.rock.done = true;
            sim.ear = Math.max(sim.ear, 1);
          }
          if (p.moth.born !== null && !p.moth.done && frontRadius(p.age - p.moth.born) >= mothPos) {
            p.moth.done = true;
            sim.ear = Math.max(sim.ear, 0.55);
          }
        }
        sim.pings = sim.pings.filter((p) => p.age < 4.4);
        if (running) {
          sim.dwell = stepDwell(sim.dwell, d, mmFromAxis(sim.rockPos), sim.mothMm);
          if (sim.dwell.found) {
            sim.foundAge += d;
            if (!sim.goal) {
              sim.goal = true;
              onGoalRef.current?.();
              try {
                navigator.vibrate?.([30, 40, 30]);
              } catch {
                /* not available */
              }
              if (!reduced) {
                for (let i = 0; i < 34; i++) {
                  const a = Math.random() * Math.PI * 2;
                  const sp = 30 + Math.random() * 110;
                  sim.motes.push({ x: 0, y: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1 });
                }
              }
            }
          }
        }
        for (const m of sim.motes) {
          m.x += m.vx * d;
          m.y += m.vy * d;
          m.vx *= 0.96;
          m.vy = m.vy * 0.96 - 8 * d;
          m.life -= d * 0.7;
        }
        sim.motes = sim.motes.filter((m) => m.life > 0);
      }

      // ---- draw -----------------------------------------------------------------------------------------
      ctx.drawImage(sim.cave, 0, 0, w, h);
      drawDust(ctx, sim.dust, reduced ? 0 : d, time, w, h);

      const facing = Math.atan2(g.dy, g.dx);
      const [mx, my] = at(g, 0, 0);
      const mouthX = mx + g.dx * g.u * 1.1;
      const mouthY = my + g.dy * g.u * 0.5 + (g.portrait ? g.u * 0.9 : 0);
      const ringOx = g.portrait ? mx : mouthX;
      const ringOy = g.portrait ? my + g.u * 1.0 : my;
      const L = g.len;
      const rockR = g.u * 0.95;

      // Outgoing sound and returning echoes.
      for (const p of sim.pings) {
        const R = frontRadius(p.age) * L;
        const fade = clamp(1 - frontRadius(p.age) / 1.5, 0, 1);
        drawWave(ctx, ringOx, ringOy, R, facing, 0.95, CYAN, 0.9 * fade, 4);
        if (p.rock.born !== null && !p.rock.done) {
          const re = frontRadius(p.age - p.rock.born) * L;
          const [rx, ry] = at(g, sim.rockPos);
          drawWave(ctx, rx, ry, re, facing + Math.PI, 1.0, CYAN, 0.9, 3.4);
        }
        if (p.moth.born !== null && !p.moth.done) {
          const re = frontRadius(p.age - p.moth.born) * L;
          const [rx, ry] = at(g, mothPos, rockR * 1.25 + g.u * 0.5);
          drawWave(ctx, rx, ry, re, facing + Math.PI, 1.0, AMBER, 0.85, 3);
        }
      }

      // Rock (your hand).
      const [rkx, rky] = at(g, sim.rockPos);
      drawRock(ctx, rkx, rky, rockR, sim.rockLit);

      // The moth: only glimpsed when sound touches it, shimmering warmer as the hand nears.
      const hand = mmFromAxis(sim.rockPos);
      const warm = nearness(hand, sim.mothMm);
      const prog = sim.dwell.held / HOLD_SECONDS;
      const foundGlow = sim.dwell.found ? Math.min(1, sim.foundAge * 1.6) : 0;
      const mothAlpha = Math.max(sim.mothLit * 0.95, 0.2 + warm * 0.3, prog * 0.95, foundGlow);
      const mothSize = g.u * 0.46;
      const [mtx, mty] = at(g, mothPos, rockR * 1.25 + g.u * 0.5);
      const bob = reduced ? 0 : Math.sin(time * 2.6) * 3 * (0.4 + foundGlow);
      const mothY = mty + (g.portrait ? 0 : bob);
      const mothX = mtx + (g.portrait ? bob : 0);
      drawMoth(ctx, mothX, mothY, mothSize, {
        time,
        alpha: mothAlpha,
        glow: Math.max(0.22 + sim.mothLit * 0.4, prog * 0.7, foundGlow * (1 + 0.12 * Math.sin(time * 3))),
      });
      if (prog > 0.02 && !sim.dwell.found) {
        ctx.lineCap = 'round';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(255,214,110,0.9)';
        ctx.beginPath();
        ctx.arc(mothX, mothY, mothSize * 3.2, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
        ctx.stroke();
      }
      if (foundGlow > 0) {
        // Warm light floods the cave and a ring of light spreads from the moth.
        const warmth = ctx.createRadialGradient(mothX, mothY, 0, mothX, mothY, Math.max(w, h) * 0.7);
        warmth.addColorStop(0, `rgba(255,200,110,${(0.2 * foundGlow).toFixed(3)})`);
        warmth.addColorStop(1, 'rgba(255,200,110,0)');
        ctx.fillStyle = warmth;
        ctx.fillRect(0, 0, w, h);
        const t = Math.min(1, sim.foundAge / 1.4);
        if (t < 1) {
          ctx.strokeStyle = `rgba(255,224,150,${(0.9 * (1 - t) * (1 - t)).toFixed(3)})`;
          ctx.lineWidth = 6 * (1 - t) + 1;
          ctx.beginPath();
          ctx.arc(mothX, mothY, 20 + t * Math.max(w, h) * 0.45, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      for (const m of sim.motes) {
        ctx.fillStyle = `rgba(255,222,140,${Math.max(0, m.life).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(mothX + m.x, mothY + m.y, 1.5 + m.life * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!sim.touched && distRef.current.read().source !== 'kit') {
        const [cx, cy] = at(g, sim.rockPos, -rockR * 1.9);
        drawDragCue(ctx, cx, cy, g.dx, g.dy, time, 1, false);
      }

      // The bat.
      drawBat(ctx, mx, my, g.u, {
        time,
        mouth: sim.mouth,
        ear: sim.ear,
        lookX: g.dx,
        lookY: g.dy,
      });
    },
    { running },
  );

  usePointerDrag(ref, {
    onDown() {
      return true;
    },
    onMove(x, y) {
      const g = geoRef.current;
      if (!g) return;
      const u = g.portrait ? y - g.oy : x - g.ox;
      const mm = mmFromAxis(u / g.len);
      const n = clamp((mm - DIST_MIN) / (DIST_MAX - DIST_MIN), 0, 1);
      sim.touched = true;
      sim.dragN = n;
      sim.dragUntil = performance.now() + 2500;
      distRef.current.setTouch(n);
      invalidate();
    },
    onUp() {
      sim.dragUntil = performance.now() + 1200;
    },
  });

  return (
    <div className="fx-stage" style={{ background: '#171034' }}>
      <canvas ref={ref} role="img" aria-label="A bat sends sound rings and listens for echoes in a dark cave" />
    </div>
  );
}
