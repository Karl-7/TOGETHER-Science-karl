import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D } from '../../sims/kit/useCanvas2D';
import { usePalette } from '../../sims/kit/palette';
import { useProp } from '../../props';
import { useBoard } from '../_handson/board/useBoard';
import { rng } from '../_air/util';
import '../_air/air.css';
import { MAX_PEOPLE, TIME_SCALE, bandOf, breathEnvelope, drowsiness, micBreath, ppmToLevel, stepPpm } from './model';
import { ALERT_EVERY, alertBeep, co2Lights, co2Screen, handBreath, nextPeople, ventilation } from './feedback';
import { Cloud } from './particles';
import { insideRect, layoutRoom, type RoomLayout } from './room';
import { drawBreathScene, leafMid, makeSprite, mouths, plantLeaves, type SceneState } from './scene';
import { Readout } from './Readout';

interface Sim {
  ppm: number;
  minutes: number;
  breath: number;
  windowT: number;
  cloud: Cloud;
}

const START_PPM = 620;

const newSim = (): Sim => ({
  ppm: START_PPM,
  minutes: 0,
  breath: 0,
  windowT: 0,
  cloud: new Cloud(rng(7), typeof window !== 'undefined' && window.innerWidth < 700 ? 240 : 320),
});

export default function Experience({ running }: ExperienceProps) {
  // The kit has no CO2 sensor: the distance sensor is your breath, the knob and shaking ventilate the room, button 1
  // adds a person, and the board shows the room's CO2 on its lights, speaker and screen.
  const dist = useProp('distance');
  const knob = useProp('knob');
  const shake = useProp('shake');
  const button = useProp('button');
  const board = useBoard();
  const alert = useRef({ above: false, since: 0, btn: false });
  const micRef = useRef(0);
  const [micOn, setMicOn] = useState(false);
  const pal = usePalette();
  const sim = useRef<Sim>(newSim());
  const hazeRef = useRef<HTMLCanvasElement>(null);
  const sprite = useMemo(() => makeSprite(), []);
  const layout = useRef<{ key: string; L: RoomLayout; leaves: { x: number; y: number }[] } | null>(null);
  const hold = useRef(false);
  const [down, setDown] = useState(false);
  const [tried, setTried] = useState(false);
  const [people, setPeople] = useState(2);
  const [windowOpen, setWindowOpen] = useState(false);
  const [plant, setPlant] = useState(true);
  const [plantNote, setPlantNote] = useState(false);
  const [ppm, setPpm] = useState(START_PPM);
  const lastShown = useRef(0);
  const live = useRef({ dist, knob, shake, button, board, running, people, windowOpen, plant });
  live.current = { dist, knob, shake, button, board, running, people, windowOpen, plant };

  const kit = dist.source === 'kit';

  const getLayout = (w: number, h: number) => {
    const key = `${Math.round(w)}x${Math.round(h)}`;
    if (!layout.current || layout.current.key !== key) {
      const L = layoutRoom(w, h);
      layout.current = { key, L, leaves: plantLeaves(L).map(leafMid) };
    }
    return layout.current;
  };

  const { ref } = useCanvas2D(
    (f) => {
      const S = sim.current;
      const { dist: dp, knob: kp, shake: sp, button: bp, board: bd, running: run, plant: hasPlant } = live.current;
      const { L, leaves } = getLayout(f.width, f.height);
      const dt = run ? f.dt : 0;
      const onBoard = dp.read().source === 'kit';
      const open = live.current.windowOpen;
      let n = live.current.people;
      if (onBoard) {
        const down = bp.read().normalized > 0.5;
        if (down && !alert.current.btn) {
          n = nextPeople(n);
          setPeople(n);
          live.current.people = n;
        }
        alert.current.btn = down;
      }

      // Touch and mic add hard breathing from you; the kit measures the real room instead.
      const micAmount = micBreath(micRef.current);
      if (onBoard) S.breath += (handBreath(dp.read().normalized) - S.breath) * (1 - Math.exp(-6 * dt));
      else S.breath = breathEnvelope(S.breath, hold.current || micAmount > 0.05, dt);
      const breath = onBoard ? S.breath : S.breath * (hold.current ? 1 : micAmount);
      const openTarget = onBoard ? Math.max(open ? 1 : 0, ventilation(kp.read().normalized, sp.read().normalized)) : open ? 1 : 0;

      if (dt > 0) {
        S.minutes += (dt * TIME_SCALE) / 60;
        S.windowT += (openTarget - S.windowT) * (f.reduced ? 1 : 1 - Math.exp(-3.2 * dt));
        S.ppm = stepPpm(S.ppm, { dt, people: n, breath, windowOpen: S.windowT, plant: hasPlant });
        S.cloud.step({
          dt,
          time: f.time,
          level: ppmToLevel(S.ppm),
          breath,
          windowOpen: S.windowT,
          plant: hasPlant,
          layout: L,
          leaves: hasPlant ? leaves : [],
          mouths: mouths(L, n),
        });
      }

      const scene: SceneState = {
        ppm: S.ppm,
        level: ppmToLevel(S.ppm),
        windowOpen: S.windowT,
        people: n,
        plant: hasPlant,
        breath,
        drowsy: drowsiness(S.ppm),
        font: pal.font,
        minutes: S.minutes,
        reduced: f.reduced,
      };
      drawBreathScene(f.ctx, f.width, f.height, L, scene, S.cloud.ps, sprite, f.time, hazeRef.current);

      if (run && onBoard) {
        alert.current.since += f.dt;
        const a = alertBeep(S.ppm, alert.current.above, alert.current.since);
        if (a.beep) alert.current.since = 0;
        alert.current.above = a.above;
        bd.show({ lights: co2Lights(S.ppm), beep: a.beep ?? undefined, screen: co2Screen(S.ppm, n) });
      }

      // The readout ticks a few times a second, which is as fast as a real monitor and cheap for React.
      if (f.time - lastShown.current > 0.25 || f.dt === 0) {
        lastShown.current = f.time;
        const shown = Math.round(S.ppm / 5) * 5;
        setPpm((p) => (p === shown ? p : shown));
      }
    },
    { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.5 : 2 },
  );

  useEffect(() => {
    if (!running) board.off();
  }, [running, board]);

  const toggleWindow = useCallback(() => {
    if (!live.current.running) return;
    setWindowOpen((v) => !v);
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

  const showHold = !kit;
  // The button can leave the screen mid-press, taking its pointer-up with it: stop breathing when it goes.
  useEffect(() => {
    if (!showHold) endHold();
  }, [showHold]);

  useEffect(() => {
    if (!plantNote) return;
    const id = setTimeout(() => setPlantNote(false), 6000);
    return () => clearTimeout(id);
  }, [plantNote]);

  const hint = windowOpen
    ? ppm > 680
      ? 'Outdoor air is diluting the CO₂'
      : 'Close to outdoor air'
    : plantNote
      ? 'One plant takes up far less CO₂ than one person breathes out'
      : ppm >= 1200
        ? kit
          ? 'Turn the knob or shake the board to air the room'
          : 'Open the window to air the room'
        : kit
          ? 'Breathe out close to the sensor'
          : !tried
            ? 'Hold to breathe, or add people'
            : '';

  return (
    <div className="air-stage air-stage--room">
      <canvas ref={ref} onPointerDown={onCanvasDown} aria-label="A room with people at a table and a window" role="img" />
      <canvas ref={hazeRef} className="air-haze" aria-hidden="true" />
      <Readout ppm={ppm} band={bandOf(ppm)} />
      {micOn && <MicListener level={micRef} />}
      <div className="air-bar">
        {hint && (
          <div className="air-hint" key={hint} aria-live="polite">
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
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="3" width="6" height="12" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </button>
          </div>
        )}
        <div className="air-row">
          {!kit && (
            <div className="air-step" role="group" aria-label="People in the room">
              <button type="button" aria-label="Remove a person" disabled={people <= 1} onClick={() => setPeople((p) => Math.max(1, p - 1))}>
                −
              </button>
              <span aria-live="polite">
                {people} {people === 1 ? 'person' : 'people'}
              </span>
              <button type="button" aria-label="Add a person" disabled={people >= MAX_PEOPLE} onClick={() => setPeople((p) => Math.min(MAX_PEOPLE, p + 1))}>
                +
              </button>
            </div>
          )}
          <button type="button" className="air-chip" aria-pressed={windowOpen} onClick={toggleWindow}>
            Open window
          </button>
          {!kit && (
            <button
              type="button"
              className="air-chip"
              aria-pressed={plant}
              onClick={() => {
                setPlant(!plant);
                setPlantNote(!plant);
              }}
            >
              Plant
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Mounted only while the player chooses to blow into the phone mic, so no permission is asked before then. */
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
