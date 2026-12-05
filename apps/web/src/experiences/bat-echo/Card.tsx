// Looping mini version for cards: a bat pings, a rock slides in and out, its echo returns sooner as it nears.
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { PING_EVERY, frontRadius } from './model';
import { at, drawBat, drawRock, drawWave, makeGeo, paintCave, type Geo } from './scene';

let cached: { key: string; cave: HTMLCanvasElement } | null = null;

export default function Card({ playing }: { playing: boolean }) {
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, time, dpr, reduced }: CanvasFrame) => {
      const g: Geo = makeGeo(w, h);
      const key = `${w}x${h}@${dpr}`;
      if (!cached || cached.key !== key) cached = { key, cave: paintCave(w, h, g, dpr) };
      ctx.drawImage(cached.cave, 0, 0, w, h);
      const t = reduced ? 1.2 : time;
      const pos = 0.5 + 0.3 * Math.sin(t * 0.55);
      const age = t % PING_EVERY;
      const R = frontRadius(age) * g.len;
      drawWave(ctx, g.ox + g.u, g.oy, R, 0, 0.95, '140,225,255', 0.75 * Math.max(0, 1 - frontRadius(age) / 1.5), 2.6);
      if (frontRadius(age) > pos) {
        const re = frontRadius(age - pos / 0.6) * g.len;
        const [x, y] = at(g, pos);
        if (re > 0 && re < (pos * g.len)) drawWave(ctx, x, y, re, Math.PI, 1, '140,225,255', 0.8, 2.4);
      }
      const [rx, ry] = at(g, pos);
      const lit = Math.max(0, 1 - ((age - pos / 0.6) % PING_EVERY) * 1.2);
      drawRock(ctx, rx, ry, g.u * 0.9, frontRadius(age) > pos ? Math.min(1, lit) : 0.1);
      drawBat(ctx, g.ox, g.oy, g.u, { time: t, mouth: Math.max(0, 1 - age * 3), ear: 0, lookX: 1, lookY: 0 });
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
