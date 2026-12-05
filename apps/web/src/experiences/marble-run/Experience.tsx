import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useProp } from '../../props';
import { useBoard } from '../_handson/board/useBoard';
import { marbleFeedback } from './feedback';
import { kitHub } from '../../props/kitHub';
import '../_forces/forces.css';
import './marble-run.css';
import { Readouts, writeReadout } from '../_forces/readout';
import { BOARD, G, MAX_TILT, clamp, spawn, stepMarble, tiltAngle, tiltFrom, type Marble, type Tilt } from './model';
import { LIGHT, StaticLayer, drawMarble, drawMarbleShadow, drawTiltLight, enterBoard, frameFor, marbleBox, tiltLightKey, toBoard } from './scene';

const DEG = Math.PI / 180;

const ROWS = [
  { id: 'tilt', label: 'Tilt', unit: '°' },
  { id: 'speed', label: 'Speed', unit: 'm/s' },
  { id: 'acc', label: 'Accel.', unit: 'g' },
];

const RESET = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.6" />
    <path d="M4 3.5v5.1h5.1" />
  </svg>
);

interface Sim {
  marble: Marble;
  /** Wanted tilt as a screen-frame vector, length 0..1. */
  target: [number, number];
  cur: [number, number];
  lastDir: [number, number];
  phoneZero: [number, number] | null;
  phone: [number, number];
  pv: [number, number];
  acc: number;
  layer: StaticLayer;
  lightKey: string;
  box: [number, number, number, number] | null;
}

const makeSim = (): Sim => ({
  marble: spawn(BOARD),
  target: [0, 0],
  cur: [0, 0],
  lastDir: [0, 1],
  phoneZero: null,
  phone: [0, 0],
  pv: [0, 0],
  acc: 0,
  layer: new StaticLayer(),
  lightKey: '',
  box: null,
});

export default function Experience({ running }: ExperienceProps) {
  const tilt = useProp('tilt');
  const button = useProp('button');
  const buttonRef = useRef(button);
  buttonRef.current = button;
  const board = useBoard();
  const boardRef = useRef(board);
  boardRef.current = board;
  const btnWas = useRef(false);
  const sim = useRef<Sim>(makeSim()).current;
  const tiltRef = useRef(tilt);
  tiltRef.current = tilt;
  const lay = useRef({ cx: 0, cy: 0, s: 500, rot: 0 });
  const panel = useRef<HTMLDListElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const [idle, setIdle] = useState(true);
  const idleRef = useRef(true);

  // Phone: the board follows how the phone is held, measured from where it was when play began.
  const phone = tilt.source === 'phone';
  useEffect(() => {
    if (!phone) return;
    const on = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      if (!sim.phoneZero) sim.phoneZero = [e.gamma, e.beta];
      sim.phone = [((e.gamma - sim.phoneZero[0]) * DEG) / MAX_TILT, ((e.beta - sim.phoneZero[1]) * DEG) / MAX_TILT];
    };
    sim.phoneZero = null;
    window.addEventListener('deviceorientation', on);
    return () => window.removeEventListener('deviceorientation', on);
  }, [phone, sim]);

  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, dpr, reduced } = f;
      const d = Math.min(f.dt, 0.033);
      const small = w < 560;
      const fr = frameFor(w, h, small ? 76 : 14, small ? 96 : 14);
      lay.current = fr;
      const p = tiltRef.current.read();
      // Button 1 puts the marble back at the start.
      const down = buttonRef.current.read().value > 0.5;
      if (down && !btnWas.current) {
        sim.marble = spawn(BOARD);
        sim.pv = [0, 0];
        sim.acc = 0;
      }
      btnWas.current = down;

      // ---- input to a screen-frame vector ------------------------------------------------------------------
      let want: [number, number] = sim.target;
      if (p.source === 'phone') want = sim.phone;
      else if (p.source === 'kit') {
        const now = performance.now();
        const roll = kitHub.fresh('imu.roll', now) ? kitHub.get('imu.roll')!.value : undefined;
        const pitch = kitHub.fresh('imu.pitch', now) ? kitHub.get('imu.pitch')!.value : undefined;
        if (roll !== undefined && pitch !== undefined) want = [(roll * DEG) / MAX_TILT, (pitch * DEG) / MAX_TILT];
        else want = [sim.lastDir[0] * p.normalized, sim.lastDir[1] * p.normalized];
      }
      const len = Math.hypot(want[0], want[1]);
      if (len > 1) want = [want[0] / len, want[1] / len];
      if (len > 0.02) sim.lastDir = [want[0] / Math.max(len, 1e-9), want[1] / Math.max(len, 1e-9)];
      // The board has mass: it eases toward the wanted tilt (instantly with reduced motion).
      const k = reduced ? 1 : 1 - Math.exp(-d * 11);
      sim.cur = [sim.cur[0] + (want[0] - sim.cur[0]) * k, sim.cur[1] + (want[1] - sim.cur[1]) * k];
      const cl = Math.hypot(sim.cur[0], sim.cur[1]);
      const [bx, by] = toBoard(fr.rot, sim.cur[0], sim.cur[1]);
      const bt: Tilt = cl > 0.002 ? tiltFrom(cl, bx, by) : { x: 0, y: 0 };
      const lb = toBoard(fr.rot, LIGHT[0], LIGHT[1]);

      // ---- physics -----------------------------------------------------------------------------------------
      const m = sim.marble;
      if (d > 0) {
        stepMarble(m, BOARD, running ? bt : { x: 0, y: 0 }, d);
        if (m.bump > 0.35) {
          try {
            navigator.vibrate?.(Math.min(30, 8 + m.bump * 12));
          } catch {
            /* not available */
          }
        }
        // Measured acceleration, as an accelerometer riding on the marble would read it (smoothed).
        const ai = Math.hypot(m.vx - sim.pv[0], m.vy - sim.pv[1]) / d;
        sim.acc += (ai - sim.acc) * (1 - Math.exp(-d / 0.12));
        const speed = Math.hypot(m.vx, m.vy);
        const nowIdle = cl < 0.05 && speed < 0.02 && !sim.target[0] && !sim.target[1];
        if (nowIdle !== idleRef.current) {
          idleRef.current = nowIdle;
          setIdle(nowIdle);
        }
      }
      sim.pv = [m.vx, m.vy];
      if (bubble.current) bubble.current.style.transform = `translate(${(-sim.cur[0] * 24).toFixed(1)}px, ${(-sim.cur[1] * 24).toFixed(1)}px)`;

      // ---- draw ---------------------------------------------------------------------------------------------
      // Full repaint only when the size or the tilt light changes; otherwise just the patch around the marble.
      const lightKey = tiltLightKey(bt);
      const box = marbleBox(fr, m.x, m.y);
      const full = f.dt === 0 || !sim.box || lightKey !== sim.lightKey || sim.layer.stale(w, h, dpr, fr);
      ctx.save();
      if (full) sim.layer.draw(ctx, w, h, dpr, fr, BOARD);
      else {
        const pb = sim.box!;
        const x0 = Math.floor(Math.min(pb[0], box[0]));
        const y0 = Math.floor(Math.min(pb[1], box[1]));
        const x1 = Math.ceil(Math.max(pb[0] + pb[2], box[0] + box[2]));
        const y1 = Math.ceil(Math.max(pb[1] + pb[3], box[1] + box[3]));
        sim.layer.blit(ctx, x0, y0, x1 - x0, y1 - y0, dpr);
        ctx.beginPath();
        ctx.rect(x0, y0, x1 - x0, y1 - y0);
        ctx.clip();
      }
      sim.lightKey = lightKey;
      sim.box = box;
      enterBoard(ctx, fr);
      drawTiltLight(ctx, bt, lb);
      drawMarbleShadow(ctx, m, lb);
      drawMarble(ctx, m, lb, fr.s);
      ctx.restore();

      const speed = Math.hypot(m.vx, m.vy);
      if (running && d > 0) boardRef.current.show(marbleFeedback({ x: m.x, y: m.y, vx: m.vx, vy: m.vy, bump: m.bump, tiltDeg: tiltAngle(bt) / DEG }));
      const acc = sim.acc / G;
      writeReadout(
        panel.current,
        {
          tilt: (tiltAngle(bt) / DEG).toFixed(1),
          speed: speed < 0.005 ? '0.00' : speed.toFixed(2),
          acc: acc < 0.005 ? '0.00' : acc.toFixed(2),
        },
        f.dt === 0,
      );
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  // Drag: the board tips toward your finger, and the ball rolls that way.
  usePointerDrag(ref, {
    onDown(x, y) {
      aim(x, y);
      return true;
    },
    onMove(x, y) {
      aim(x, y);
      invalidate();
    },
    onUp() {
      sim.target = [0, 0];
      tiltRef.current.setTouch(0);
    },
  });
  function aim(x: number, y: number) {
    const { cx, cy, s } = lay.current;
    const R = s * 0.2;
    const v: [number, number] = [(x - cx) / R, (y - cy) / R];
    const l = Math.hypot(v[0], v[1]);
    const dead = 0.08;
    const mag = clamp((l - dead) / (1 - dead), 0, 1);
    sim.target = l > 1e-4 ? [(v[0] / l) * mag, (v[1] / l) * mag] : [0, 0];
    tiltRef.current.setTouch(mag);
  }

  const reset = () => {
    sim.marble = spawn(BOARD);
    sim.pv = [0, 0];
    sim.acc = 0;
    sim.box = null;
    invalidate();
  };

  const hint = tilt.source === 'kit' ? 'Tilt the sensor' : tilt.source === 'phone' ? 'Tilt your phone' : 'Drag to tilt';

  return (
    <div className="mr-stage">
      <canvas ref={ref} role="img" aria-label="A glass marble on a tilting wooden board with rails, posts and blocks" />
      <Readouts rows={ROWS} panel={panel} tone="light" />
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
          <circle cx="32" cy="32" r="29" fill="rgba(255,255,255,0.9)" stroke="rgba(40,30,20,0.22)" strokeWidth="2" />
          <circle cx="32" cy="32" r="12" fill="none" stroke="rgba(40,30,20,0.28)" strokeWidth="2" />
          <path d="M32 6v10M32 48v10M6 32h10M48 32h10" stroke="rgba(40,30,20,0.28)" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <span ref={bubble} className="mr-level__bubble" />
      </div>
      <button type="button" className="fx-flip mr-reset" onClick={reset}>
        {RESET}
        Reset
      </button>
    </div>
  );
}
