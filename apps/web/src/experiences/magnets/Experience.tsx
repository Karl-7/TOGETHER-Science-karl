import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { ease } from '../../sims/kit/draw';
import { useProp } from '../_forces/input';
import { useBoard } from '../_handson/board/useBoard';
import { magnetsFeedback } from './feedback';
import '../_forces/forces.css';
import { drawDragCue } from '../_forces/cue';
import { Readouts, writeReadout } from '../_forces/readout';
import {
  MAGNET_LENGTH,
  attractPull,
  attracts,
  clamp,
  fieldLines,
  gapFromDistance,
  gapMm,
  pairLayout,
  polesOfPair,
  relativeForce,
  relativeMidField,
  repelShove,
  stepSnap,
  DIST_MAX,
  DIST_MIN,
  GAP_MAX,
  type FieldLine,
} from './model';
import { Filings, drawBackdrop, drawClick, drawFieldArrows, drawGlow, drawMagnet, strokeFieldLines } from './scene';

const ARROWS = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 12a8 8 0 0 0-13.7-5.6L4 9" />
    <path d="M4 4v5h5" />
    <path d="M4 12a8 8 0 0 0 13.7 5.6L20 15" />
    <path d="M20 20v-5h-5" />
  </svg>
);

const ROWS = [
  { id: 'gap', label: 'Gap', unit: 'mm' },
  { id: 'force', label: 'Force', unit: 'rel.' },
  { id: 'field', label: 'Field at centre', unit: 'rel.' },
];

interface Sim {
  gap: number;
  vel: number;
  snapped: boolean;
  clickAge: number;
  flipTarget: 0 | 1;
  flipRaw: number;
  filings: Filings;
  dragN: number | null;
  dragUntil: number;
  btnWas: boolean;
  flipEv: boolean;
  seeded: boolean;
  touched: boolean;
  lines: FieldLine[];
  linesKey: string;
  posKey: string;
  stillFor: number;
  layer: HTMLCanvasElement | null;
  layerKey: string;
}

const makeSim = (): Sim => ({
  gap: GAP_MAX * 0.6,
  vel: 0,
  snapped: false,
  clickAge: 9,
  flipTarget: 0,
  flipRaw: 0,
  filings: new Filings(),
  dragN: null,
  dragUntil: 0,
  btnWas: false,
  flipEv: false,
  seeded: false,
  touched: false,
  lines: [],
  linesKey: '',
  posKey: '',
  stillFor: 0,
  layer: null,
  layerKey: '',
});

export default function Experience({ running }: ExperienceProps) {
  const dist = useProp('distance', { min: DIST_MIN, max: DIST_MAX, initial: 0.6 });
  const button = useProp('button');
  const sim = useRef<Sim>(makeSim()).current;
  const board = useBoard();
  const boardRef = useRef(board);
  boardRef.current = board;
  const [flipped, setFlipped] = useState(false);
  const panel = useRef<HTMLDListElement>(null);
  const distRef = useRef(dist);
  distRef.current = dist;
  const buttonRef = useRef(button);
  buttonRef.current = button;
  const lay = useRef({ portrait: false, s: 100, w: 0, h: 0 });

  const toggleFlip = () => {
    sim.flipEv = true;
    sim.flipTarget = sim.flipTarget === 0 ? 1 : 0;
    setFlipped(sim.flipTarget === 1);
  };
  const toggleRef = useRef(toggleFlip);
  toggleRef.current = toggleFlip;

  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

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
        sim.vel = -0.6;
        try {
          navigator.vibrate?.(18);
        } catch {
          /* not available */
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
        if (Math.abs(wanted - sim.gap) < 2e-4 && Math.abs(sim.vel) < 2e-3) {
          sim.gap = wanted;
          sim.vel = 0;
        }
      } else if (reduced) {
        sim.gap = wanted;
      }
      sim.clickAge += d;

      const [a, bm] = pairLayout(sim.gap, flip);
      const poles = polesOfPair(a, bm);

      // ---- draw --------------------------------------------------------------------------------------------
      const rot = portrait ? Math.PI / 2 : 0;
      const bx = along / 2 / s + 0.3;
      const by = across / 2 / s + 0.3;
      const small = w < 520;
      const toWorld = (c: CanvasRenderingContext2D) => {
        c.translate(w / 2, h / 2);
        c.rotate(rot);
        c.scale(s, s);
      };

      // Bench, filings and field lines only change when the magnets move. While they move they are drawn live
      // (lines traced coarser); once still, they are painted once into a layer and reused every frame.
      const perPole = small ? 14 : 18;
      const posKey = `${sim.gap.toFixed(4)}|${flip.toFixed(4)}|${w}x${h}|${dpr}`;
      sim.stillFor = posKey === sim.posKey ? sim.stillFor + d : 0;
      sim.posKey = posKey;
      const still = sim.stillFor > 0.45 || (reduced && d === 0);
      const lineKey = `${posKey}|${still ? 'fine' : 'live'}|${perPole}`;
      if (lineKey !== sim.linesKey) {
        sim.linesKey = lineKey;
        sim.lines = fieldLines(a, bm, perPole, still ? { bx, by, step: 0.06, maxSteps: 440 } : { bx, by, step: 0.1, maxSteps: 270 });
      }
      sim.filings.ensure(bx, by, small ? 17 : 18, s);
      if (still) {
        if (sim.layerKey !== lineKey || !sim.layer) {
          const layer = sim.layer ?? document.createElement('canvas');
          if (layer.width !== ctx.canvas.width || layer.height !== ctx.canvas.height) {
            layer.width = ctx.canvas.width;
            layer.height = ctx.canvas.height;
          }
          const lc = layer.getContext('2d');
          if (lc) {
            lc.setTransform(dpr, 0, 0, dpr, 0, 0);
            drawBackdrop(lc, w, h);
            lc.save();
            toWorld(lc);
            sim.filings.draw(lc, poles, 0, s, true);
            strokeFieldLines(lc, sim.lines, s);
            lc.restore();
          }
          sim.layer = layer;
          sim.layerKey = lineKey;
        }
        ctx.drawImage(sim.layer, 0, 0, w, h);
      } else {
        drawBackdrop(ctx, w, h);
        ctx.save();
        toWorld(ctx);
        sim.filings.draw(ctx, poles, d, s, false);
        strokeFieldLines(ctx, sim.lines, s);
        ctx.restore();
      }

      ctx.save();
      toWorld(ctx);
      drawFieldArrows(ctx, sim.lines, reduced ? 0 : time, s, reduced ? 0 : 1);
      const near = clamp(1 - sim.gap / 1.2, 0, 1);
      drawGlow(ctx, a, near);
      drawGlow(ctx, bm, near);
      drawMagnet(ctx, a, s, rot, dpr);
      drawMagnet(ctx, bm, s, rot, dpr);
      if (!reduced) drawClick(ctx, sim.clickAge, s);
      ctx.restore();

      // Wordless cue for dragging, until the first drag or a real sensor is driving.
      if (!sim.touched && p.source !== 'kit') {
        const sx = w / 2 + (portrait ? -0.62 * s : bm.cx * s);
        const sy = h / 2 + (portrait ? bm.cx * s : -0.62 * s);
        drawDragCue(ctx, sx, sy, portrait ? 0 : 1, portrait ? 1 : 0, reduced ? 0 : time, 0.8, false);
      }

      const force = relativeForce(sim.gap, flip);
      if (running && d > 0) {
        boardRef.current.show(
          magnetsFeedback({ gap: sim.gap, flip, attract, snapped: sim.snapped, clicked: sim.snapped && !was, flipped: sim.flipEv }),
        );
      }
      sim.flipEv = false;
      writeReadout(
        panel.current,
        {
          gap: gapMm(sim.gap).toFixed(0),
          force: `${Math.abs(force) < 0.005 ? '0.00' : Math.abs(force).toFixed(2)} ${force < -0.005 ? 'pull' : force > 0.005 ? 'push' : ''}`.trim(),
          field: relativeMidField(sim.gap, flip).toFixed(2),
        },
        dt === 0,
      );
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
      <Readouts rows={ROWS} panel={panel} />
      <button
        type="button"
        className="fx-flip fx-flip--dark"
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
