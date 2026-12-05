// Looping mini version of the magnet stage for course cards: the gap breathes open and closed, a click each time.
import { useRef } from 'react';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { fieldLines, pairLayout } from './model';
import { drawBackdrop, drawFieldLines, drawGlow, drawMagnet } from './scene';

const PERIOD = 5.2;

export default function Card({ playing }: { playing: boolean }) {
  const click = useRef(9);
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, time, dt, dpr, reduced }: CanvasFrame) => {
      const t = reduced ? 1.6 : time;
      const ph = (t % PERIOD) / PERIOD;
      // Hold apart, glide in, click, hold, ease out.
      const gap =
        ph < 0.15 ? 1.9 : ph < 0.45 ? 1.9 - 1.9 * Math.pow((ph - 0.15) / 0.3, 2.2) : ph < 0.7 ? 0 : 1.9 * Math.pow((ph - 0.7) / 0.3, 0.8);
      if (ph > 0.44 && ph < 0.46) click.current = 0;
      click.current += dt;
      const s = Math.min(w / 4.4, h / 2.3);
      drawBackdrop(ctx, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(s, s);
      const [a, b] = pairLayout(Math.max(0, gap), 0);
      const lines = fieldLines(a, b, 9, { bx: w / 2 / s + 0.2, by: h / 2 / s + 0.2, step: 0.1, maxSteps: 150 });
      drawFieldLines(ctx, lines, t, s, 1);
      drawGlow(ctx, a, 0.5);
      drawGlow(ctx, b, 0.5);
      drawMagnet(ctx, a, s, 0, dpr);
      drawMagnet(ctx, b, s, 0, dpr);
      if (click.current < 0.4) {
        ctx.strokeStyle = `rgba(255,170,40,${(0.9 * (1 - click.current / 0.4)).toFixed(2)})`;
        ctx.lineWidth = 3 / s;
        ctx.beginPath();
        ctx.arc(0, 0, 0.15 + click.current * 1.6, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
