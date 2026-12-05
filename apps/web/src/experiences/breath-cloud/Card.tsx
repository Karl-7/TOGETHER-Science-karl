import { useMemo } from 'react';
import { ThumbCanvas } from '../../sims/kit/ThumbCanvas';
import { clamp, lerp, rng, smooth } from '../_air/util';
import { drowsiness, ppmToLevel } from './model';
import type { Particle } from './particles';
import { layoutRoom } from './room';
import { drawBreathScene, makeSprite, mouths, type SceneState } from './scene';

const N = 80;
const CYCLE = 11;

/** A looping miniature: CO2 builds as people sit and breathe, the window opens, the air clears. */
export function Card({ playing }: { playing: boolean }) {
  const sprite = useMemo(() => makeSprite(), []);
  const seeds = useMemo(() => {
    const r = rng(11);
    return Array.from({ length: N }, () => ({ hx: r(), hy: r(), ph: r() * 6.28, rr: 0.4 + r() * 0.5, m: r() }));
  }, []);

  return (
    <ThumbCanvas
      playing={playing}
      stillTime={4.6}
      draw={(f, pal, t) => {
        const L = layoutRoom(f.width, f.height);
        const c = t % CYCLE;
        const ppm = c < 5 ? lerp(600, 1900, smooth(c / 5)) : c < 5.6 ? 1900 : lerp(1900, 560, smooth((c - 5.6) / 4));
        const winT = c < 5.2 ? 0 : c < 6 ? smooth((c - 5.2) / 0.8) : c < 9.8 ? 1 : 1 - smooth((c - 9.8) / 0.8);
        const level = ppmToLevel(ppm);
        const room = L.room;
        const from = mouths(L, 3);
        const parts: Particle[] = seeds.map((s, i) => {
          const a = clamp((level - i / N) * 6);
          const m = from[Math.floor(s.m * from.length)]!;
          const hx = room.x + room.w * (0.05 + s.hx * 0.9) + Math.sin(t * 0.5 + s.ph) * L.u * 0.4;
          const hy = room.y + room.h * (0.08 + s.hy * 0.7) + Math.cos(t * 0.4 + s.ph) * L.u * 0.3;
          const born = clamp((c - (i / N) * 4) * 0.8);
          const out = winT > 0.5 ? 1 - a : 0;
          const wx = L.win.x + L.win.w * 0.5;
          const wy = L.win.y + L.win.h * 0.6;
          return {
            x: lerp(lerp(m.x, hx, smooth(born)), wx, smooth(out)),
            y: lerp(lerp(m.y, hy, smooth(born)), wy, smooth(out)),
            vx: 0,
            vy: 0,
            r: L.u * s.rr,
            a: Math.max(a, out * 0.6 * (1 - out)),
            mode: 0,
            age: 0,
            seed: s.hx,
            tx: 0,
            ty: 0,
            k: 1 - out * 0.6,
          };
        });
        const scene: SceneState = {
          ppm,
          level,
          windowOpen: winT,
          people: 3,
          plant: true,
          breath: 0,
          drowsy: drowsiness(ppm),
          font: pal.font,
          minutes: c * 6,
        };
        drawBreathScene(f.ctx, f.width, f.height, L, scene, parts, sprite, t);
      }}
    />
  );
}

export default Card;
