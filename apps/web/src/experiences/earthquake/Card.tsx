// Looping mini city for course cards: a quake builds, the buildings sway, and a strong base calms them.
import { useRef } from 'react';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { forcing, groundGain, groundSwing, makeCity, stepSway, sweepFreq, type BuildingState } from './model';
import { drawBase, drawBuilding, drawEarth, drawSky, drawSlab, layoutFor } from './scene';

const PERIOD = 9;

export default function Card({ playing }: { playing: boolean }) {
  const st = useRef<{ city: BuildingState[]; phase: number }>({ city: makeCity(), phase: 0 });
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, dt, time, reduced }: CanvasFrame) => {
      const s = st.current;
      const t = reduced ? 2 : time;
      const k = (t % PERIOD) / PERIOD;
      // Shake grows, then the base slides in and calms things.
      const n = k < 0.1 ? 0 : k < 0.5 ? 0.55 : k < 0.6 ? 0.55 : k < 0.95 ? 0.55 : 0.1;
      const mix = k > 0.5 && k < 0.95 ? Math.min(1, (k - 0.5) / 0.06) : 0;
      s.phase += 2 * Math.PI * sweepFreq(t * 1.4) * dt;
      const sw = Math.sin(s.phase);
      for (const b of s.city) {
        stepSway(b, forcing(n) * sw, dt, mix);
        b.damage = 0;
      }
      const L = layoutFor(w, h);
      const gv = groundSwing(n) * sw;
      const pv = gv * groundGain(mix);
      drawSky(ctx, L, t);
      drawEarth(ctx, L, gv);
      drawBase(ctx, L, gv, pv, 0.5 * mix, t, n);
      const base = drawSlab(ctx, L, pv, 0.5 * mix);
      for (const b of [...s.city].sort((a, c) => c.spec.floors - a.spec.floors)) drawBuilding(ctx, b, L, base, pv, t);
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
