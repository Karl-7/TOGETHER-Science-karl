// Looping mini version for cards: the bat calls, the moth drifts nearer and farther, its echo returns sooner as it nears.
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { PING_EVERY, VIEW_SPEED, frontRadius, mothAt, pathTo } from './model';
import { drawBat, drawCall, drawMoth, drawRocks, enterWorld, makeLayout, paintCave } from './scene';

let cached: { key: string; cave: HTMLCanvasElement } | null = null;

export default function Card({ playing }: { playing: boolean }) {
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, time, dpr, reduced }: CanvasFrame) => {
      const L = makeLayout(w, h, false);
      const key = `${w}x${h}@${dpr}`;
      if (!cached || cached.key !== key) cached = { key, cave: paintCave(L, dpr) };
      ctx.drawImage(cached.cave, 0, 0, w, h);
      const t = reduced ? 1.2 : time;
      const px = 1 / L.s;
      const moth = mothAt(2.5 + 1.4 * Math.sin(t * 0.45), t, reduced);
      const age = t % PING_EVERY;
      ctx.save();
      enterWorld(ctx, L);
      drawRocks(ctx, {});
      drawMoth(ctx, moth.x, moth.y, 0.24, t * 7, 0.6, px);
      const R = frontRadius(age);
      drawCall(ctx, 0.12, 0, R, 0, 0.95, 0.8 * Math.max(0, 1 - R / 6.2), px, '190,225,255');
      const tOut = pathTo(moth) / VIEW_SPEED;
      if (age > tOut && age < 2 * tOut) drawCall(ctx, moth.x, moth.y, frontRadius(age - tOut), Math.PI, 0.75, 0.8, px, '255,214,160');
      drawBat(ctx, 0.62, t * 1.7, px, Math.max(0, 1 - age * 4));
      ctx.restore();
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
