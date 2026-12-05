import { useEffect, useRef } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useProp } from '../_forces/input';
import { useBoard } from '../_handson/board/useBoard';
import '../_forces/forces.css';
import { drawDragCue } from '../_forces/cue';
import { Readouts, writeReadout } from '../_forces/readout';
import {
  CAVE,
  DIST_MAX,
  DIST_MIN,
  PING_EVERY,
  SLOWDOWN,
  CALL_BEEP,
  batLights,
  batScreen,
  echoBeep,
  TRACE_MS,
  VIEW_SPEED,
  echoDelayMs,
  echoesFor,
  fractionFromDistance,
  frontRadius,
  mothAt,
  mothDistance,
  pathTo,
  traceMsAt,
  type Reflector,
} from './model';
import { drawBat, drawCall, drawHit, drawMoth, drawRocks, drawTrace, enterWorld, makeLayout, paintCave, toScreen, worldXAt, type Layout } from './scene';

const ROWS = [
  { id: 'dist', label: 'Moth distance', unit: 'm' },
  { id: 'delay', label: 'Echo delay', unit: 'ms' },
  { id: 'speed', label: 'Playback', unit: 'speed' },
];

interface Sim {
  pings: number[];
  untilPing: number;
  callFlash: number;
  echoFlash: number;
  echoBeep: { f: number; ms: number } | null;
  btn: boolean;
  lastPing: number;
  lit: Record<string, number>;
  calling: number;
  moth: number;
  noise: Float32Array;
  cave: HTMLCanvasElement | null;
  caveKey: string;
  dragN: number | null;
  dragUntil: number;
  seeded: boolean;
  touched: boolean;
}

const makeNoise = () => {
  const a = new Float32Array(360);
  for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
  return a;
};

const makeSim = (): Sim => ({
  pings: [],
  untilPing: 0.3,
  callFlash: 0,
  echoFlash: 0,
  echoBeep: null,
  btn: false,
  lastPing: -1,
  lit: {},
  calling: 0,
  moth: 2.4,
  noise: makeNoise(),
  cave: null,
  caveKey: '',
  dragN: null,
  dragUntil: 0,
  seeded: false,
  touched: false,
});

const SOUND = '190,225,255';
const ECHO = '255,214,160';

export default function Experience({ running }: ExperienceProps) {
  const dist = useProp('distance', { min: DIST_MIN, max: DIST_MAX, initial: 0.47 });
  const button = useProp('button');
  const board = useBoard();
  const boardRef = useRef(board);
  boardRef.current = board;
  const buttonRef = useRef(button);
  buttonRef.current = button;
  const distRef = useRef(dist);
  distRef.current = dist;
  const sim = useRef<Sim>(makeSim()).current;
  const layRef = useRef<Layout | null>(null);
  const panel = useRef<HTMLDListElement>(null);

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, dt, time, dpr, reduced } = f;
      const L = makeLayout(w, h);
      layRef.current = L;
      const key = `${w}x${h}@${dpr}`;
      if (sim.caveKey !== key || !sim.cave) {
        sim.cave = paintCave(L, dpr);
        sim.caveKey = key;
      }
      const px = 1 / L.s;

      // ---- input ----------------------------------------------------------------------------------------
      const now = performance.now();
      const reading = distRef.current.read();
      const n = sim.dragN !== null && now < sim.dragUntil ? sim.dragN : reading.normalized;
      const target = mothDistance(DIST_MIN + n * (DIST_MAX - DIST_MIN));
      if (!sim.seeded) {
        sim.seeded = true;
        sim.moth = target;
      }

      // ---- simulation -----------------------------------------------------------------------------------
      const d = Math.min(dt, 0.033);
      sim.moth += (target - sim.moth) * Math.min(1, d * 10);
      const moth = mothAt(sim.moth, time, reduced);
      const reflectors: Reflector[] = [...CAVE, moth];
      const pressed = buttonRef.current.read().normalized > 0.5;
      if (pressed && !sim.btn) sim.untilPing = 0;
      sim.btn = pressed;
      sim.echoBeep = null;
      if (d > 0) {
        sim.untilPing -= d;
        if (sim.untilPing <= 0) {
          sim.untilPing = PING_EVERY;
          sim.pings.push(0);
          sim.lastPing = 0;
          sim.calling = 1;
          sim.callFlash = 1;
          sim.echoBeep = { ...CALL_BEEP };
          sim.noise = makeNoise();
          if (reduced) for (const r of reflectors) sim.lit[r.id] = 1;
        }
        sim.calling = Math.max(0, sim.calling - d * 4);
        sim.callFlash = Math.max(0, sim.callFlash - d * 5);
        sim.echoFlash = Math.max(0, sim.echoFlash - d * 3);
        for (const id in sim.lit) sim.lit[id] = Math.max(0, sim.lit[id]! - d * 0.9);
        for (let i = 0; i < sim.pings.length; i++) {
          const before = sim.pings[i]!;
          const age = before + d;
          sim.pings[i] = age;
          for (const r of reflectors) {
            const tOut = pathTo(r) / VIEW_SPEED;
            if (before < tOut && age >= tOut) sim.lit[r.id] = 1;
            // the echo is home when the sound has been out and back
            if (before < 2 * tOut && age >= 2 * tOut) {
              const st = echoesFor([r])[0]!.strength;
              if (r.kind === 'moth') {
                sim.echoFlash = Math.max(sim.echoFlash, 0.35 + 0.65 * st);
                sim.echoBeep = echoBeep(r.kind, st);
              } else if (!sim.echoBeep || sim.echoBeep.f === CALL_BEEP.f) sim.echoBeep = echoBeep(r.kind, st);
            }
          }
        }
        sim.pings = sim.pings.filter((a) => a < PING_EVERY + 0.2);
        if (sim.lastPing >= 0) sim.lastPing += d;
      }

      // ---- draw -----------------------------------------------------------------------------------------
      ctx.drawImage(sim.cave, 0, 0, w, h);
      ctx.save();
      enterWorld(ctx, L);

      for (const r of reflectors) drawHit(ctx, r, sim.lit[r.id] ?? 0, r.kind === 'moth');
      drawRocks(ctx, sim.lit);
      drawMoth(ctx, moth.x, moth.y, 0.24, reduced ? 0.1 : time * 7, sim.lit.moth ?? 0, px);

      if (!reduced) {
        for (const age of sim.pings) {
          const R = frontRadius(age);
          drawCall(ctx, 0.12, 0, R, 0, 0.95, 0.85 * Math.max(0, 1 - R / 6.2), px, SOUND);
          for (const r of reflectors) {
            const tOut = pathTo(r) / VIEW_SPEED;
            if (age < tOut || age > 2 * tOut) continue;
            const re = frontRadius(age - tOut);
            const back = Math.atan2(-r.y, -r.x);
            const strong = r.kind === 'wall' ? 0.7 : r.kind === 'moth' ? 0.9 : 0.6;
            drawCall(ctx, r.kind === 'wall' ? r.x : r.x - 0.04, r.y, re, back, r.kind === 'wall' ? 1.2 : 0.75, strong * (1 - 0.6 * (re / pathTo(r))), px, r.kind === 'moth' ? ECHO : SOUND);
          }
        }
      }
      drawBat(ctx, 0.62, reduced ? 0.25 : time * 1.7, px, sim.calling);
      ctx.restore();

      // Echo trace for the latest call.
      const echoes = echoesFor(reflectors);
      const sweep = reduced ? TRACE_MS : sim.lastPing < 0 ? 0 : traceMsAt(sim.lastPing);
      drawTrace(
        ctx,
        L.trace,
        echoes.map((e) => ({
          echo: e,
          label: reflectors.find((r) => r.id === e.id)?.label ?? '',
          highlight: e.id === 'moth',
        })),
        sweep,
        sim.noise,
        1,
      );

      if (!sim.touched && reading.source !== 'kit') {
        const [cx, cy] = toScreen(L, moth.x, moth.y + 0.55);
        drawDragCue(ctx, cx, cy, L.portrait ? 0 : 1, L.portrait ? 1 : 0, reduced ? 0 : time, 0.75, false);
      }

      if (running) {
        const mm = pathTo(moth);
        boardRef.current.show({
          lights: batLights(fractionFromDistance(sim.moth), sim.callFlash, sim.echoFlash),
          beep: sim.echoBeep ?? undefined,
          screen: batScreen(sim.moth, echoDelayMs(mm), fractionFromDistance(sim.moth)),
        });
      }
      writeReadout(
        panel.current,
        { dist: sim.moth.toFixed(2), delay: echoDelayMs(pathTo(moth)).toFixed(1), speed: `1/${SLOWDOWN}` },
        dt === 0,
      );
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

  usePointerDrag(ref, {
    onDown() {
      return true;
    },
    onMove(x, y) {
      const L = layRef.current;
      if (!L) return;
      const n = fractionFromDistance(worldXAt(L, x, y));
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
    <div className="fx-stage" style={{ background: '#0d121b' }}>
      <canvas ref={ref} role="img" aria-label="A bat calls into a dark cave and an echo trace shows how long each echo takes to return" />
      <Readouts rows={ROWS} panel={panel} className="fx-readout--corner" />
    </div>
  );
}
