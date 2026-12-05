import { useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { ease } from '../../sims/kit/draw';
import { useProp } from '../_forces/input';
import '../_forces/forces.css';
import { drawDragCue } from '../_forces/cue';
import {
  MAGNET_LENGTH,
  attractPull,
  attracts,
  clamp,
  fieldLines,
  gapFromDistance,
  pairLayout,
  polesOfPair,
  repelShove,
  stepSnap,
  DIST_MAX,
  DIST_MIN,
  GAP_MAX,
  type FieldLine,
} from './model';
import { Filings, drawBackdrop, drawClick, drawFieldLines, drawGlow, drawMagnet, drawSparks, type Spark } from './scene';

const ARROWS = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 12a8 8 0 0 0-13.7-5.6L4 9" />
    <path d="M4 4v5h5" />
    <path d="M4 12a8 8 0 0 0 13.7 5.6L20 15" />
    <path d="M20 20v-5h-5" />
  </svg>
);

interface Sim {
  gap: number;
  vel: number;
  snapped: boolean;
  snapAge: number;
  clickAge: number;
  goal: boolean;
  flipTarget: 0 | 1;
  flipRaw: number;
  sparks: Spark[];
  filings: Filings;
  dragN: number | null;
  dragUntil: number;
  btnWas: boolean;
  lastFlipTime: number;
  seeded: boolean;
  touched: boolean;
}

const makeSim = (): Sim => ({
  gap: GAP_MAX,
  vel: 0,
  snapped: false,
  snapAge: 0,
  clickAge: 9,
  goal: false,
  flipTarget: 0,
  flipRaw: 0,
  sparks: [],
  filings: new Filings(),
  dragN: null,
  dragUntil: 0,
  btnWas: false,
  lastFlipTime: -9,
  seeded: false,
  touched: false,
});

export default function Experience({ running, onGoal }: ExperienceProps) {
  const dist = useProp('distance', { min: DIST_MIN, max: DIST_MAX, initial: 1 });
  const button = useProp('button');
  const sim = useRef<Sim>(makeSim()).current;
  const [flipped, setFlipped] = useState(false);
  const onGoalRef = useRef(onGoal);
  onGoalRef.current = onGoal;
  const distRef = useRef(dist);
  distRef.current = dist;
  const buttonRef = useRef(button);
  buttonRef.current = button;
  const lay = useRef({ portrait: false, s: 100, w: 0, h: 0 });

  const toggleFlip = () => {
    sim.flipTarget = sim.flipTarget === 0 ? 1 : 0;
    setFlipped(sim.flipTarget === 1);
  };
  const toggleRef = useRef(toggleFlip);
  toggleRef.current = toggleFlip;

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, dt, time, reduced, dpr } = f;
      const portrait = h > w * 1.05;
      const along = portrait ? h : w;
      const across = portrait ? w : h;
      const s = Math.min(along / 5.9, across / 2.9);
      lay.current = { portrait, s, w, h };

      // ---- input -------------------------------------------------------------------------------------------
      const now = performance.now();
      const p = distRef.current.read();
      const n = sim.dragN !== null && now < sim.dragUntil ? sim.dragN : p.normalized;
      const mm = DIST_MIN + n * (DIST_MAX - DIST_MIN);
      const target = gapFromDistance(mm);
      const b = buttonRef.current.read();
      const down = b.value > 0.5;
      if (down && !sim.btnWas) toggleRef.current();
      sim.btnWas = down;

      // ---- physics -----------------------------------------------------------------------------------------
      const d = Math.min(dt, 0.033);
      if (d > 0) {
        const goalFlip = sim.flipTarget;
        const dir = goalFlip > sim.flipRaw ? 1 : -1;
        sim.flipRaw = clamp(sim.flipRaw + (goalFlip === sim.flipRaw ? 0 : (dir * d) / 0.6), 0, 1);
        if (Math.abs(sim.flipRaw - goalFlip) < 1e-3) sim.flipRaw = goalFlip;
      }
      const flip = ease.inOutSine(sim.flipRaw);
      const attract = attracts(sim.flipTarget);
      const was = sim.snapped;
      sim.snapped = stepSnap({ snapped: sim.snapped }, target, attract).snapped;
      if (sim.snapped && !was) {
        sim.clickAge = 0;
        sim.snapAge = 0;
        sim.vel = -0.6;
        try {
          navigator.vibrate?.(18);
        } catch {
          /* not available */
        }
        if (!reduced) {
          for (let i = 0; i < 18; i++) {
            const a = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
            const sp = 1.2 + Math.random() * 1.8;
            sim.sparks.push({ x: 0, y: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1 });
          }
        }
      }
      if (!sim.seeded) {
        sim.seeded = true;
        sim.gap = target;
      }
      const wanted = sim.snapped ? 0 : attract ? Math.max(0, target - attractPull(target)) : target + repelShove(target);
      if (d > 0) {
        const acc = 380 * (wanted - sim.gap) - 26 * sim.vel;
        sim.vel += acc * d;
        sim.gap += sim.vel * d;
        if (sim.gap < 0) {
          sim.gap = 0;
          sim.vel = Math.abs(sim.vel) * 0.3;
        }
      }
      if (sim.snapped) {
        sim.snapAge += d;
        if (sim.snapAge > 0.45 && !sim.goal && running) {
          sim.goal = true;
          onGoalRef.current?.();
        }
      }
      sim.clickAge += d;
      for (const sp of sim.sparks) {
        sp.x += sp.vx * d;
        sp.y += sp.vy * d;
        sp.vx *= 0.93;
        sp.vy *= 0.93;
        sp.life -= d * 2.2;
      }
      sim.sparks = sim.sparks.filter((q) => q.life > 0);

      const force = attract ? 0 : Math.exp(-target * 1.5);
      const tremor = reduced ? 0 : 0.028 * force;
      const jx = (Math.random() - 0.5) * tremor;
      const jy = (Math.random() - 0.5) * tremor * 1.6;
      const [a, bm] = pairLayout(sim.gap, flip);
      a.cx -= jx;
      a.cy -= jy;
      bm.cx += jx;
      bm.cy += jy * 0.6;
      const poles = polesOfPair(a, bm);

      // ---- draw --------------------------------------------------------------------------------------------
      drawBackdrop(ctx, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      const rot = portrait ? Math.PI / 2 : 0;
      ctx.rotate(rot);
      ctx.scale(s, s);
      const bx = along / 2 / s + 0.3;
      const by = across / 2 / s + 0.3;

      const filings = sim.filings;
      filings.ensure(bx, by, w < 520 ? 18 : 17, s);
      filings.draw(ctx, poles, d, s, false);

      const lines: FieldLine[] = fieldLines(a, bm, w < 520 ? 14 : 20, { bx, by, step: 0.06, maxSteps: 440 });
      drawFieldLines(ctx, lines, reduced ? 0 : time, s, reduced ? 0 : 1);

      const near = clamp(1 - target / 1.2, 0, 1);
      drawGlow(ctx, a, near);
      drawGlow(ctx, bm, near);
      drawMagnet(ctx, a, s, rot, dpr);
      drawMagnet(ctx, bm, s, rot, dpr);

      // The click lands where the two ends meet.
      ctx.save();
      drawClick(ctx, sim.clickAge, s);
      drawSparks(ctx, sim.sparks, s);
      ctx.restore();
      ctx.restore();

      // Wordless cue for dragging, until the first drag or a real sensor is driving.
      if (!sim.touched && p.source !== 'kit') {
        const [, bm2] = pairLayout(sim.gap, flip);
        const sx = w / 2 + (portrait ? -0.62 * s : bm2.cx * s);
        const sy = h / 2 + (portrait ? bm2.cx * s : -0.62 * s);
        drawDragCue(ctx, sx, sy, portrait ? 0 : 1, portrait ? 1 : 0, time, 1);
      }
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  usePointerDrag(ref, {
    onDown() {
      return true;
    },
    onMove(x, y) {
      const { portrait, s, w, h } = lay.current;
      const u = portrait ? y - h / 2 : x - w / 2;
      // The dragged magnet's centre sits half a magnet plus half the gap from the middle.
      const gap = clamp(2 * (Math.abs(u) / s) - MAGNET_LENGTH, 0, GAP_MAX);
      const n = clamp(gap / GAP_MAX, 0, 1);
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
    <div className="fx-stage">
      <canvas ref={ref} role="img" aria-label="Two bar magnets with their field lines" />
      <button
        type="button"
        className="fx-flip"
        aria-pressed={flipped}
        aria-label="Flip magnet"
        onClick={() => {
          toggleFlip();
          invalidate();
        }}
      >
        {ARROWS}
        Flip
      </button>
    </div>
  );
}
