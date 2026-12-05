import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useProp } from '../../props';
import { Readouts, writeReadout } from '../_forces/readout';
import { useBoard } from '../_handson/board/useBoard';
import '../_forces/forces.css';
import './melt-and-boil.css';
import {
  PLATE_MAX,
  PLATE_MIN,
  STATE_LABEL,
  T_ROOM,
  Trace,
  addIce,
  boilStrength,
  clamp,
  newSample,
  normalizedFromPlate,
  nucleation,
  phaseOf,
  plateFromKnob,
  plateFromSensor,
  stateOf,
  step,
  tempOf,
  type Phase,
  type Sample,
} from './model';
import { PHASE_HZ, meltFeedback } from './feedback';
import { Effects, buildLayers, drawFrame, layout, type Layers, type Layout } from './scene';

const ROWS = [
  { id: 'temp', label: 'Water', unit: '°C' },
  { id: 'state', label: 'State' },
  { id: 'flow', label: 'Heat flow', unit: 'W' },
];

interface Sim {
  s: Sample;
  fx: Effects;
  trace: Trace;
  lastPush: number;
  L: Layout | null;
  layers: Layers | null;
  /** Board: the phase last shown (for the beep at a change), the buttons last frame, a beep waiting to play. */
  phase: Phase | undefined;
  down: [boolean, boolean];
  event: { f: number; ms: number } | undefined;
}
const makeSim = (): Sim => ({
  s: newSample(),
  fx: new Effects(),
  trace: new Trace(360),
  lastPush: -99,
  L: null,
  layers: null,
  phase: undefined,
  down: [false, false],
  event: undefined,
});
/** The beeps of the two buttons: new ice (low), a cube dropped in (a high plink), a full beaker (refused, lowest). */
const NEW_ICE_BEEP = { f: PHASE_HZ.solid, ms: 90 };
const CUBE_BEEP = { f: PHASE_HZ.boiling * 2, ms: 50 };
const FULL_BEEP = { f: PHASE_HZ.solid / 2, ms: 200 };

export default function Experience({ running }: ExperienceProps) {
  // On the board: the knob is the plate's heater (and chiller), tilting stirs, button 1 brings a new block of ice and
  // button 2 drops in an ice cube; the lights, speaker, knob ring and screen carry the water's state. A kit
  // thermometer, when there is one, still drives the plate by a warm hand as before.
  const prop = useProp('temperature');
  const propRef = useRef(prop);
  propRef.current = prop;
  const knob = useProp('knob');
  const tilt = useProp('tilt');
  const button = useProp('button');
  const button2 = useProp('button2');
  const board = useBoard();
  const live = useRef({ knob, tilt, button, button2, board, running });
  live.current = { knob, tilt, button, button2, board, running };
  const sim = useRef<Sim>(makeSim()).current;
  const setRef = useRef(T_ROOM);
  const [setpoint, setSetpoint] = useState(T_ROOM);
  const panel = useRef<HTMLDListElement>(null);
  const drag = useRef({ y0: 0, base: 0 });
  const kit = prop.source === 'kit' && prop.ready;
  const knobKit = !kit && knob.source === 'kit' && knob.ready;

  const change = (c: number) => {
    const v = Math.round(clamp(c, PLATE_MIN, PLATE_MAX));
    setRef.current = v;
    setSetpoint(v);
    propRef.current.setTouch(normalizedFromPlate(v));
  };

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, dt, time, reduced, dpr } = f;
      const p = propRef.current.read();
      const io = live.current;
      const sensor = p.source === 'kit' && p.ready;
      const k = io.knob.read();
      const onKnob = !sensor && k.source === 'kit' && k.ready;
      const target = sensor ? plateFromSensor(p.value) : onKnob ? plateFromKnob(k.normalized) : setRef.current;
      const tl = io.tilt.read();
      const stir = tl.source !== 'touch' && tl.ready ? tl.normalized : 0;
      if (running) {
        const b1 = io.button.read().normalized > 0.5;
        const b2 = io.button2.read().normalized > 0.5;
        if (b1 && !sim.down[0]) newIce();
        if (b2 && !sim.down[1]) dropCube();
        sim.down = [b1, b2];
      }
      if (running && dt > 0) {
        step(sim.s, target, dt, stir);
        if (sim.s.clock - sim.lastPush >= 2) {
          sim.lastPush = sim.s.clock;
          sim.trace.push(sim.s.clock, tempOf(sim.s.h));
        }
        sim.fx.step(sim.s, dt, time, reduced);
      }
      if (sim.trace.n === 0) sim.trace.push(sim.s.clock, tempOf(sim.s.h));

      const small = w < 560;
      const key = `${w}x${h}@${dpr}`;
      if (!sim.layers || sim.layers.key !== key) {
        sim.L = layout(w, h, { chart: true, top: small ? 150 : 70, bottom: small ? 92 : 84 });
        sim.layers = buildLayers(sim.L, dpr, key);
      }
      drawFrame(ctx, sim.L!, sim.layers, { s: sim.s, fx: sim.fx, trace: sim.trace, setpoint: target, time, reduced });

      const T = tempOf(sim.s.h);
      const state = stateOf(sim.s);
      if (running) {
        io.board.show(
          meltFeedback({
            s: sim.s,
            state,
            lastPhase: sim.phase,
            setpoint: target,
            stir,
            bubbles: Math.max(boilStrength(sim.s), nucleation(sim.s)),
            time,
            rand: Math.random(),
            event: sim.event,
          }),
        );
        sim.phase = phaseOf(state);
        sim.event = undefined;
      }
      const flow = Math.round(sim.s.flow);
      writeReadout(
        panel.current,
        {
          temp: (Math.abs(T) < 0.05 ? 0 : T).toFixed(1),
          state: STATE_LABEL[state],
          flow: `${flow > 0 ? '+' : flow < 0 ? '−' : ''}${Math.abs(flow)}`,
        },
        dt === 0,
      );
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  usePointerDrag(ref, {
    onDown(_x, y) {
      if (kit || knobKit) return false;
      drag.current = { y0: y, base: setRef.current };
      return true;
    },
    onMove(_x, y) {
      const span = sim.L ? Math.max(260, sim.L.h * 0.6) : 360;
      change(drag.current.base - ((y - drag.current.y0) / span) * (PLATE_MAX - PLATE_MIN));
      invalidate();
    },
  });

  function newIce() {
    sim.s = newSample();
    sim.trace.clear();
    sim.lastPush = -99;
    sim.fx.reset();
    sim.phase = undefined;
    sim.event = NEW_ICE_BEEP;
  }
  function dropCube() {
    sim.event = addIce(sim.s) ? CUBE_BEEP : FULL_BEEP;
  }
  const reset = () => {
    newIce();
    change(T_ROOM);
    invalidate();
  };
  const cube = () => {
    dropCube();
    invalidate();
  };
  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

  return (
    <div className="fx-stage mb-stage">
      <canvas ref={ref} role="img" aria-label="Beaker of ice and water on a temperature-controlled plate, with a thermometer and a temperature trace" />
      <Readouts rows={ROWS} panel={panel} tone="light" />
      <div className="mb-controls">
        <label className="mb-plate">
          <span className="mb-plate__label">Plate</span>
          <input
            type="range"
            min={PLATE_MIN}
            max={PLATE_MAX}
            step={1}
            value={setpoint}
            disabled={kit || knobKit}
            onChange={(e) => {
              change(Number(e.target.value));
              invalidate();
            }}
            aria-valuetext={`${setpoint} degrees Celsius`}
          />
          <output className="mb-plate__value">{kit ? 'Sensor' : knobKit ? 'Knob' : `${setpoint}°C`}</output>
        </label>
        <button type="button" className="mb-reset" onClick={reset}>
          New ice
        </button>
        <button type="button" className="mb-reset" onClick={cube}>
          Ice cube
        </button>
      </div>
    </div>
  );
}
