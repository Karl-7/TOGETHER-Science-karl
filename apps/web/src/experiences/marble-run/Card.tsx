// Looping mini board for course cards: the board sways in slow circles and the glass marble rolls and bounces.
import { useRef } from 'react';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { BOARD, spawn, stepMarble, tiltFrom, type Marble } from './model';
import { LIGHT, StaticLayer, drawMarble, drawMarbleShadow, drawTiltLight, enterBoard, frameFor, toBoard } from './scene';

export default function Card({ playing }: { playing: boolean }) {
  const st = useRef<{ m: Marble; layer: StaticLayer }>({ m: spawn(BOARD), layer: new StaticLayer() });
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, dt, time, dpr, reduced }: CanvasFrame) => {
      const s = st.current;
      const fr = frameFor(w, h, 6, 6);
      const t = reduced ? 0 : time;
      const [bx, by] = toBoard(fr.rot, Math.cos(t * 0.9), Math.sin(t * 0.9) * 0.8 + 0.25);
      const tilt = reduced ? { x: 0, y: 0 } : tiltFrom(0.55 + 0.25 * Math.sin(t * 0.37), bx, by);
      stepMarble(s.m, BOARD, tilt, Math.min(dt, 0.033));
      const lb = toBoard(fr.rot, LIGHT[0], LIGHT[1]);
      s.layer.draw(ctx, w, h, dpr, fr, BOARD);
      ctx.save();
      enterBoard(ctx, fr);
      drawTiltLight(ctx, tilt, lb);
      drawMarbleShadow(ctx, s.m, lb);
      drawMarble(ctx, s.m, lb, fr.s);
      ctx.restore();
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
