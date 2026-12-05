import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useProp } from '../../props';
import { Readouts, writeReadout } from '../_forces/readout';
import { useBoard } from '../_handson/board/useBoard';
import { driftOf, floorsFromDistance, freqFromKnob, quakeFeedback } from './feedback';
import './earthquake.css';
import {
  FLOORS_MAX,
  FLOORS_MIN,
  FREQ_MAX,
  FREQ_MIN,
  PGA_MAX,
  STOREY_M,
  clamp,
  makeCracks,
  makeTower,
  naturalFreq,
  pgaOf,
  setFloors,
  stepTower,
  type Crack,
} from './model';
import {
  addDust,
  drawBackdrop,
  drawDust,
  drawFoundation,
  drawTower,
  layoutFor,
  scaleFor,
  stepDust,
  type Dust,
} from './scene';

const ROWS = [
  { id: 'pga', label: 'Ground', unit: 'g' },
  { id: 'freq', label: 'Rhythm', unit: 'Hz' },
  { id: 'nat', label: 'Natural', unit: 'Hz' },
  { id: 'sway', label: 'Roof sway', unit: 'mm' },
];

/** The shaking-frequency slider is logarithmic so the slow rhythms of tall towers get room. */
const STEPS = 1000;
const freqFromStep = (v: number) => FREQ_MIN * Math.pow(FREQ_MAX / FREQ_MIN, v / STEPS);
const stepFromFreq = (f: number) => Math.round((STEPS * Math.log(f / FREQ_MIN)) / Math.log(FREQ_MAX / FREQ_MIN));

const INITIAL_FLOORS = 10;
const INITIAL_FREQ = 1.2;

interface Sim {
  tower: ReturnType<typeof makeTower>;
  cracks: Crack[];
  freq: number;
  dust: Dust[];
  scale: number;
  shownCracks: number;
  hist: number[];
  histPeak: number;
  histAge: number;
  btnWas: boolean;
  floorsSet: number;
  alarmed: number;
}

export default function Experience({ running }: ExperienceProps) {
  const shake = useProp('shake');
  const shakeRef = useRef(shake);
  shakeRef.current = shake;
  const knob = useProp('knob', { steps: 16 });
  const knobRef = useRef(knob);
  knobRef.current = knob;
  const button = useProp('button');
  const buttonRef = useRef(button);
  buttonRef.current = button;
  const hand = useProp('distance');
  const handRef = useRef(hand);
  handRef.current = hand;
  const board = useBoard();
  const boardRef = useRef(board);
  boardRef.current = board;
  const sim = useRef<Sim>({
    tower: makeTower(INITIAL_FLOORS),
    cracks: makeCracks(INITIAL_FLOORS),
    freq: INITIAL_FREQ,
    dust: [],
    scale: 0,
    shownCracks: 0,
    hist: [0, 0, 0],
    histPeak: 0,
    histAge: 0,
    btnWas: false,
    floorsSet: INITIAL_FLOORS,
    alarmed: 0,
  }).current;
  const panel = useRef<HTMLDListElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const clear = useRef({ key: '', y: 0 });
  const [floors, setFloorsUi] = useState(INITIAL_FLOORS);
  const [freqStep, setFreqStep] = useState(stepFromFreq(INITIAL_FREQ));
  const [isolated, setIsolated] = useState(false);
  const [strength, setStrength] = useState(0);

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, dpr, reduced } = f;
      const d = Math.min(f.dt, 0.033);
      const t = sim.tower;
      // Where the control panel starts, measured once per canvas size.
      const sizeKey = `${w}x${h}`;
      if (clear.current.key !== sizeKey) {
        const pr = controls.current?.getBoundingClientRect();
        const y = pr && pr.height > 0 ? pr.top - ctx.canvas.getBoundingClientRect().top : h;
        clear.current = { key: sizeKey, y: Math.round(y) };
      }
      const L = layoutFor(w, h, clear.current.y);

      // ---- board controls: knob = rhythm, button 1 = base isolation, hand height = storeys ------------------------
      const kn = knobRef.current.read();
      if (kn.source === 'kit') {
        const fq = freqFromKnob(kn.normalized, stepFromFreq(INITIAL_FREQ), STEPS);
        if (Math.abs(fq - sim.freq) > 1e-6) {
          sim.freq = fq;
          setFreqStep(stepFromFreq(fq));
        }
      }
      const down = buttonRef.current.read().value > 0.5;
      if (down && !sim.btnWas) {
        t.isolated = !t.isolated;
        setIsolated(t.isolated);
      }
      sim.btnWas = down;
      const hd = handRef.current.read();
      if (hd.source === 'kit' && hd.ready) {
        const fl = floorsFromDistance(hd.normalized, sim.floorsSet);
        if (fl !== sim.floorsSet) {
          sim.floorsSet = fl;
          setFloorsUi(fl);
          setFloors(t, fl);
          sim.cracks = makeCracks(t.floors);
          sim.shownCracks = 0;
        }
      }

      // ---- physics -----------------------------------------------------------------------------------------
      const n = clamp(shakeRef.current.read().normalized, 0, 1);
      const pga = pgaOf(n);
      stepTower(t, d, pga, sim.freq);

      // ---- pose --------------------------------------------------------------------------------------------
      const H = t.floors * STOREY_M;
      const target = scaleFor(L, H);
      sim.scale = sim.scale === 0 || d === 0 || reduced ? target : sim.scale + (target - sim.scale) * Math.min(1, d * 6);
      const s = sim.scale;
      // Motion is drawn five times life size so small sways stay visible; true values are in the readout.
      const vis = reduced ? 1 : 5;
      const ground = clamp(t.xg * vis * s, -L.margin, L.margin);
      const base = t.isolated ? clamp((t.xg + t.xb) * vis * s, -L.margin, L.margin) : ground;
      const roof = clamp(t.xs * vis * s, -0.14 * H * s, 0.14 * H * s);
      const pose = { floors: t.floors, s, base, ground, roof, isolated: t.isolated, shear: base - ground, damage: t.damage, cracks: sim.cracks };

      // ---- dust --------------------------------------------------------------------------------------------
      if (d > 0 && !reduced) {
        const half = 12 * s;
        if (pga > 0.15 && Math.random() < d * 30 * (pga - 0.1)) {
          addDust(sim.dust, L.cx + ground + (Math.random() - 0.5) * L.w * 0.9, L.gy, 6 + pga * 18);
        }
        let shown = 0;
        for (const c of sim.cracks) if (c.at <= t.damage) shown++;
        for (let i = sim.shownCracks; i < shown; i++) {
          const c = sim.cracks[i]!;
          const z = (c.storey + 0.5) * STOREY_M;
          for (let k = 0; k < 3; k++) addDust(sim.dust, L.cx + base + (c.pts[0]! * 2 - 1) * half, L.gy - z * s, 5 + s * 0.6);
        }
        sim.shownCracks = shown;
        stepDust(sim.dust, d);
      } else if (reduced) {
        sim.dust.length = 0;
      }

      // ---- board feedback -----------------------------------------------------------------------------------
      if (running && d > 0) {
        const n01 = pga / PGA_MAX;
        sim.histPeak = Math.max(sim.histPeak, n01);
        sim.histAge += d;
        if (sim.histAge >= 0.18) {
          sim.hist = [sim.hist[1]!, sim.hist[2]!, sim.histPeak];
          sim.histPeak = 0;
          sim.histAge = 0;
        }
        let shownNow = 0;
        for (const c of sim.cracks) if (c.at <= t.damage) shownNow++;
        boardRef.current.show(
          quakeFeedback({
            pga,
            history: sim.hist,
            freq: sim.freq,
            floors: t.floors,
            isolated: t.isolated,
            drift: driftOf(t),
            damage: t.damage,
            newCracks: Math.max(0, shownNow - sim.alarmed),
          }),
        );
        sim.alarmed = shownNow;
      }

      // ---- draw --------------------------------------------------------------------------------------------
      drawBackdrop(ctx, L, dpr, ground);
      drawFoundation(ctx, L, pose);
      drawTower(ctx, L, pose);
      drawDust(ctx, sim.dust);

      writeReadout(
        panel.current,
        {
          pga: pga.toFixed(2),
          freq: sim.freq.toFixed(2),
          nat: naturalFreq(t.floors).toFixed(2),
          sway: (t.swayPeak * 1000).toFixed(t.swayPeak < 0.01 ? 1 : 0),
        },
        f.dt === 0,
      );
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

  const freq = freqFromStep(freqStep);

  return (
    <div className="eq-stage">
      <canvas
        ref={ref}
        role="img"
        aria-label={`A ${floors} storey concrete tower on layered ground${isolated ? ', standing on rubber base isolators' : ''}`}
      />
      <Readouts rows={ROWS} panel={panel} tone="light" />
      <div className="eq-panel" ref={controls}>
        {shake.source === 'touch' ? (
          <label className="eq-ctl">
            <span>Shake</span>
            <input
              type="range"
              min={0}
              max={100}
              value={strength}
              onChange={(e) => {
                const v = Number(e.target.value);
                setStrength(v);
                shake.setTouch(v / 100);
                invalidate();
              }}
            />
          </label>
        ) : null}
        <label className="eq-ctl">
          <span>Rhythm</span>
          <input
            type="range"
            min={0}
            max={STEPS}
            value={freqStep}
            aria-valuetext={`${freq.toFixed(2)} hertz`}
            onChange={(e) => {
              const v = Number(e.target.value);
              setFreqStep(v);
              sim.freq = freqFromStep(v);
              invalidate();
            }}
          />
        </label>
        <label className="eq-ctl">
          <span>Floors</span>
          <input
            type="range"
            min={FLOORS_MIN}
            max={FLOORS_MAX}
            value={floors}
            onChange={(e) => {
              const v = Number(e.target.value);
              setFloorsUi(v);
              setFloors(sim.tower, v);
              sim.cracks = makeCracks(sim.tower.floors);
              sim.shownCracks = 0;
              invalidate();
            }}
          />
          <output>{floors}</output>
        </label>
        <button
          type="button"
          className="eq-toggle"
          aria-pressed={isolated}
          onClick={() => {
            sim.tower.isolated = !sim.tower.isolated;
            setIsolated(sim.tower.isolated);
            invalidate();
          }}
        >
          <span className="eq-toggle__sw" aria-hidden="true" />
          Base isolation
        </button>
      </div>
    </div>
  );
}
