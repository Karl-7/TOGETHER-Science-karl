// Looping mini version of the bench for course cards: honey, water and oil are poured gently and settle into layers.
import { useRef } from 'react';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { createState, liquidAt, step, type PourState } from './model';
import { drawColumn, drawJug, drawLayer, drawStream, levelY, makeGeo, makeLayers, makeWaves, paintBack, paintFront, type Geo } from './scene';

// Liquid, pour rate and seconds for each part of the loop.
const SCRIPT: [number, number, number][] = [
  [0, 0.55, 3.2],
  [1, 0.3, 2.6],
  [2, 0.3, 2.6],
  [2, 0, 2.2],
];

export default function Card({ playing }: { playing: boolean }) {
  const st = useRef<{ s: PourState; t: number; angle: number; g: Geo | null }>({ s: createState(), t: 0, angle: 0.42, g: null });
  const layers = useRef(makeLayers()).current;
  const shade = useRef<{ c: HTMLCanvasElement | null; key: string }>({ c: null, key: '' }).current;
  const waves = useRef(makeWaves()).current;
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, dt, time, dpr, reduced }: CanvasFrame) => {
      const c = st.current;
      if (!c.g || c.g.w !== w || c.g.h !== h) c.g = makeGeo(w, h, h * 0.08, h * 0.04);
      const g = c.g;
      let idx = 2;
      let rate = 0;
      if (reduced) {
        if (c.s.volume === 0) for (const [i, r, sec] of SCRIPT) for (let k = 0; k < sec * 60; k++) step(c.s, i, r * 0.9, 1 / 60);
      } else if (dt > 0) {
        // Time runs a little fast so the loop stays short.
        const d = Math.min(dt, 0.04) * 2.4;
        c.t += d;
        let acc = 0;
        let done = true;
        for (const [i, r, sec] of SCRIPT) {
          if (c.t < acc + sec) {
            idx = i;
            rate = r;
            done = false;
            break;
          }
          acc += sec;
        }
        if (done) {
          c.s = createState();
          c.t = 0;
        }
        step(c.s, idx, rate, d);
      }
      const L = liquidAt(idx);
      const target = rate > 0.02 ? 0.6 + rate * 0.95 : 0.42;
      c.angle += (target - c.angle) * (reduced ? 1 : Math.min(1, dt * 8));
      drawLayer(ctx, layers.back, g, dpr, paintBack);
      drawColumn(ctx, g, c.s, waves, shade, dpr);
      const flow = rate > 0 ? 6 + rate * 30 : 0;
      drawStream(ctx, g, L, flow * L.flow, 0, c.s.volume > 0.5 ? levelY(g, c.s.volume) : g.botY, time, reduced);
      drawLayer(ctx, layers.front, g, dpr, paintFront);
      drawJug(ctx, g, c.angle, L, flow > 0);
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
