// Looping mini board for course cards: a self-steering marble finds its way to the gold cup, again and again.
import { useRef } from 'react';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { DEMO_PATH, LEVELS, autopilot, spawn, stepMarble, type Marble } from './model';
import { beginBoard, burst, drawBoard, drawCup, drawHole, drawMarble, drawSparks, drawTable, drawTrail, drawWalls, frameFor, stepSparks, type Spark, type Trail } from './scene';

const LIGHT: [number, number] = [-0.55, -0.83];

export default function Card({ playing }: { playing: boolean }) {
  const st = useRef<{ m: Marble; wp: number; trail: Trail[]; sparks: Spark[]; wait: number }>({ m: spawn(LEVELS[0]!), wp: 0, trail: [], sparks: [], wait: 0 });
  const { ref } = useCanvas2D(
    ({ ctx, width: w, height: h, dt, time, reduced }: CanvasFrame) => {
      const s = st.current;
      const lv = LEVELS[0]!;
      let tilt = { x: 0, y: 0 };
      if (s.m.phase === 'roll') {
        const tgt = DEMO_PATH[s.wp]!;
        if (Math.hypot(tgt[0] - s.m.x, tgt[1] - s.m.y) < 0.5 && s.wp < DEMO_PATH.length - 1) s.wp++;
        tilt = autopilot(s.m, DEMO_PATH[s.wp]!);
      }
      const r = stepMarble(s.m, lv, tilt, Math.min(dt, 0.033));
      if (r.scored) burst(s.sparks, lv.cup.x, lv.cup.y, 14);
      if (s.m.phase !== 'roll' && (s.wait += dt) > 1.4) {
        s.m = spawn(lv);
        s.wp = 0;
        s.wait = 0;
        s.trail = [];
      }
      if (s.m.phase === 'roll') {
        s.trail.push({ x: s.m.x, y: s.m.y, v: Math.hypot(s.m.vx, s.m.vy) });
        if (s.trail.length > 16) s.trail.shift();
      }
      stepSparks(s.sparks, dt);
      const fr = frameFor(w, h, 0);
      const fr2 = fr.rot === 0 ? { ...fr, s: fr.s * 1.04 } : fr;
      drawTable(ctx, w, h);
      beginBoard(ctx, fr2, 1);
      drawBoard(ctx, tilt, reduced ? [-0.55, -0.83] : LIGHT, fr2.s);
      for (const hole of lv.holes) drawHole(ctx, hole, 0);
      drawCup(ctx, lv.cup, time, s.m.phase === 'cup' ? 1 : 0);
      drawTrail(ctx, s.trail);
      const dir = Math.atan2(s.m.vy, s.m.vx);
      if (s.m.phase === 'roll') drawMarble(ctx, s.m, tilt, LIGHT, 1, dir);
      drawWalls(ctx, lv.walls, tilt, LIGHT, fr2.s);
      drawSparks(ctx, s.sparks);
      ctx.restore();
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
