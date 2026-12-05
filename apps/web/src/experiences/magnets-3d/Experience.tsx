// Feel the pull, live in 3D: two bar magnets, their field and the force between them. Close the gap with the
// board's distance sensor, turn the board over to turn the magnet. The scene, physics and look are the
// TOGETHER-Science teammates' (branch `pitch-video`, commit 6edd4a8, MagnetLab page); the board input is
// this app's `distance`, `tilt` and `button` props.
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../design/media';
import { useProp } from '../../props';
import { useBoard } from '../_handson/board/useBoard';
import type { ExperienceProps } from '../registry';
import '../_friend3d/lab.css';
import { magnets3dFeedback } from './feedback';
import { MAX_GAP } from './physics';
import { type Point, drawPlot } from './plot';
import { MagnetScene, type Telemetry } from './scene';
import { Sound } from './sound';

const rad = (deg: number) => (deg * Math.PI) / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// What the page shows by itself when nobody is touching anything: together, apart, flip, push, apart, flip back.
function tour(t: number): { gap: number; turn: number } {
  const s = t % 18;
  const ease = (x: number) => x * x * (3 - 2 * x);
  const seg = (a: number, b: number) => ease(clamp((s - a) / (b - a), 0, 1));
  if (s < 6) return { gap: 0.17 - 0.17 * seg(0.5, 5), turn: 0 };
  if (s < 8) return { gap: 0.17 * seg(6, 7.6), turn: 0 };
  if (s < 9.5) return { gap: 0.17, turn: Math.PI * seg(8, 9.3) };
  if (s < 14.5) return { gap: 0.17 - 0.16 * seg(9.5, 13.5), turn: Math.PI };
  if (s < 16.5) return { gap: 0.01 + 0.16 * seg(14.5, 16), turn: Math.PI };
  return { gap: 0.17, turn: Math.PI * (1 + seg(16.5, 17.8)) };
}

export default function Experience({ running }: ExperienceProps) {
  // Nothing heavy (WebGL, the model, the physics) is made before the first Start.
  const [started, setStarted] = useState(running);
  useEffect(() => {
    if (running) setStarted(true);
  }, [running]);
  return started ? <Stage running={running} /> : <div className="f3d" />;
}

function Stage({ running }: ExperienceProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const plot = useRef<HTMLCanvasElement>(null);
  // The gap from the distance sensor, the turn from the board's tilt (face-up to face-down is half a turn),
  // and the board's button flips the magnet. Without them a drag, the wheel or the keys do it.
  const dist = useProp('distance', { min: 0, max: MAX_GAP * 1000, initial: 0.14 / MAX_GAP });
  const turn = useProp('tilt', { min: 0, max: 180 });
  const button = useProp('button');
  const inputs = useRef({ dist, turn, button });
  inputs.current = { dist, turn, button };
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [sound, setSound] = useState(false);
  const scene = useRef<MagnetScene | null>(null);
  // values the animation loop reads every frame
  const hand = useRef({ gap: 0.14, turn: 0, flip: 0, touched: -1e9, t0: performance.now(), btnWas: false });
  const audio = useRef<Sound | null>(null);
  const history = useRef<Point[]>([]);
  const latest = useRef<Telemetry | null>(null);
  // The board shows the force too: lights, hum, buzz and the clink (see feedback.ts).
  const { show, off } = useBoard();

  useEffect(() => {
    const sc = new MagnetScene(canvas.current!, (t) => {
      latest.current = t;
      const h = hand.current;
      const now = performance.now();
      const w = sc.world;
      const { dist: d, turn: tn, button: b } = inputs.current;
      const dr = d.read();
      const tr = tn.read();
      if (dr.source !== 'touch') h.gap = clamp(dr.value / 1000, 0, MAX_GAP);
      if (tr.source !== 'touch') h.turn = rad(tr.value);
      const down = b.read().value > 0.5;
      if (down && !h.btnWas) h.flip += Math.PI;
      h.btnWas = down;
      if (dr.source === 'touch' && tr.source === 'touch' && !reducedRef.current && now - h.touched > 6000) {
        const s = tour((now - h.t0) / 1000);
        h.gap = s.gap;
        h.turn = s.turn;
      }
      // ease towards the reading so sensor noise does not shake the picture
      w.handGap += (h.gap - w.handGap) * 0.2;
      const target = h.turn + h.flip;
      const delta = Math.atan2(Math.sin(target - w.handTh[1]!), Math.cos(target - w.handTh[1]!));
      w.handTh[1]! += delta * 0.2;
      audio.current?.set(t.force);
      show(magnets3dFeedback({ gap: t.gap, force: t.force, touching: t.touching, clack: w.clack }));
      const pts = history.current;
      const prev = pts[pts.length - 1];
      const f = Math.abs(t.force);
      if (!prev || Math.abs(prev.gap - t.gap) > 0.0008 || Math.abs(prev.f - f) > 0.4) {
        pts.push({ gap: t.gap, f, pull: t.force < 0 });
        if (pts.length > 600) pts.shift();
      }
    });
    sc.onClack = (s) => audio.current?.clack(s);
    sc.calm = reducedRef.current;
    scene.current = sc;

    // Drag sideways to move, up or down to turn, F to flip.
    const el = canvas.current!;
    const touch = () => (hand.current.touched = performance.now());
    let drag: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
      touch();
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const h = hand.current;
      h.gap = clamp(h.gap + ((e.clientX - drag.x) / el.clientWidth) * 0.42, 0, MAX_GAP);
      h.turn += ((e.clientY - drag.y) / el.clientHeight) * 4;
      drag = { x: e.clientX, y: e.clientY };
      touch();
    };
    const up = () => (drag = null);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      hand.current.turn += e.deltaY * 0.004;
      touch();
    };
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const h = hand.current;
      if (e.key === 'f' || e.key === 'F' || e.key === ' ') h.flip += Math.PI;
      else if (e.key === 'ArrowLeft') h.gap = clamp(h.gap - 0.006, 0, MAX_GAP);
      else if (e.key === 'ArrowRight') h.gap = clamp(h.gap + 0.006, 0, MAX_GAP);
      else if (e.key === 'ArrowUp') h.turn += 0.12;
      else if (e.key === 'ArrowDown') h.turn -= 0.12;
      else return;
      e.preventDefault();
      touch();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
      sc.dispose();
      scene.current = null;
      audio.current?.close();
      audio.current = null;
    };
  }, []);

  useEffect(() => {
    if (scene.current) scene.current.calm = reduced;
  }, [reduced]);

  // The loop, the numbers and the sound run only while the experiment does.
  useEffect(() => {
    scene.current?.run(running);
    if (!running) {
      audio.current?.set(0);
      off();
      return;
    }
    const id = setInterval(() => {
      if (!latest.current) return;
      setTel(latest.current);
      if (plot.current) drawPlot(plot.current, history.current, latest.current);
    }, 90);
    return () => clearInterval(id);
  }, [running, off]);

  const toggleSound = () => {
    if (audio.current) {
      audio.current.close();
      audio.current = null;
    } else audio.current = new Sound();
    setSound(!sound);
  };

  const touchDriven = dist.source === 'touch' && turn.source === 'touch';
  const F = tel ? Math.abs(tel.force) : 0;
  const mode = !tel || F < 0.02 ? 'idle' : tel.force < 0 ? 'pull' : 'push';
  const word = mode === 'idle' ? 'Too far to feel' : tel!.touching && mode === 'pull' ? 'Attached' : mode === 'pull' ? 'Pulling together' : 'Pushing apart';
  const fmtF = F >= 10 ? F.toFixed(0) : F >= 1 ? F.toFixed(1) : F.toFixed(2);
  const mT = tel ? tel.field * 1000 : 0;

  return (
    <div className={`f3d ${mode}`}>
      <canvas ref={canvas} className="f3d-canvas" role="img" aria-label="Two bar magnets with their magnetic field" />

      <button type="button" className="f3d-btn" onClick={toggleSound} aria-pressed={sound}>
        Sound {sound ? 'on' : 'off'}
      </button>

      <div className="f3d-state">
        <div className="f3d-word">{word}</div>
        <div className="f3d-force mono">
          {fmtF}
          <span>N</span>
        </div>
        <dl className="f3d-read mono">
          <div>
            <dt>Gap</dt>
            <dd>{tel ? (tel.gap * 1000).toFixed(0) : '–'} mm</dd>
          </div>
          <div>
            <dt>Turn</dt>
            <dd>{tel ? Math.round(((((tel.angle + 180) % 360) + 360) % 360) - 180) : '–'}°</dd>
          </div>
          <div>
            <dt>Field between</dt>
            <dd>{mT >= 10 ? mT.toFixed(0) : mT.toFixed(1)} mT</dd>
          </div>
        </dl>
      </div>

      <figure className="f3d-plot">
        <figcaption className="mono">Force (N) against gap (cm)</figcaption>
        <canvas ref={plot} aria-hidden="true" />
        <div className="f3d-legend mono">
          <span className="pull">Pull</span>
          <span className="push">Push</span>
        </div>
      </figure>

      {touchDriven && <p className="f3d-hint mono">Drag sideways: move · Drag up or down: turn · F: flip</p>}
    </div>
  );
}
