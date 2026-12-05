// Looping mini scene for cards: the jug tips, three liquids pour in and settle into a rainbow, then it drains and repeats.
import { useRef } from 'react';
import { useCanvas2D } from '../../sims/kit';
import { createState, liquidAt, step, type PourState } from './model';
import {
  drawBackdrop,
  drawGlass,
  drawJug,
  drawLiquid,
  drawShadow,
  drawStream,
  landingX,
  makeGeo,
  makeWaves,
  stepWaves,
  surfaceY,
  kickWaves,
} from './scene';

export default function Card({ playing }: { playing: boolean }) {
  const st = useRef<{ s: PourState; angle: number; hold: number; t: number }>({ s: createState(), angle: 0, hold: 0, t: 1.2 });
  const waves = useRef(makeWaves());
  const { ref } = useCanvas2D(
    (f) => {
      const { ctx, width: w, height: h, dt, reduced } = f;
      const g = makeGeo(w, h);
      const c = st.current;
      if (reduced) {
        if (c.s.volume === 0) for (let i = 0; i < 1400; i++) step(c.s, 0.4, 1 / 60);
      } else if (dt > 0) {
        c.t += dt;
        if (c.s.phase === 'done') {
          c.hold += dt;
          if (c.hold > 2.4) st.current = { s: createState(), angle: 0, hold: 0, t: 0 };
        }
      }
      const s = st.current.s;
      let flow = 0;
      const rate = s.phase === 'done' ? 0 : 0.42;
      if (!reduced && dt > 0 && st.current.t > 0.5) flow = step(s, rate, dt * 3.4).flow;
      st.current.angle += ((rate > 0 && st.current.t > 0.3 ? rate * 1.4 : 0) - st.current.angle) * (1 - Math.exp(-dt * 8));
      kickWaves(waves.current, 0.4, -flow * 250 * Math.sign(Math.sin(st.current.t * 20)));
      stepWaves(waves.current, dt);
      drawBackdrop(ctx, g, st.current.t);
      drawShadow(ctx, g);
      drawLiquid(ctx, g, s, waves.current);
      const liq = liquidAt(Math.min(s.stage, 2)).color;
      if (flow > 0) drawStream(ctx, g, liq, g.bw * 0.05, surfaceY(g, s), landingX(g, 0.42), st.current.t, 0);
      drawGlass(ctx, g);
      drawJug(ctx, g, {
        angle: st.current.angle,
        color: liq,
        fill: s.stage >= 3 ? 0 : 1 - s.poured / 0.26,
        tip: Math.min(1, st.current.angle / 1.1),
      });
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }} />;
}
