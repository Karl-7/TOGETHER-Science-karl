import { useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D } from '../../sims/kit/useCanvas2D';
import { useProp } from '../../props';
import { rng } from '../_air/util';
import '../_air/air.css';
import { layoutPlant, type PlantLayout } from './layout';
import { HAPPY_HI, HAPPY_LO, SOGGY } from './model';
import { drawPlantScene } from './scene';
import { PlantSim } from './sim';

export default function Experience({ running, onGoal }: ExperienceProps) {
  const moisture = useProp('moisture');
  const sim = useRef<PlantSim>(new PlantSim(rng(3)));
  const layout = useRef<{ key: string; L: PlantLayout } | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const grab = useRef({ x: 0, y: 0 });
  const keyPour = useRef(false);
  const leafCount = useRef(0);
  const goalFired = useRef(false);
  const live = useRef({ moisture, running, onGoal });
  live.current = { moisture, running, onGoal };
  const [hint, setHint] = useState('');
  const [win, setWin] = useState(false);
  const kit = moisture.source === 'kit' && moisture.ready;

  const { ref } = useCanvas2D(
    (f) => {
      const S = sim.current;
      const { moisture: mo, running: run, onGoal: goal } = live.current;
      const key = `${Math.round(f.width)}x${Math.round(f.height)}`;
      if (!layout.current || layout.current.key !== key) layout.current = { key, L: layoutPlant(f.width, f.height, 96) };
      const L = layout.current.L;
      const sensorKit = mo.source === 'kit' && mo.ready;
      if (run) {
        S.step({ dt: f.dt, L, sensor: sensorKit ? mo.normalized : null, drag: drag.current, keyPour: keyPour.current, leafCount: leafCount.current });
        if (S.bloomed && S.bloomT > 1.6 && !goalFired.current) {
          goalFired.current = true;
          goal?.();
        }
      }
      const pose = drawPlantScene(f.ctx, L, S.scene(), f.time);
      leafCount.current = pose.leaves.length;

      const h = S.bloomed
        ? 'Blooming!'
        : S.m > SOGGY
          ? 'Too much water!'
          : S.m >= HAPPY_LO && S.m <= HAPPY_HI
            ? 'Perfect. Keep it here'
            : !S.everPoured
              ? sensorKit
                ? 'Water the pot'
                : 'Drag the can to the pot'
              : S.m > HAPPY_HI
                ? 'Nearly too wet'
                : 'Needs more water';
      setHint((p) => (p === h ? p : h));
      const w = S.bloomed || (S.m >= HAPPY_LO && S.m <= HAPPY_HI);
      setWin((p) => (p === w ? p : w));
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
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
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return;
    const L = layout.current?.L;
    const r = e.currentTarget.getBoundingClientRect();
    const m = L ? L.can.size * 0.6 : 20;
    drag.current = {
      x: Math.min(r.width - m, Math.max(m, e.clientX - r.left + grab.current.x)),
      y: Math.min(r.height - m, Math.max(m, e.clientY - r.top + grab.current.y)),
    };
  };
  const up = () => {
    drag.current = null;
  };

  return (
    <div className="air-stage">
      <canvas
        ref={ref}
        style={{ touchAction: 'none', cursor: kit ? 'default' : 'grab' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="img"
        aria-label="Plant in a cutaway pot"
      />
      {!kit && (
        <button
          type="button"
          className="sr-only"
          style={{ position: 'absolute', left: 0, top: 0 }}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') keyPour.current = true;
          }}
          onKeyUp={() => {
            keyPour.current = false;
          }}
          onBlur={() => {
            keyPour.current = false;
          }}
        >
          Hold to pour water
        </button>
      )}
      {hint && (
        <div className="air-bar">
          <div className="air-hint" key={hint} data-tone={win ? 'win' : undefined} aria-live="polite">
            {hint}
          </div>
        </div>
      )}
    </div>
  );
}
