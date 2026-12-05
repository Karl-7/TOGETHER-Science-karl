// Looping mini version for course cards: the same beaker on a hot plate, ice melting into water that comes to the boil.
import { useRef } from 'react';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { newSample, step } from './model';
import { Effects, buildLayers, drawFrame, layout, type Layers, type Layout } from './scene';

export default function Card({ playing }: { playing: boolean }) {
  const st = useRef<{ s: ReturnType<typeof newSample>; fx: Effects; hold: number; L: Layout | null; layers: Layers | null }>({
    s: newSample(),
    fx: new Effects(40, 18),
    hold: 0,
    L: null,
    layers: null,
  });
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, dt, time, dpr, reduced }: CanvasFrame) => {
      const c = st.current;
      if (reduced) {
        if (c.s.clock < 60) step(c.s, 280, 4.5);
      } else if (dt > 0) {
        step(c.s, 300, dt * 2.6);
        c.fx.step(c.s, dt, time, false);
        if (c.s.steam > 0) c.hold += dt;
        if (c.hold > 4) {
          c.s = newSample();
          c.fx.reset();
          c.hold = 0;
        }
      }
      const key = `${w}x${h}@${dpr}`;
      if (!c.layers || c.layers.key !== key) {
        c.L = layout(w, h, { chart: false });
        c.layers = buildLayers(c.L, dpr, key);
      }
      drawFrame(ctx, c.L!, c.layers, { s: c.s, fx: c.fx, trace: null, setpoint: 300, time, reduced });
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }} />;
}
