import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useProp } from '../../props';
import './earthquake.css';
import {
  HOLD_SECONDS,
  clamp,
  forcing,
  groundGain,
  groundSwing,
  heightOf,
  makeCity,
  rubFreq,
  spawnBlocks,
  standingCount,
  stepBlocks,
  stepDamage,
  stepGoal,
  stepSway,
  sweepFreq,
  type Block,
  type BuildingState,
} from './model';
import {
  addPuff,
  drawBase,
  drawBlocks,
  drawBuilding,
  drawChips,
  drawDust,
  drawEarth,
  drawSky,
  drawSlab,
  layoutFor,
  stepChips,
  stepDust,
  type Chip,
  type Dust,
} from './scene';

const RING = 2 * Math.PI * 10;

interface Sim {
  city: BuildingState[];
  blocks: Block[];
  dust: Dust[];
  chips: Chip[];
  phase: number;
  qt: number;
  mix: number;
  mixV: number;
  baseOn: boolean;
  held: number;
  goal: boolean;
  level: number;
  idle: boolean;
  fallenShown: boolean;
  rub: { lastX: number; lastT: number; dir: number; lastRev: number; freq: number; level: number; until: number; pushed: number };
}

const makeSim = (): Sim => ({
  city: makeCity(),
  blocks: [],
  dust: [],
  chips: [],
  phase: 0,
  qt: 0,
  mix: 0,
  mixV: 0,
  baseOn: false,
  held: 0,
  goal: false,
  level: 0,
  idle: true,
  fallenShown: false,
  rub: { lastX: 0, lastT: 0, dir: 0, lastRev: 0, freq: 2.5, level: 0, until: 0, pushed: 0 },
});

export default function Experience({ running, onGoal }: ExperienceProps) {
  const shake = useProp('shake');
  const sim = useRef<Sim>(makeSim()).current;
  const shakeRef = useRef(shake);
  shakeRef.current = shake;
  const onGoalRef = useRef(onGoal);
  onGoalRef.current = onGoal;
  const runningRef = useRef(running);
  runningRef.current = running;
  const ring = useRef<SVGCircleElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const [baseOn, setBaseOn] = useState(false);
  const [idle, setIdle] = useState(true);
  const [fallen, setFallen] = useState(false);
  const [done, setDone] = useState(false);
  const [slide, setSlide] = useState(0);

  const { ref, invalidate } = useCanvas2D(
    (f: CanvasFrame) => {
      const { ctx, width: w, height: h, time, reduced } = f;
      const d = Math.min(f.dt, 0.033);
      const L = layoutFor(w, h);
      const now = performance.now();

      // ---- input: a strength 0..1 and, when rubbing, the rhythm of the rub --------------------------------
      const p = shakeRef.current.read();
      const rub = sim.rub;
      const rubbing = now < rub.until;
      if (d > 0) {
        rub.level = rubbing ? rub.level : rub.level * Math.exp(-d * 6);
        if (p.source === 'touch' && Math.abs(rub.level - rub.pushed) > 0.02 && (rubbing || rub.pushed > 0.01)) {
          rub.pushed = rub.level;
          shakeRef.current.setTouch(rub.level);
        }
      }
      const n = clamp(p.normalized, 0, 1);

      // ---- physics ----------------------------------------------------------------------------------------
      if (d > 0) {
        const want = sim.baseOn ? 1 : 0;
        sim.mixV += (150 * (want - sim.mix) - 17 * sim.mixV) * d;
        sim.mix += sim.mixV * d;
        const mixC = clamp(sim.mix, 0, 1);

        const freq = rubbing && p.source === 'touch' ? rub.freq : sweepFreq(sim.qt);
        if (n > 0.02) sim.qt += d;
        sim.phase += 2 * Math.PI * freq * d;
        const sw = Math.sin(sim.phase);
        const u = forcing(n) * sw;
        for (const b of sim.city) {
          stepSway(b, u, d, mixC);
          const H = heightOf(b.spec);
          const over = Math.abs(b.q) / b.spec.strength;
          if (!reduced && !b.fallen) {
            if (over > 0.55 && Math.random() < d * 7 * over) {
              addPuff(sim.dust, b.spec.x + (Math.random() < 0.5 ? -1 : 1) * b.spec.w * 0.5, 0.05, 0.14);
            }
            if (b.damage > 0.25 && over > 0.9 && Math.random() < d * 9) {
              const y = H * (0.3 + Math.random() * 0.7);
              const dir = Math.random() < 0.5 ? -1 : 1;
              sim.chips.push({
                x: b.spec.x + dir * b.spec.w * 0.5 + (b.q * H * Math.pow(y / H, 1.5)),
                y,
                vx: dir * (0.8 + Math.random()),
                vy: 1 + Math.random() * 1.5,
                a: 0,
                va: (Math.random() - 0.5) * 12,
                s: 0.035 + Math.random() * 0.03,
                look: b.spec.look,
              });
            }
          }
          if (stepDamage(b, d)) {
            sim.blocks.push(...spawnBlocks(b));
            if (!reduced) {
              for (let i = 0; i < 16; i++) addPuff(sim.dust, b.spec.x + (Math.random() - 0.5) * b.spec.w * 1.4, 0.1 + Math.random() * H * 0.5, 0.3 + Math.random() * 0.25);
            }
            try {
              navigator.vibrate?.(60);
            } catch {
              /* not available */
            }
          }
        }
        stepBlocks(sim.blocks, d, (hit) => {
          if (!reduced) addPuff(sim.dust, hit.x, 0.06, clamp(0.1 + hit.speed * 0.02, 0.12, 0.38));
        });
        stepDust(sim.dust, d);
        stepChips(sim.chips, d);

        sim.level = n;
        if (running) {
          sim.held = stepGoal(sim.held, d, n, mixC, sim.city);
          if (sim.held >= HOLD_SECONDS && !sim.goal) {
            sim.goal = true;
            setDone(true);
            onGoalRef.current?.();
          }
        }
        const isIdle = n < 0.06 && standingCount(sim.city) === sim.city.length && sim.blocks.length === 0;
        if (isIdle !== sim.idle) {
          sim.idle = isIdle;
          setIdle(isIdle);
        }
        const anyFallen = standingCount(sim.city) < sim.city.length;
        if (anyFallen !== sim.fallenShown) {
          sim.fallenShown = anyFallen;
          setFallen(anyFallen);
        }
      }
      if (chip.current) chip.current.dataset.on = String(sim.held > 0.05 || sim.goal);
      if (ring.current) ring.current.style.strokeDashoffset = String(RING * (1 - clamp(sim.held / HOLD_SECONDS, 0, 1)));

      // ---- draw -------------------------------------------------------------------------------------------
      const gv = groundSwing(n) * Math.sin(sim.phase);
      const pv = gv * groundGain(clamp(sim.mix, 0, 1));
      const lift = 0.5 * sim.mix;
      drawSky(ctx, L, reduced ? 0 : time);
      drawEarth(ctx, L, gv);
      drawBase(ctx, L, gv, pv, lift, time, n);
      const base = drawSlab(ctx, L, pv, lift);
      // far to near: shortest buildings last would hide nothing; draw tall first so cottages sit in front.
      const order = [...sim.city].sort((a, b) => b.spec.floors - a.spec.floors);
      for (const b of order) drawBuilding(ctx, b, L, base, pv, time);
      drawBlocks(ctx, sim.blocks, L, base, pv);
      drawChips(ctx, sim.chips, L, base, pv);
      drawDust(ctx, sim.dust, L, base, pv);
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  // Rub the stage: how fast you rub is how hard it shakes, and how often you turn around is its rhythm.
  usePointerDrag(ref, {
    onDown(x) {
      const r = sim.rub;
      r.lastX = x;
      r.lastT = performance.now();
      r.dir = 0;
      r.lastRev = r.lastT;
      return true;
    },
    onMove(x) {
      const r = sim.rub;
      const now = performance.now();
      const dt = Math.max(1, now - r.lastT);
      const dx = x - r.lastX;
      const speed = Math.abs(dx) / dt;
      const dir = Math.sign(dx);
      if (dir !== 0 && r.dir !== 0 && dir !== r.dir && now - r.lastRev > 40) {
        r.freq = rubFreq(r.freq, (now - r.lastRev) / 1000);
        r.lastRev = now;
      }
      if (dir !== 0) r.dir = dir;
      r.level = Math.max(r.level * 0.7, clamp(speed / 1.1, 0, 1));
      r.until = now + 260;
      r.lastX = x;
      r.lastT = now;
      invalidate();
    },
  });

  // Re-paint once if the page is paused and the child flips the base.
  useEffect(() => {
    invalidate();
  }, [baseOn, invalidate]);

  const rebuild = () => {
    Object.assign(sim, { city: makeCity(), blocks: [], dust: [], chips: [], held: 0, fallenShown: false });
    setFallen(false);
    invalidate();
  };

  const hint = shake.source === 'kit' ? 'Shake the sensor' : shake.source === 'phone' ? 'Shake your phone' : 'Rub the city';

  return (
    <div className="eq-stage">
      <canvas ref={ref} role="img" aria-label="A small city on a slab that sways and topples when shaken" />
      <div className="eq-top">
        <div className="eq-goal" ref={chip} data-on="false" data-done={done}>
          <svg className="eq-goal__ring" viewBox="0 0 26 26" aria-hidden="true">
            <circle className="bg" cx="13" cy="13" r="10" />
            <circle className="fg" ref={ring} cx="13" cy="13" r="10" transform="rotate(-90 13 13)" strokeDasharray={RING} strokeDashoffset={RING} />
          </svg>
        </div>
      </div>
      <div className="eq-hint" data-on={running && idle} aria-hidden="true">
        {hint}
      </div>
      {shake.source === 'touch' && (
        <div className="eq-hand" data-on={running && idle} aria-hidden="true">
          <svg viewBox="0 0 64 64" fill="#fff" stroke="#1d2433" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
            <path d="M24 34V14a4.5 4.5 0 0 1 9 0v16l1-1.5a4.5 4.5 0 0 1 8 2L42 31l1-1a4.5 4.5 0 0 1 7.5 3.5L50 44c-1 8-6 14-14 14h-4c-6 0-10-3-14-10l-6-10a4.5 4.5 0 0 1 7-5.5Z" />
          </svg>
        </div>
      )}
      <div className="eq-bottom">
        {shake.source === 'touch' && (
          <label className="eq-slide">
            Shake
            <input
              type="range"
              min={0}
              max={100}
              value={slide}
              aria-label="Shake strength"
              onChange={(e) => {
                sim.rub.until = 0;
                sim.rub.level = 0;
                sim.rub.pushed = 0;
                setSlide(Number(e.target.value));
                shake.setTouch(Number(e.target.value) / 100);
              }}
            />
          </label>
        )}
        <button
          type="button"
          className="eq-base"
          aria-pressed={baseOn}
          onClick={() => {
            sim.baseOn = !sim.baseOn;
            setBaseOn(sim.baseOn);
          }}
        >
          <span className="eq-base__sw" aria-hidden="true" />
          Strong base
        </button>
        {fallen && (
          <button type="button" className="eq-again" onClick={rebuild}>
            Rebuild
          </button>
        )}
      </div>
    </div>
  );
}
