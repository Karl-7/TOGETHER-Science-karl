import { useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useProp } from '../../props';
import { Readouts, writeReadout } from '../_forces/readout';
import '../_forces/forces.css';
import './melt-and-boil.css';
import {
  PLATE_MAX,
  PLATE_MIN,
  STATE_LABEL,
  T_ROOM,
  Trace,
  clamp,
  newSample,
  normalizedFromPlate,
  plateFromSensor,
  stateOf,
  step,
  tempOf,
  type Sample,
} from './model';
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
}
const makeSim = (): Sim => ({ s: newSample(), fx: new Effects(), trace: new Trace(360), lastPush: -99, L: null, layers: null });

export default function Experience({ running }: ExperienceProps) {
  const prop = useProp('temperature');
  const propRef = useRef(prop);
  propRef.current = prop;
  const sim = useRef<Sim>(makeSim()).current;
  const setRef = useRef(T_ROOM);
  const [setpoint, setSetpoint] = useState(T_ROOM);
  const panel = useRef<HTMLDListElement>(null);
  const drag = useRef({ y0: 0, base: 0 });
  const kit = prop.source === 'kit' && prop.ready;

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
      const sensor = p.source === 'kit' && p.ready;
      const target = sensor ? plateFromSensor(p.value) : setRef.current;
      if (running && dt > 0) {
        step(sim.s, target, dt);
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
      const flow = Math.round(sim.s.flow);
      writeReadout(
        panel.current,
        {
          temp: (Math.abs(T) < 0.05 ? 0 : T).toFixed(1),
          state: STATE_LABEL[stateOf(sim.s)],
          flow: `${flow > 0 ? '+' : flow < 0 ? '−' : ''}${Math.abs(flow)}`,
        },
        dt === 0,
      );
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  usePointerDrag(ref, {
    onDown(_x, y) {
      if (kit) return false;
      drag.current = { y0: y, base: setRef.current };
      return true;
    },
    onMove(_x, y) {
      const span = sim.L ? Math.max(260, sim.L.h * 0.6) : 360;
      change(drag.current.base - ((y - drag.current.y0) / span) * (PLATE_MAX - PLATE_MIN));
      invalidate();
    },
  });

  const reset = () => {
    sim.s = newSample();
    sim.trace.clear();
    sim.lastPush = -99;
    sim.fx.reset();
    change(T_ROOM);
    invalidate();
  };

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
            disabled={kit}
            onChange={(e) => {
              change(Number(e.target.value));
              invalidate();
            }}
            aria-valuetext={`${setpoint} degrees Celsius`}
          />
          <output className="mb-plate__value">{kit ? 'Sensor' : `${setpoint}°C`}</output>
        </label>
        <button type="button" className="mb-reset" onClick={reset}>
          New ice
        </button>
      </div>
    </div>
  );
}
