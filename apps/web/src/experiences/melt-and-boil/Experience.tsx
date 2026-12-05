import { useCallback, useRef, useState } from 'react';
import { useProp } from '../../props';
import { useCanvas2D, usePointerDrag } from '../../sims/kit';
import type { ExperienceProps } from '../registry';
import {
  BOX_H,
  BOX_W,
  H_ICE,
  boilOf,
  createParticles,
  heatFromNormalized,
  heatFromSensor,
  isBoiling,
  isMelted,
  meltOf,
  rng,
  stepParticles,
  tempOf,
  warm,
  type Particle,
} from './model';
import './melt-and-boil.css';

interface World {
  ps: Particle[];
  H: number;
  r: () => number;
  fired: boolean;
  boiled: boolean;
}
const newWorld = (): World => ({ ps: createParticles(7), H: H_ICE, r: rng(11), fired: false, boiled: false });

type Hint = 'start' | 'warming' | 'melting' | 'melted' | 'boiling';
const HINTS: Record<Hint, string> = {
  start: 'Warm it up',
  warming: 'Getting warmer',
  melting: 'Melting!',
  melted: 'Now make it boil',
  boiling: 'Boiling!',
};

export default function Experience({ running, onGoal }: ExperienceProps) {
  const prop = useProp('temperature');
  const propRef = useRef(prop);
  propRef.current = prop;
  const goalRef = useRef(onGoal);
  goalRef.current = onGoal;
  const world = useRef<World>(newWorld());
  const heatShown = useRef(0);
  const dragRef = useRef({ y0: -1, base: 0 });
  const hintRef = useRef<Hint>('start');
  const [hint, setHint] = useState<Hint>('start');

  const { ref, invalidate } = useCanvas2D(
    (f) => {
      const { ctx, width: w, height: h, dt, time } = f;
      const W = world.current;
      const p = propRef.current.read();
      const heat = p.source === 'touch' ? heatFromNormalized(p.normalized) : heatFromSensor(p.value);
      if (running && dt > 0) {
        heatShown.current += (heat - heatShown.current) * (1 - Math.exp(-dt * 6));
        W.H = warm(W.H, heat, dt);
        // The goal is the steam: the celebration pauses the run, so it must come after boiling.
        if (!W.fired && isBoiling(W.H)) {
          W.fired = true;
          goalRef.current?.();
        }
        W.boiled = W.boiled || isBoiling(W.H);
      }
      stepParticles(W.ps, W.H, running ? dt : 0, time, W.r);
      const m = meltOf(W.H);
      const b = boilOf(W.H);
      const T = tempOf(W.H);

      // layout
      const wide = w > h * 0.95;
      const boxH = Math.min(wide ? h * 0.72 : h * 0.56, (wide ? w * 0.45 : w * 0.88) * (BOX_H / BOX_W));
      const s = boxH / BOX_H;
      const boxW = BOX_W * s;
      const bx = wide ? w * 0.36 - boxW / 2 : w / 2 - boxW / 2;
      const by = wide ? h * 0.1 : h * 0.06;
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#d9efff');
      bg.addColorStop(1, '#fff3df');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      // Wide screens keep a bench strip under the box wide enough for the flame.
      const benchY = wide ? by + boxH + h * 0.12 : h * 0.9;
      ctx.fillStyle = '#ecc78e';
      ctx.fillRect(0, benchY, w, h - benchY);
      ctx.fillStyle = '#c98b4a';
      ctx.fillRect(0, benchY + (h - benchY) * 0.45, w, h);

      // heat glow behind the box
      const hn = Math.min(1, heatShown.current / 120);
      if (hn > 0.02) {
        const gl = ctx.createRadialGradient(bx + boxW / 2, by + boxH, 0, bx + boxW / 2, by + boxH, boxH * 0.9);
        gl.addColorStop(0, `rgba(255,150,60,${0.45 * hn})`);
        gl.addColorStop(1, 'rgba(255,150,60,0)');
        ctx.fillStyle = gl;
        ctx.fillRect(0, 0, w, h);
      }
      // glass box
      ctx.fillStyle = 'rgba(244,251,255,.75)';
      ctx.fillRect(bx, by, boxW, boxH);
      const tint = Math.round(255 - m * 60 * (1 - b));
      void tint;
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, boxW, boxH);
      ctx.clip();
      // particles
      for (const q of W.ps) {
        const x = bx + q.x * s;
        const y = by + q.y * s;
        const r = s * 0.45;
        if (q.phase === 0) {
          ctx.fillStyle = '#a9e1ff';
          ctx.strokeStyle = '#5cb6ee';
        } else if (q.phase === 1) {
          ctx.fillStyle = '#4aa6ff';
          ctx.strokeStyle = '#2b7fe0';
        } else {
          ctx.fillStyle = 'rgba(255,190,130,.9)';
          ctx.strokeStyle = 'rgba(255,140,60,.9)';
        }
        ctx.lineWidth = Math.max(1.5, s * 0.07);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.7)';
        ctx.beginPath();
        ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
        if (q.phase === 0) {
          // lattice bonds to the right neighbour
          ctx.strokeStyle = 'rgba(92,182,238,.5)';
        }
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(80,150,190,.8)';
      ctx.lineWidth = Math.max(3, s * 0.25);
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.fillRect(bx + s * 0.5, by + s * 0.8, s * 0.35, boxH * 0.4);

      // steam wisps leaving the lid
      if (b > 0.05) {
        for (let i = 0; i < 6; i++) {
          const ph = (time * 0.5 + i / 6) % 1;
          ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - ph) * Math.min(1, b * 2)})`;
          ctx.beginPath();
          ctx.arc(bx + boxW * (0.25 + 0.1 * i) + Math.sin(time * 2 + i) * 8, by - ph * s * 4, s * (0.5 + ph), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // flame under the box (also the touch handle)
      // Sized to sit in the gap between the box and the ice plate, never on top of the ice.
      const fx = bx + boxW / 2;
      const gapTop = by + boxH;
      const gapBot = wide ? benchY - 6 : benchY - 6 - Math.min(w * 0.4, 150) * 0.55 - 4;
      const fs = s * (0.6 + hn * 0.9);
      const flameCentre = (gapTop + gapBot) / 2;
      ctx.save();
      // The flame spans from -1.6 fs (tip) to +0.6 fs (base), so its centre sits at -0.5 fs.
      ctx.translate(fx, flameCentre + fs * 0.5);
      const wob = Math.sin(time * 14) * 0.06;
      ctx.fillStyle = hn > 0.02 ? '#ff7a1a' : '#c9b9a4';
      ctx.beginPath();
      ctx.moveTo(0, -fs * 1.6);
      ctx.quadraticCurveTo(fs * (0.9 + wob), -fs * 0.4, 0, fs * 0.6);
      ctx.quadraticCurveTo(-fs * (0.9 - wob), -fs * 0.4, 0, -fs * 1.6);
      ctx.fill();
      ctx.fillStyle = hn > 0.02 ? '#ffd24a' : '#e6d9c6';
      ctx.beginPath();
      ctx.moveTo(0, -fs * 0.9);
      ctx.quadraticCurveTo(fs * 0.45, -fs * 0.2, 0, fs * 0.5);
      ctx.quadraticCurveTo(-fs * 0.45, -fs * 0.2, 0, -fs * 0.9);
      ctx.fill();
      ctx.restore();

      // thermometer (no numbers)
      const tx = bx - s * 1.4;
      const tH = boxH * 0.8;
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.fillRect(tx - s * 0.3, by + boxH * 0.1, s * 0.6, tH);
      const tf = Math.max(0, Math.min(1, (T + 10) / 140));
      ctx.fillStyle = tf > 0.75 ? '#ff5a3c' : tf > 0.1 ? '#ff9a4a' : '#6cc4ff';
      ctx.fillRect(tx - s * 0.2, by + boxH * 0.1 + tH * (1 - tf), s * 0.4, tH * tf);

      // ice cube on a plate
      const cx = wide ? w * 0.76 : w / 2;
      const plateY = wide ? by + boxH * 0.78 : benchY - 6;
      const pw = wide ? Math.min(w * 0.22, boxH * 0.6) : Math.min(w * 0.4, 150);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#d3dce6';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(cx, plateY, pw, pw * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const puddle = Math.min(1, m * 1.2) * (1 - b);
      ctx.fillStyle = 'rgba(90,170,255,.7)';
      ctx.beginPath();
      ctx.ellipse(cx, plateY - 1, pw * (0.25 + 0.7 * puddle), pw * 0.15 * (0.2 + puddle), 0, 0, Math.PI * 2);
      ctx.fill();
      const cube = pw * 0.55 * (1 - m * 0.92);
      if (cube > 3) {
        const ch = cube * (1 - 0.25 * m);
        ctx.fillStyle = 'rgba(190,232,255,.95)';
        ctx.strokeStyle = '#6cc4ff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(cx - cube / 2, plateY - ch - 2, cube, ch, cube * 0.18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#2a3a55';
        ctx.beginPath();
        ctx.arc(cx - cube * 0.2, plateY - ch * 0.6, cube * 0.06, 0, Math.PI * 2);
        ctx.arc(cx + cube * 0.2, plateY - ch * 0.6, cube * 0.06, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2a3a55';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        if (m < 0.4) ctx.arc(cx, plateY - ch * 0.45, cube * 0.12, 0.1 * Math.PI, 0.9 * Math.PI);
        else ctx.arc(cx, plateY - ch * 0.3, cube * 0.1, 1.15 * Math.PI, 1.85 * Math.PI);
        ctx.stroke();
        if (m > 0.2) {
          ctx.fillStyle = '#6cc4ff';
          ctx.beginPath();
          ctx.arc(cx + cube * 0.42, plateY - ch * 0.7 + ((time * 20) % 8), cube * 0.05, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      let hnt: Hint = 'start';
      if (b >= 0.5) hnt = 'boiling';
      else if (isMelted(W.H)) hnt = 'melted';
      else if (m > 0) hnt = 'melting';
      else if (heat > 5) hnt = 'warming';
      if (hnt !== hintRef.current) {
        hintRef.current = hnt;
        setHint(hnt);
      }
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  const restart = useCallback(() => {
    world.current = newWorld();
    heatShown.current = 0;
    propRef.current.setTouch(0);
    hintRef.current = 'start';
    setHint('start');
    invalidate();
  }, [invalidate]);

  usePointerDrag(ref, {
    onDown() {
      if (!running) return false;
      dragRef.current = { y0: -1, base: propRef.current.read().normalized };
      return true;
    },
    onMove(_x, y) {
      const d = dragRef.current;
      if (d.y0 < 0) d.y0 = y;
      propRef.current.setTouch(Math.max(0, Math.min(1, d.base - (y - d.y0) / 260)));
    },
  });

  return (
    <div className="mb-root">
      <canvas ref={ref} className="mb-canvas" role="img" aria-label="Glass box of particles and an ice cube" />
      <div className="mb-msg" role="status">
        <span className={`mb-hint mb-${hint}`} key={hint}>
          {HINTS[hint]}
        </span>
        {(hint === 'melted' || hint === 'boiling') && (
          <button type="button" className="mb-restart" onClick={restart}>
            Freeze again
          </button>
        )}
      </div>
      <input
        className="sr-only"
        type="range"
        min={0}
        max={100}
        defaultValue={0}
        aria-label="Heat"
        onChange={(e) => prop.setTouch(Number(e.target.value) / 100)}
      />
    </div>
  );
}
