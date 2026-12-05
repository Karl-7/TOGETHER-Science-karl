import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useProp } from '../../props';
import { kitHub } from '../../props/kitHub';
import './marble-run.css';
import { LEVELS, MAX_TILT, clamp, spawn, stepMarble, tiltFrom, type Marble, type Tilt } from './model';
import {
  beginBoard,
  burst,
  drawBoard,
  drawCup,
  drawHole,
  drawMarble,
  drawSparks,
  drawTable,
  drawTrail,
  drawWalls,
  frameFor,
  stepSparks,
  toBoard,
  type Spark,
  type Trail,
} from './scene';

const LIGHT: [number, number] = [-0.55, -0.83];
const DEG = Math.PI / 180;

interface Sim {
  level: number;
  marble: Marble;
  trail: Trail[];
  sparks: Spark[];
  /** Wanted tilt as a screen-frame vector, length 0..1. */
  target: [number, number];
  cur: [number, number];
  dragging: boolean;
  pop: number;
  done: boolean;
  dirAngle: number;
  lastDir: [number, number];
  phoneZero: [number, number] | null;
  phone: [number, number];
  cupGlow: number;
  gulp: number;
  dots: number;
}

const makeSim = (): Sim => ({
  level: 0,
  marble: spawn(LEVELS[0]!),
  trail: [],
  sparks: [],
  target: [0, 0],
  cur: [0, 0],
  dragging: false,
  pop: 0,
  done: false,
  dirAngle: 0,
  lastDir: [0, 1],
  phoneZero: null,
  phone: [0, 0],
  cupGlow: 0,
  gulp: 0,
  dots: 0,
});

export default function Experience({ running, onGoal }: ExperienceProps) {
  const tilt = useProp('tilt');
  const sim = useRef<Sim>(makeSim()).current;
  const tiltRef = useRef(tilt);
  tiltRef.current = tilt;
  const onGoalRef = useRef(onGoal);
  onGoalRef.current = onGoal;
  const lay = useRef({ cx: 0, cy: 0, s: 50, rot: 0 });
  const bubble = useRef<HTMLSpanElement>(null);
  const [level, setLevel] = useState(0);
  const [idle, setIdle] = useState(true);
  const idleRef = useRef(true);

  // Phone: the board follows how the phone is held, measured from where it was when the game began.
  const phone = tilt.source === 'phone';
  useEffect(() => {
    if (!phone) return;
    const on = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      if (!sim.phoneZero) sim.phoneZero = [e.gamma, e.beta];
      sim.phone = [(e.gamma - sim.phoneZero[0]) * DEG / MAX_TILT, (e.beta - sim.phoneZero[1]) * DEG / MAX_TILT];
    };
    sim.phoneZero = null;
    window.addEventListener('deviceorientation', on);
    return () => window.removeEventListener('deviceorientation', on);
  }, [phone, sim]);

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, time, reduced } = f;
      const d = Math.min(f.dt, 0.033);
      const fr = frameFor(w, h);
      lay.current = fr;
      const lv = LEVELS[sim.level]!;
      const p = tiltRef.current.read();

      // ---- input to a screen-frame vector ----------------------------------------------------------------
      let want: [number, number] = sim.target;
      if (p.source === 'phone') want = sim.phone;
      else if (p.source === 'kit') {
        const now = performance.now();
        const roll = kitHub.fresh('imu.roll', now) ? kitHub.get('imu.roll')!.value : undefined;
        const pitch = kitHub.fresh('imu.pitch', now) ? kitHub.get('imu.pitch')!.value : undefined;
        if (roll !== undefined && pitch !== undefined) want = [(roll * DEG) / MAX_TILT, (pitch * DEG) / MAX_TILT];
        else want = [sim.lastDir[0] * p.normalized, sim.lastDir[1] * p.normalized];
      }
      let len = Math.hypot(want[0], want[1]);
      if (len > 1) {
        want = [want[0] / len, want[1] / len];
        len = 1;
      }
      if (len > 0.02) sim.lastDir = [want[0] / len, want[1] / len];
      const k = 1 - Math.exp(-d * 11);
      sim.cur = [sim.cur[0] + (want[0] - sim.cur[0]) * k, sim.cur[1] + (want[1] - sim.cur[1]) * k];
      const cl = Math.hypot(sim.cur[0], sim.cur[1]);
      const [bx, by] = toBoard(fr.rot, sim.cur[0], sim.cur[1]);
      const bt: Tilt = cl > 0.003 ? tiltFrom(cl, bx, by) : { x: 0, y: 0 };
      const light = toBoard(fr.rot, LIGHT[0], LIGHT[1]);

      // ---- physics ----------------------------------------------------------------------------------------
      const m = sim.marble;
      if (d > 0) {
        sim.pop = Math.min(1, sim.pop + d * 2.8);
        if (sim.pop >= 1 || m.phase !== 'roll') {
          const r = stepMarble(m, lv, running ? bt : { x: 0, y: 0 }, d);
          if (r.fell) {
            try {
              navigator.vibrate?.(30);
            } catch {
              /* not available */
            }
          }
          if (r.scored) {
            burst(sim.sparks, lv.cup.x, lv.cup.y);
            sim.dots = sim.level + 1;
            setLevel(sim.dots);
            try {
              navigator.vibrate?.([20, 40, 20]);
            } catch {
              /* not available */
            }
          }
        }
        if (m.phase === 'fall') {
          sim.gulp = Math.max(sim.gulp, 1);
          if (m.t > 0.75) {
            sim.marble = spawn(lv);
            sim.trail = [];
            sim.gulp = 0;
          }
        } else if (m.phase === 'cup') {
          sim.cupGlow = Math.min(1, sim.cupGlow + d * 3);
          if (m.t > 1.3 && !sim.done) {
            if (sim.level < LEVELS.length - 1) {
              sim.level += 1;
              sim.marble = spawn(LEVELS[sim.level]!);
              sim.trail = [];
              sim.pop = 0;
              sim.cupGlow = 0;
            } else {
              sim.done = true;
              onGoalRef.current?.();
            }
          }
        } else {
          sim.gulp *= Math.exp(-d * 6);
          sim.cupGlow *= Math.exp(-d * 4);
        }
        const speed = Math.hypot(m.vx, m.vy);
        if (m.phase === 'roll') {
          if (speed > 0.15) sim.dirAngle = Math.atan2(m.vy, m.vx);
          sim.trail.push({ x: m.x, y: m.y, v: speed });
          if (sim.trail.length > (reduced ? 0 : 26)) sim.trail.shift();
        } else if (sim.trail.length) sim.trail.shift();
        stepSparks(sim.sparks, d);
        const nowIdle = cl < 0.05 && sim.level === 0 && speed < 0.3;
        if (nowIdle !== idleRef.current) {
          idleRef.current = nowIdle;
          setIdle(nowIdle);
        }
      }
      if (bubble.current) bubble.current.style.transform = `translate(${(sim.cur[0] * 24).toFixed(1)}px, ${(sim.cur[1] * 24).toFixed(1)}px)`;

      // ---- draw -------------------------------------------------------------------------------------------
      drawTable(ctx, w, h);
      beginBoard(ctx, fr, sim.pop);
      drawBoard(ctx, bt, light, fr.s);
      for (const hole of lv.holes) drawHole(ctx, hole, m.phase === 'fall' && Math.hypot(hole.x - m.into.x, hole.y - m.into.y) < 0.01 ? sim.gulp : 0);
      drawCup(ctx, lv.cup, reduced ? 0 : time, sim.cupGlow);
      drawTrail(ctx, sim.trail);
      // The ball slides toward what swallowed it while it shrinks.
      let scale = 1;
      if (m.phase === 'fall' || m.phase === 'cup') {
        const q = clamp(m.t / (m.phase === 'fall' ? 0.5 : 0.35), 0, 1);
        const e = q * q * (3 - 2 * q);
        const shown = { ...m, x: m.x + (m.into.x - m.x) * e, y: m.y + (m.into.y - m.y) * e };
        scale = m.phase === 'cup' ? 1 - 0.5 * e : 1 - e;
        if (m.phase === 'cup' && m.t > 0.35) scale = 0.5 - clamp((m.t - 0.35) / 0.4, 0, 1) * 0.5;
        drawMarble(ctx, shown, bt, light, Math.max(0, scale), sim.dirAngle);
      } else {
        drawMarble(ctx, m, bt, light, 1, sim.dirAngle);
      }
      drawWalls(ctx, lv.walls, bt, light, fr.s);
      drawSparks(ctx, sim.sparks);
      ctx.restore();
    },
    { running },
  );

  // Drag: the board tips toward your finger, and the ball rolls that way.
  usePointerDrag(ref, {
    onDown(x, y) {
      sim.dragging = true;
      aim(x, y);
      return true;
    },
    onMove(x, y) {
      aim(x, y);
      invalidate();
    },
    onUp() {
      sim.dragging = false;
      sim.target = [0, 0];
      tiltRef.current.setTouch(0);
    },
  });
  function aim(x: number, y: number) {
    const { cx, cy, s } = lay.current;
    const R = s * 3.2;
    const v: [number, number] = [(x - cx) / R, (y - cy) / R];
    const l = Math.hypot(v[0], v[1]);
    const dead = 0.08;
    const mag = clamp((l - dead) / (1 - dead), 0, 1);
    sim.target = l > 1e-4 ? [(v[0] / l) * mag, (v[1] / l) * mag] : [0, 0];
    tiltRef.current.setTouch(mag);
  }

  const hint = tilt.source === 'kit' ? 'Tilt the sensor' : tilt.source === 'phone' ? 'Tilt your phone' : 'Drag to tilt';

  return (
    <div className="mr-stage">
      <canvas ref={ref} role="img" aria-label="A wooden board with a marble, holes and a gold cup. Tilt it to roll the marble." />
      <ol className="mr-dots" aria-label={`Level ${Math.min(level + 1, 3)} of 3`}>
        {[0, 1, 2].map((i) => (
          <li key={i} data-on={level > i} data-now={level === i} />
        ))}
      </ol>
      <div className="mr-hint" data-on={running && idle} aria-hidden="true">
        {hint}
      </div>
      {tilt.source === 'touch' && (
        <div className="mr-hand" data-on={running && idle} aria-hidden="true">
          <svg viewBox="0 0 64 64" fill="#fff" stroke="#1d2433" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
            <path d="M24 34V14a4.5 4.5 0 0 1 9 0v16l1-1.5a4.5 4.5 0 0 1 8 2L42 31l1-1a4.5 4.5 0 0 1 7.5 3.5L50 44c-1 8-6 14-14 14h-4c-6 0-10-3-14-10l-6-10a4.5 4.5 0 0 1 7-5.5Z" />
          </svg>
        </div>
      )}
      <div className="mr-level" aria-hidden="true">
        <svg viewBox="0 0 64 64">
          <circle cx="32" cy="32" r="29" fill="rgba(255,255,255,0.9)" stroke="rgba(90,50,20,0.25)" strokeWidth="2" />
          <circle cx="32" cy="32" r="12" fill="none" stroke="rgba(90,50,20,0.3)" strokeWidth="2" />
          <path d="M32 6v10M32 48v10M6 32h10M48 32h10" stroke="rgba(90,50,20,0.3)" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <span ref={bubble} className="mr-level__bubble" />
      </div>
    </div>
  );
}
