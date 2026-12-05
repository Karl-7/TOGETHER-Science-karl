import { useCallback, useEffect, useRef, useState } from 'react';
import { useProp } from '../../props';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import type { ExperienceProps } from '../registry';
import { drawDragCue } from '../_forces/cue';
import { useBoard } from '../_handson/board/useBoard';
import { liquidFromKnob, pourFeedback, rowColors, thirdsOf } from './feedback';
import { Readouts, writeReadout } from '../_forces/readout';
import '../_air/air.css';
import './careful-pour.css';
import { LIQUIDS, createState, flowFor, liquidAt, mixedness, step, type PourState } from './model';
import {
  Motes,
  drawColumn,
  drawJug,
  drawLayer,
  drawStream,
  kickWaves,
  levelY,
  makeGeo,
  makeLayers,
  makeWaves,
  paintBack,
  paintFront,
  rgba,
  stepWaves,
  streamPath,
  surfaceAt,
  type Geo,
} from './scene';

const ROWS = [
  { id: 'vol', label: 'Volume', unit: 'mL' },
  { id: 'rate', label: 'Pour rate', unit: 'mL/s' },
  { id: 'mix', label: 'Mixed', unit: '%' },
];

interface World {
  s: PourState;
  waves: ReturnType<typeof makeWaves>;
  motes: Motes;
  angle: number;
  shown: number;
  touched: boolean;
  thirds: number;
}
const newWorld = (): World => ({ s: createState(), waves: makeWaves(), motes: new Motes(), angle: 0.42, shown: 0, touched: false, thirds: 0 });

const small = () => typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600;

export default function Experience({ running }: ExperienceProps) {
  const prop = useProp('pourRate');
  const propRef = useRef(prop);
  propRef.current = prop;
  const knob = useProp('knob', { steps: 6 });
  const knobRef = useRef(knob);
  knobRef.current = knob;
  const button = useProp('button');
  const buttonRef = useRef(button);
  buttonRef.current = button;
  const btnWas = useRef(false);
  const board = useBoard();
  const boardRef = useRef(board);
  boardRef.current = board;
  const [liquid, setLiquid] = useState(1);
  const liquidRef = useRef(liquid);
  liquidRef.current = liquid;
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  const world = useRef<World>(newWorld());
  const layers = useRef(makeLayers()).current;
  const shade = useRef<{ c: HTMLCanvasElement | null; key: string }>({ c: null, key: '' }).current;
  const geo = useRef<Geo | null>(null);
  const panel = useRef<HTMLDListElement>(null);
  const drag = useRef({ on: false, y0: -1 });
  const pts = useRef<number[]>([]).current;

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, dt, time, reduced, dpr } = f;
      const portrait = h > w * 1.1;
      let g = geo.current;
      if (!g || g.w !== w || g.h !== h) g = geo.current = makeGeo(w, h, w < 520 ? 92 : 96, portrait ? 150 : 16);
      const W = world.current;
      const s = W.s;
      // Board controls: the knob picks the liquid, button 1 empties the beaker.
      const kn = knobRef.current.read();
      if (kn.source === 'kit') {
        const want = liquidFromKnob(kn.normalized, 6);
        if (want !== liquidRef.current) {
          liquidRef.current = want;
          setLiquid(want);
        }
      }
      const down = buttonRef.current.read().value > 0.5;
      if (down && !btnWas.current) resetRef.current();
      btnWas.current = down;
      const idx = liquidRef.current;
      const L = liquidAt(idx);
      const rate = running ? Math.max(0, Math.min(1, propRef.current.read().normalized)) : 0;
      const d = Math.min(dt, 0.04);

      // ---- physics -------------------------------------------------------------------------------------------
      let flow = 0;
      let turb = 0;
      if (d > 0) {
        const info = step(s, idx, rate, d);
        flow = info.flow;
        turb = info.turbulence;
        if (info.full !== fullRef.current) {
          fullRef.current = info.full;
          setFull(info.full);
        }
      }
      if (running && d > 0) {
        const third = thirdsOf(s.volume);
        boardRef.current.show(
          pourFeedback({
            volume: s.volume,
            rows: rowColors(s),
            flow,
            turbulence: turb,
            liquid: L,
            crossed: Math.max(0, third - W.thirds),
            full: fullRef.current,
            flowMax: flowFor(1, L),
          }),
        );
        W.thirds = third;
      }
      const target = rate > 0.02 ? 0.6 + rate * 0.95 : 0.42;
      W.angle += (target - W.angle) * (reduced ? 1 : 1 - Math.exp(-d * 10));
      if (rate > 0.05) W.touched = true;

      const sy = levelY(g, s.volume);
      const landY = s.volume > 0.5 ? sy : g.botY + g.ry * 0.4;
      const landX = flow > 0 ? streamPath(g, flow, landY, pts) : g.lipX;
      if (flow > 0 && !reduced) {
        const u = (landX - g.iL) / g.iw;
        kickWaves(W.waves, u, -(0.6 + turb * 9) * Math.sqrt(flow) * g.u * (L.id === 'honey' ? 0.3 : 1) * (Math.sin(time * 37) > 0 ? 1 : 0.4));
      }
      if (!reduced) stepWaves(W.waves, d, L.id === 'honey' && s.volume > 0 ? 9 : 4.5);
      else {
        W.waves.h.fill(0);
        W.waves.v.fill(0);
      }
      W.motes.update(g, s, reduced ? 0 : d, landX, turb, flow, small());

      // ---- paint ---------------------------------------------------------------------------------------------
      drawLayer(ctx, layers.back, g, dpr, paintBack);
      drawColumn(ctx, g, s, W.waves, shade, dpr);
      if (W.motes.busy) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(g.iL, surfaceAt(g, s, W.waves, 0.5), g.iw, g.botY - sy + g.ry);
        ctx.clip();
        W.motes.draw(ctx);
        ctx.restore();
      }
      drawStream(ctx, g, L, flow, turb, landY, time, reduced);
      drawLayer(ctx, layers.front, g, dpr, paintFront);
      drawJug(ctx, g, W.angle, L, flow > 0);

      if (!W.touched && running && propRef.current.read().source !== 'kit') {
        drawDragCue(ctx, g.lipX + g.jw * 0.9, g.lipY + g.jh * 0.2, 0, 1, reduced ? 0 : time, 0.75, true);
      }

      // Show the pour rate a touch smoothed so the digits are readable.
      W.shown += (flow - W.shown) * Math.min(1, d * 8);
      if (flow === 0 && W.shown < 0.05) W.shown = 0;
      writeReadout(
        panel.current,
        {
          vol: s.volume.toFixed(0),
          rate: W.shown < 0.05 ? '0.0' : W.shown < 10 ? W.shown.toFixed(1) : W.shown.toFixed(0),
          mix: (mixedness(s) * 100).toFixed(0),
        },
        dt === 0,
      );
    },
    { running, maxDpr: small() ? 1.5 : 2 },
  );

  const reset = useCallback(() => {
    world.current = newWorld();
    world.current.touched = true;
    fullRef.current = false;
    setFull(false);
    propRef.current.setTouch(0);
    invalidate();
  }, [invalidate]);

  const resetRef = useRef(reset);
  resetRef.current = reset;

  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

  useEffect(() => {
    if (!running) propRef.current.setTouch(0);
  }, [running]);

  usePointerDrag(ref, {
    onDown() {
      if (!running) return false;
      drag.current = { on: true, y0: -1 };
      return true;
    },
    onMove(_x, y) {
      const dr = drag.current;
      if (!dr.on) return;
      if (dr.y0 < 0) dr.y0 = y;
      const h = geo.current?.h ?? 600;
      propRef.current.setTouch(Math.max(0, Math.min(1, (y - dr.y0) / (h * 0.3))));
    },
    onUp() {
      drag.current.on = false;
      propRef.current.setTouch(0);
    },
  });

  return (
    <div className="air-stage cp-stage">
      <canvas ref={ref} role="img" aria-label="A lab beaker being filled from a pouring beaker" />
      <Readouts rows={ROWS} panel={panel} tone="light" />
      <input
        className="sr-only"
        type="range"
        min={0}
        max={100}
        defaultValue={0}
        aria-label="Pour rate"
        onChange={(e) => prop.setTouch(Number(e.target.value) / 100)}
      />
      <div className="air-bar">
        {full && <div className="air-hint">Beaker full</div>}
        <div className="air-row">
          <div className="cp-liquids" role="group" aria-label="Liquid">
            {LIQUIDS.map((l, i) => (
              <button key={l.id} type="button" className="air-chip cp-chip" aria-pressed={liquid === i} onClick={() => setLiquid(i)}>
                <i style={{ background: rgba(l.color, Math.max(0.75, l.opacity)) }} aria-hidden="true" />
                {l.name}
              </button>
            ))}
          </div>
          <button type="button" className="air-icon" aria-label="Reset" onClick={reset}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
