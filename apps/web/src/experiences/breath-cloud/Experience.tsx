import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D } from '../../sims/kit/useCanvas2D';
import { usePalette } from '../../sims/kit/palette';
import { useProp } from '../../props';
import { clamp, rng } from '../_air/util';
import '../_air/air.css';
import { breathEnvelope, micBreath, ppmToLevel, sensorRise, stepLevel, stepPhase, yawnAmount, type Phase } from './model';
import { Cloud } from './particles';
import { insideRect, layoutRoom, type RoomLayout } from './room';
import { drawBreathScene, leafMid, makeSprite, plantLeaves, type SceneState } from './scene';

interface Sim {
  level: number;
  phase: Phase;
  breath: number;
  prevSensor: number | null;
  windowOpen: boolean;
  windowT: number;
  glow: number;
  celebrate: number;
  yawn: number[];
  cloud: Cloud;
  goalFired: boolean;
}

const newSim = (): Sim => ({
  level: 0,
  phase: 'fill',
  breath: 0,
  prevSensor: null,
  windowOpen: false,
  windowT: 0,
  glow: 0,
  celebrate: -1,
  yawn: [0, 0, 0, 0],
  cloud: new Cloud(rng(7), typeof window !== 'undefined' && window.innerWidth < 700 ? 420 : 640),
  goalFired: false,
});

export default function Experience({ running, onGoal }: ExperienceProps) {
  const co2 = useProp('co2');
  const micRef = useRef(0);
  const [micOn, setMicOn] = useState(false);
  const pal = usePalette();
  const sim = useRef<Sim>(newSim());
  const sprite = useMemo(() => makeSprite(), []);
  const layout = useRef<{ key: string; L: RoomLayout } | null>(null);
  const hold = useRef(false);
  const [down, setDown] = useState(false);
  const [tried, setTried] = useState(false);
  const [hint, setHint] = useState('');
  const [win, setWin] = useState(false);
  const live = useRef({ co2, running, onGoal });
  live.current = { co2, running, onGoal };

  const kit = co2.source === 'kit' && co2.ready;

  const getLayout = (w: number, h: number) => {
    const key = `${Math.round(w)}x${Math.round(h)}`;
    if (!layout.current || layout.current.key !== key) layout.current = { key, L: layoutRoom(w, h, kit ? 80 : 134) };
    return layout.current.L;
  };

  const { ref } = useCanvas2D(
    (f) => {
      const S = sim.current;
      const { co2: c, running: run, onGoal: goal } = live.current;
      const L = getLayout(f.width, f.height);
      const dt = run ? f.dt : 0;
      const sensorKit = c.source === 'kit' && c.ready;

      // Input: the kit sensor adds to the room when its reading rises; touch and mic add while you breathe out.
      let sensorAdd = 0;
      if (sensorKit) {
        const lvl = ppmToLevel(c.value);
        if (S.prevSensor !== null) sensorAdd = sensorRise(S.prevSensor, lvl);
        S.prevSensor = lvl;
      } else {
        S.prevSensor = null;
      }
      const micAmount = micBreath(micRef.current);
      S.breath = breathEnvelope(S.breath, hold.current || micAmount > 0.05, dt);
      const breath = sensorKit ? 0 : S.breath * (hold.current ? 1 : micAmount);

      if (dt > 0) {
        S.level = stepLevel(S.level, { dt, breath, sensorAdd, windowOpen: S.windowOpen, plant: 1 });
        const next = stepPhase(S.phase, S.level);
        if (next !== S.phase) {
          S.phase = next;
          if (next === 'fresh') {
            S.celebrate = 0;
          }
        }
        if (S.celebrate >= 0) {
          S.celebrate += dt;
          if (S.celebrate > 1.4 && !S.goalFired) {
            S.goalFired = true;
            goal?.();
          }
        }
        S.windowT += ((S.windowOpen ? 1 : 0) - S.windowT) * (f.reduced ? 1 : 1 - Math.exp(-3.2 * dt));
        const leaves = plantLeaves(L).map((l) => leafMid(l));
        S.cloud.step({ dt, time: f.time, level: S.level, breath, windowOpen: S.windowOpen, plant: 1, layout: L, leaves });
        S.glow = clamp(S.glow + S.cloud.absorbed * 0.07);
        S.cloud.absorbed = 0;
        S.glow *= Math.exp(-0.7 * dt);
        L.students.forEach((st, i) => {
          const t = yawnAmount(S.level, st.personality);
          const cur = S.yawn[i] ?? 0;
          S.yawn[i] = cur + (t - cur) * (1 - Math.exp(-2.4 * dt));
        });
      }

      const scene: SceneState = {
        level: S.level,
        windowOpen: S.windowT,
        phase: S.phase,
        plantGlow: S.glow,
        celebrate: S.celebrate,
        yawn: S.yawn,
        blow: breath,
        invite: S.phase === 'clear' && !S.windowOpen,
        font: pal.font,
      };
      drawBreathScene(f.ctx, f.width, f.height, L, scene, S.cloud.ps, sprite, f.time);

      const h = S.phase === 'fresh' && S.level < 0.4 ? 'Room is fresh!' : S.phase === 'fill' ? (sensorKit ? 'Breathe on the sensor' : '') : S.windowOpen ? 'Fresh air coming in' : 'Tap the window';
      setHint((prev) => (prev === h ? prev : h));
      const w = S.phase === 'fresh' && S.level < 0.4;
      setWin((prev) => (prev === w ? prev : w));
    },
    { running },
  );

  const toggleWindow = useCallback(() => {
    if (!live.current.running) return;
    sim.current.windowOpen = !sim.current.windowOpen;
  }, []);

  const onCanvasDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const L = layout.current?.L;
    if (!L) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const pad = 14;
    if (insideRect({ x: L.win.x - pad, y: L.win.y - pad, w: L.win.w + pad * 2, h: L.win.h + pad * 2 }, x, y)) toggleWindow();
  };

  const startHold = () => {
    hold.current = true;
    setDown(true);
    setTried(true);
  };
  const endHold = () => {
    hold.current = false;
    setDown(false);
  };
  useEffect(() => {
    if (!running) endHold();
  }, [running]);

  // Once the fill phase is over the hint says "Tap the window"; the breathing controls step aside until a refill.
  const showHold = !kit && hint !== 'Tap the window';
  const showHint = hint !== '' && !(showHold && sim.current.phase === 'fill');
  // The button can leave the screen mid-press, taking its pointer-up with it: stop breathing when it goes.
  useEffect(() => {
    if (!showHold) endHold();
  }, [showHold]);

  return (
    <div className="air-stage">
      <canvas ref={ref} onPointerDown={onCanvasDown} aria-label="Classroom filling with breath" role="img" />
      <button
        type="button"
        className="sr-only"
        aria-pressed={sim.current.windowOpen}
        onClick={toggleWindow}
        style={{ position: 'absolute', left: 0, top: 0 }}
      >
        Open window
      </button>
      {micOn && <MicListener level={micRef} />}
      <div className="air-bar">
        {showHint && (
          <div className="air-hint" key={hint} data-tone={win ? 'win' : undefined} aria-live="polite">
            {hint}
          </div>
        )}
        {showHold && (
          <div className="air-row">
            <button
              type="button"
              className="air-hold"
              data-down={down}
              data-invite={!tried}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                startHold();
              }}
              onPointerUp={endHold}
              onPointerCancel={endHold}
              onKeyDown={(e) => {
                if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) startHold();
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') endHold();
              }}
              onBlur={endHold}
            >
              Hold to breathe
            </button>
            <button
              type="button"
              className="air-icon"
              data-on={micOn}
              aria-label="Blow into mic"
              aria-pressed={micOn}
              onClick={() => setMicOn((v) => !v)}
            >
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="3" width="6" height="12" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Mounted only while the child chooses to blow into the phone mic, so no permission is asked before then. */
function MicListener({ level }: { level: React.MutableRefObject<number> }) {
  const sound = useProp('sound');
  useEffect(() => {
    void sound.requestPhone();
    return () => {
      level.current = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  level.current = sound.source === 'phone' ? sound.normalized : 0;
  return null;
}
