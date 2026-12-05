import { ThumbCanvas } from '../../sims/kit/ThumbCanvas';
import { clamp, smooth } from '../_air/util';
import { layoutPlant } from './layout';
import { HAPPY_SECONDS, LAYERS, droopOf, drinkRate, meanMoisture, stageOf, yellowOf } from './model';
import { drawPlantScene, spoutTip, type Drop, type FlowDot } from './scene';

const CYCLE = 13;

/** A looping miniature: dry and drooping, a pour, water climbing the roots, a new leaf, then a flower. */
export function Card({ playing }: { playing: boolean }) {
  return (
    <ThumbCanvas
      playing={playing}
      stillTime={9}
      draw={(f, _pal, t) => {
        const L = layoutPlant(f.width, f.height, 8, 8);
        const c = t % CYCLE;
        const pouring = c > 1.2 && c < 3.2;
        const front = clamp((c - 1.4) / 2.6) * 1.25;
        const target = c < 9 ? 0.55 : 0.55 - smooth((c - 9) / 3.5) * 0.25;
        const layers = Array.from({ length: LAYERS }, (_, i) => 0.05 + clamp((front - i / LAYERS) * 3) * (target - 0.05));
        const m = meanMoisture(layers);
        const growth = c < 3.6 ? 0 : clamp((c - 3.6) / 5.4) * HAPPY_SECONDS;
        const bloomed = growth >= HAPPY_SECONDS - 0.01;
        const drink = drinkRate(layers);
        const dots: FlowDot[] = [];
        if (drink > 0.1) {
          for (let i = 0; i < 26; i++) {
            const s = (t * 0.45 + i / 26) % 1;
            dots.push({ kind: 'root', idx: i % L.roots.length, s, speed: 0 });
            dots.push({ kind: 'leaf', idx: i % 5, s: (t * 0.4 + i / 26) % 1, speed: 0 });
          }
        }
        const can = pouring
          ? { x: L.pot.cx + L.pot.w * 0.55 + L.can.size * 0.6, y: L.opening.y - L.can.size * 1.4, tilt: 1, facing: -1 as const, invite: false }
          : null;
        const drops: Drop[] = [];
        if (can) {
          const tip = spoutTip(can, L.can.size);
          for (let i = 0; i < 9; i++) {
            const k = (t * 1.6 + i / 9) % 1;
            drops.push({ x: tip.x - k * L.u * 1.2, y: tip.y + k * (L.opening.y - tip.y), vx: 0, vy: 0, life: 1, kind: 0 });
          }
        }
        drawPlantScene(
          f.ctx,
          L,
          {
            layers,
            m,
            droop: droopOf(m),
            yellow: yellowOf(m),
            soggy: 0,
            growth,
            progress: growth / HAPPY_SECONDS,
            bloomed,
            bloomT: bloomed ? c - 9 : -1,
            stage: stageOf(growth, bloomed),
            can,
            drops,
            bubbles: [],
            soilDrops: [],
            dots,
          },
          t,
        );
      }}
    />
  );
}

export default Card;
