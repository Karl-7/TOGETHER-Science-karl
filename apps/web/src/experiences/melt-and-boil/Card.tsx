// Looping mini scene: an ice lattice warms, flows, then turns to steam, and repeats.
import { useRef } from 'react';
import { useCanvas2D } from '../../sims/kit';
import { BOX_H, BOX_W, H_ICE, createParticles, rng, stepParticles, warm, type Particle } from './model';

export default function Card({ playing }: { playing: boolean }) {
  const st = useRef({ ps: createParticles(2), H: H_ICE, t: 0, r: rng(5) });
  const { ref } = useCanvas2D(
    (f) => {
      const { ctx, width: w, height: h, dt, reduced } = f;
      const c = st.current;
      if (reduced && c.H === H_ICE) c.H = 150;
      if (dt > 0 && !reduced) {
        c.t += dt;
        c.H = warm(c.H, 120, dt * 2.2);
        if (c.H >= 276) {
          c.ps = createParticles(2);
          c.H = H_ICE;
        }
      }
      stepParticles(c.ps, c.H, Math.max(dt, 1 / 60), c.t, c.r);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#dff1ff');
      g.addColorStop(1, '#fff3df');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const s = Math.min(w / BOX_W, h / BOX_H) * 0.92;
      const ox = (w - BOX_W * s) / 2;
      const oy = (h - BOX_H * s) / 2;
      ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.strokeStyle = 'rgba(80,150,190,.7)';
      ctx.lineWidth = 3;
      ctx.fillRect(ox, oy, BOX_W * s, BOX_H * s);
      ctx.strokeRect(ox, oy, BOX_W * s, BOX_H * s);
      c.ps.forEach((p: Particle) => {
        ctx.fillStyle = p.phase === 0 ? '#9ad8ff' : p.phase === 1 ? '#3d9bff' : '#ffb06a';
        ctx.beginPath();
        ctx.arc(ox + p.x * s, oy + p.y * s, s * 0.42, 0, Math.PI * 2);
        ctx.fill();
      });
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }} />;
}
