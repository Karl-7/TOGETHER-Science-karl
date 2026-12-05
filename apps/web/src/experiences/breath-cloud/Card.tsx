import { useMemo } from 'react';
import { ThumbCanvas } from '../../sims/kit/ThumbCanvas';
import { clamp, lerp, rng, smooth } from '../_air/util';
import { yawnAmount, type Phase } from './model';
import type { Particle } from './particles';
import { layoutRoom } from './room';
import { drawBreathScene, makeSprite, type SceneState } from './scene';

const N = 90;
const CYCLE = 10;

/** A looping miniature: the room fills, the students yawn, the window opens, the air clears. */
export function Card({ playing }: { playing: boolean }) {
  const sprite = useMemo(() => makeSprite(), []);
  const seeds = useMemo(() => {
    const r = rng(11);
    return Array.from({ length: N }, () => ({ hx: r(), hy: r(), ph: r() * 6.28, rr: 0.1 + r() * 0.2 }));
  }, []);

  return (
    <ThumbCanvas
      playing={playing}
      stillTime={4.4}
      draw={(f, pal, t) => {
        const L = layoutRoom(f.width, f.height, 6, 22);
        const c = t % CYCLE;
        const level = c < 4 ? smooth(c / 4) * 0.9 : c < 5.2 ? 0.9 : Math.max(0.03, 0.9 * (1 - smooth((c - 5.2) / 3.8)));
        const open = c > 4.8 && c < 9 ? 1 : 0;
        const winT = c < 4.8 ? 0 : c < 5.6 ? smooth((c - 4.8) / 0.8) : c < 8.6 ? 1 : 1 - smooth((c - 8.6) / 0.8);
        const phase: Phase = c < 4 ? 'fill' : c < 8.5 ? 'clear' : 'fresh';
        const room = L.room;
        const parts: Particle[] = seeds.map((s, i) => {
          const a = clamp((level - i / N) * 9);
          const hx = room.x + room.w * (0.05 + s.hx * 0.9) + Math.sin(t * 0.7 + s.ph) * L.u * 0.25;
          const hy = room.y + room.h * (0.12 + s.hy * 0.6) + Math.cos(t * 0.6 + s.ph) * L.u * 0.2;
          const out = open ? 1 - a : 0;
          const wx = L.win.x + L.win.w * 0.5;
          const wy = L.win.y + L.win.h * 0.5;
          // Rising: puff out of the mouth first; clearing: drift to the window.
          const born = clamp((c - (i / N) * 3.6) * 1.5);
          const fx = lerp(L.mouth.x, hx, smooth(born));
          const fy = lerp(L.mouth.y, hy, smooth(born));
          return {
            x: lerp(fx, wx, smooth(out)),
            y: lerp(fy, wy, smooth(out)),
            vx: 0,
            vy: 0,
            r: L.u * (0.1 + s.rr),
            a: open ? Math.max(a, out * 0.8 * (1 - out * 0.6)) : a,
            mode: 0,
            age: 0,
            seed: s.hx,
            tx: 0,
            ty: 0,
            k: open ? 1 - out * 0.7 : 1,
          };
        });
        const scene: SceneState = {
          level,
          windowOpen: winT,
          phase,
          plantGlow: phase === 'clear' ? 0.5 : 0,
          celebrate: -1,
          blow: 0,
          yawn: L.students.map((s) => yawnAmount(level, s.personality)),
          invite: false,
          font: pal.font,
        };
        drawBreathScene(f.ctx, f.width, f.height, L, scene, parts, sprite, t);
      }}
    />
  );
}

export default Card;
