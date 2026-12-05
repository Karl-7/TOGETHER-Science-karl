import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D } from '../../sims/kit/useCanvas2D';
import { useProp } from '../../props';
import { rng } from '../_air/util';
import '../_air/air.css';
import { layoutPlant, type PlantLayout } from './layout';
import { bandOf } from './model';
import { Readout } from './Readout';
import { drawPlantBackdrop, drawPlantScene } from './scene';
import { PlantSim } from './sim';

export default function Experience({ running }: ExperienceProps) {
  const moisture = useProp('moisture');
  const sim = useRef<PlantSim>(new PlantSim(rng(3)));
  const layout = useRef<{ key: string; L: PlantLayout } | null>(null);
  const backRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const grab = useRef({ x: 0, y: 0 });
  const keyPour = useRef(false);
  const lastShown = useRef(-1);
  const live = useRef({ moisture, running });
  live.current = { moisture, running };
  const [pct, setPct] = useState(Math.round(sim.current.m * 100));
  const [poured, setPoured] = useState(false);
  const [down, setDown] = useState(false);
  const kit = moisture.source === 'kit' && moisture.ready;

  const { ref } = useCanvas2D(
    (f) => {
      const S = sim.current;
      const { moisture: mo, running: run } = live.current;
      const key = `${Math.round(f.width)}x${Math.round(f.height)}`;
      const L0 = layout.current;
      if (!L0 || L0.key !== key + f.dpr) {
        const next = { key: key + f.dpr, L: layoutPlant(f.width, f.height) };
        layout.current = next;
        // The backdrop never changes, so it lives on its own canvas behind this one and is painted only on resize.
        const bg = backRef.current;
        const g = bg?.getContext('2d');
        if (bg && g) {
          bg.width = Math.round(f.width * f.dpr);
          bg.height = Math.round(f.height * f.dpr);
          g.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
          drawPlantBackdrop(g, next.L, f.dpr);
        }
      }
      const L = layout.current!.L;
      const sensorKit = mo.source === 'kit' && mo.ready;
      if (run) S.step({ dt: f.dt, L, sensor: sensorKit ? mo.normalized : null, drag: drag.current, keyPour: keyPour.current });
      if (backRef.current) f.ctx.clearRect(0, 0, f.width, f.height);
      drawPlantScene(f.ctx, L, S.scene(), f.reduced ? 0 : f.time, f.dpr, !backRef.current);

      // The meter ticks a few times a second, like a real one, and keeps React work small.
      if (f.time - lastShown.current > 0.25 || f.dt === 0) {
        lastShown.current = f.time;
        const shown = Math.round(S.m * 100);
        setPct((p) => (p === shown ? p : shown));
        setPoured((p) => p || S.everPoured);
      }
    },
    // 1.5x keeps the painted soil and leaves crisp while leaving phones and large retina screens headroom.
    { running, maxDpr: 1.5 },
  );

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = sim.current.can;
    const L = layout.current?.L;
    if (!c || !L || !live.current.running) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (Math.hypot(x - c.x, y - c.y) < L.can.size * 1.3) {
      grab.current = { x: c.x - x, y: c.y - y };
      drag.current = { x: c.x, y: c.y };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return;
    const L = layout.current?.L;
    const r = e.currentTarget.getBoundingClientRect();
    const m = L ? L.can.size * 0.6 : 20;
    drag.current = {
      x: Math.min(r.width - m, Math.max(m, e.clientX - r.left + grab.current.x)),
      y: Math.min(r.height - m, Math.max(m, e.clientY - r.top + grab.current.y)),
    };
  };
  const onUp = () => {
    drag.current = null;
  };

  const startPour = () => {
    keyPour.current = true;
    setDown(true);
  };
  const endPour = () => {
    keyPour.current = false;
    setDown(false);
  };
  useEffect(() => {
    if (!running || kit) endPour();
  }, [running, kit]);

  const band = bandOf(pct / 100);
  const hint = !poured
    ? kit
      ? 'Water the real pot'
      : 'Or drag the can to the pot'
    : band.id === 'waterlogged'
      ? 'Roots run short of air, so leaves yellow'
      : band.id === 'dry'
        ? 'Leaves wilt as they lose water pressure'
        : '';

  return (
    <div className="air-stage">
      <canvas ref={backRef} aria-hidden="true" />
      <canvas
        ref={ref}
        style={{ touchAction: 'none', cursor: kit ? 'default' : 'grab' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="img"
        aria-label="A plant in a terracotta pot cut in half to show the soil and roots"
      />
      <Readout pct={pct} band={band} />
      <div className="air-bar">
        {hint && (
          <div className="air-hint" key={hint} aria-live="polite">
            {hint}
          </div>
        )}
        {!kit && (
          <div className="air-row">
            <button
              type="button"
              className="air-hold"
              data-down={down}
              data-invite={!poured}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                startPour();
              }}
              onPointerUp={endPour}
              onPointerCancel={endPour}
              onKeyDown={(e) => {
                if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) startPour();
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') endPour();
              }}
              onBlur={endPour}
            >
              Hold to water
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
