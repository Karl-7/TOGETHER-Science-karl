import { useRef } from 'react';
import { ThumbCanvas } from '../../sims/kit/ThumbCanvas';
import { clamp, smooth } from '../_air/util';
import { layoutPlant, type PlantLayout } from './layout';
import { LAYERS, drinkRate, meanMoisture, parchedOf, turgorOf } from './model';
import { drawPlantScene, spoutTip, type Drop } from './scene';

const CYCLE = 14;

/** Soil moisture by depth at a moment of the loop: a pour soaks down, then the pot slowly dries. */
function soilAt(c: number): number[] {
  const front = clamp((c - 1.4) / 2.4) * 1.25;
  const target = c < 7 ? 0.62 : 0.62 - smooth((c - 7) / 6) * 0.5;
  return Array.from({ length: LAYERS }, (_, i) => 0.12 + clamp((front - i / LAYERS) * 3) * (target - 0.12));
}

/** A looping miniature: a wilted plant is watered, water soaks through the soil, the leaves lift, then it dries. */
export function Card({ playing }: { playing: boolean }) {
  const layout = useRef<{ key: string; L: PlantLayout } | null>(null);
  return (
    <ThumbCanvas
      playing={playing}
      stillTime={6}
      draw={(f, _pal, t) => {
        const key = `${Math.round(f.width)}x${Math.round(f.height)}`;
        if (!layout.current || layout.current.key !== key) layout.current = { key, L: layoutPlant(f.width, f.height, 6, 8) };
        const L = layout.current.L;
        const c = t % CYCLE;
        const layers = soilAt(c);
        const lagged = meanMoisture(soilAt(Math.max(0, c - 1.2)));
        const pouring = c > 1.2 && c < 3.4;
        const can = pouring
          ? { x: L.pot.cx + L.pot.w * 0.5 + L.can.size * 0.35, y: L.opening.y - L.can.size * 1.4, tilt: 1, facing: -1 as const, invite: false }
          : null;
        const drops: Drop[] = [];
        if (can) {
          const tip = spoutTip(can, L.can.size);
          for (let i = 0; i < 10; i++) {
            const k = (t * 1.7 + i / 10) % 1;
            drops.push({ x: tip.x - k * L.u * 1.4, y: tip.y + k * k * (L.opening.y - tip.y), vx: -L.u, vy: L.u * 60 * k, life: 1, kind: 0 });
          }
        }
        drawPlantScene(
          f.ctx,
          L,
          {
            layers,
            turgor: turgorOf(lagged),
            yellow: 0,
            parched: parchedOf(lagged) * 0.8,
            drink: drinkRate(layers),
            saucer: 0,
            can,
            drops,
            soilDrops: [],
            vapour: [],
          },
          t,
          f.dpr,
        );
      }}
    />
  );
}

export default Card;
