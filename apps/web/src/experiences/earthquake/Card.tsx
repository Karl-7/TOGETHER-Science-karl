// Looping mini version for course cards: shaking at the tower's own rhythm builds a big sway, then base
// isolation is switched on and the tower settles while the ground keeps moving.
import { useRef } from 'react';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { STOREY_M, makeCracks, makeTower, naturalFreq, stepTower } from './model';
import { drawBackdrop, drawFoundation, drawTower, layoutFor, scaleFor } from './scene';

const PERIOD = 12;
const FLOORS = 12;
const CRACKS = makeCracks(FLOORS);

export default function Card({ playing }: { playing: boolean }) {
  const st = useRef({ tower: makeTower(FLOORS), loop: -1 });
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, dt, time, dpr, reduced }: CanvasFrame) => {
      const s0 = st.current;
      const tt = reduced ? 4 : time;
      const loop = Math.floor(tt / PERIOD);
      if (loop !== s0.loop) {
        s0.loop = loop;
        s0.tower = makeTower(FLOORS);
        if (reduced) for (let i = 0; i < 240; i++) stepTower(s0.tower, 1 / 60, 0.22, naturalFreq(FLOORS));
      }
      const k = (tt % PERIOD) / PERIOD;
      const t = s0.tower;
      t.isolated = k > 0.55;
      if (!reduced) stepTower(t, Math.min(dt, 0.033), k > 0.06 && k < 0.94 ? 0.22 : 0, naturalFreq(FLOORS));
      const L = { ...layoutFor(w, h), portrait: false, gy: Math.round(h * 0.74), cx: Math.round(w / 2), top: 8 };
      const s = scaleFor(L, FLOORS * STOREY_M);
      const ground = Math.max(-L.margin, Math.min(L.margin, t.xg * 5 * s));
      const base = t.isolated ? Math.max(-L.margin, Math.min(L.margin, (t.xg + t.xb) * 5 * s)) : ground;
      const pose = { floors: FLOORS, s, base, ground, roof: Math.max(-5, Math.min(5, t.xs * 5)) * s, isolated: t.isolated, shear: base - ground, damage: t.damage, cracks: CRACKS };
      drawBackdrop(ctx, L, dpr, ground);
      drawFoundation(ctx, L, pose);
      drawTower(ctx, L, pose);
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
