// The chemical traffic light, live in 3D: tip the board like a vial and pour into a flask; the dye turns
// colour with the air the stream carries in. The scene, physics and look are the TOGETHER-Science teammates'
// (branch `pitch-video`, commit 6edd4a8, PourLab page); the board input is this app's `tilt` prop. The solution is
// chosen from the row along the bottom like every reagent (_shared/ReagentStrip): button 1 or a tap picks the vial
// up; with nothing chosen the vial stands on the bench.
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../design/media';
import { useProp } from '../../props';
import { useBoard } from '../_handson/board/useBoard';
import type { ExperienceProps } from '../registry';
import '../_friend3d/lab.css';
import './pour.css';
import { REAGENTS, pourFeedback } from './feedback';
import { ReagentStrip } from '../_shared/ReagentStrip';
import { NONE, ReagentPick } from '../_shared/reagentStrip';
import { PLOT_S, drawPlot, type Sample } from './plot';
import { MAX_TILT, VIAL, type Shade, type Target } from './pourPhysics';
import { PourScene, type PourTelemetry } from './pourScene';
import { Sound } from './sound';

const rad = (deg: number) => (deg * Math.PI) / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// The sensor trembles in the hand. The vial follows it like a weight on a soft spring: quick enough to feel
// like your hand, too heavy to shake. Raise SMOOTH for a snappier vial, lower it for a calmer one.
const SMOOTH = 7; // 1/s
const DEAD = 0.35; // degrees of tremble that are ignored outright

// What the page does by itself when nobody is touching it: a steady pour that turns the flask red,
// and the next time a fast one that turns it green. Returns the flow to aim for.
const tourFlow = (round: number) => (round % 2 ? 9 : 2.8);
// The colour to aim for: red first, which needs the most care, then green.
const targetOf = (round: number): Target => (round % 2 ? 'green' : 'red');
const JUDGE_S = 1.5; // the colour is read this long after the last drop

export default function Experience({ running }: ExperienceProps) {
  // Nothing heavy (WebGL, the model, the physics) is made before the first Start.
  const [started, setStarted] = useState(running);
  useEffect(() => {
    if (running) setStarted(true);
  }, [running]);
  return started ? <Stage running={running} /> : <div className="f3d pour yellow" />;
}

function Stage({ running }: ExperienceProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const plot = useRef<HTMLCanvasElement>(null);
  // The vial's angle from the board (or the phone), in degrees, as it comes: the spring below does the smoothing.
  const tilt = useProp('tilt', { min: 0, max: (MAX_TILT * 180) / Math.PI, raw: true });
  const tiltRef = useRef(tilt);
  tiltRef.current = tilt;
  const button = useProp('button');
  const buttonRef = useRef(button);
  buttonRef.current = button;
  const pick = useRef(new ReagentPick(REAGENTS.length)).current;
  const [picked, setPicked] = useState(NONE);
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const [tel, setTel] = useState<PourTelemetry | null>(null);
  const [round, setRound] = useState(0);
  const [verdict, setVerdict] = useState<Shade | null>(null);
  const [sound, setSound] = useState(false);
  const scene = useRef<PourScene | null>(null);
  // values the animation loop reads every frame
  const hand = useRef({ tilt: 0, touched: -1e9, round: 0, rest: 0, speed: 0, since: 0, verdict: null as Shade | null });
  const audio = useRef<Sound | null>(null);
  const history = useRef<Sample[]>([]);
  const again = useRef(() => {});
  const latest = useRef<PourTelemetry | null>(null);
  // The board shows the pour too: the flask on the lights, the stream on the speaker (see feedback.ts).
  const { show, off } = useBoard();

  useEffect(() => {
    let prev = performance.now();
    const sc = new PourScene(canvas.current!, (t) => {
      latest.current = t;
      const h = hand.current;
      const w = sc.world;
      const now = performance.now();
      if (Number.isNaN(h.touched)) h.touched = now;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      if (pick.button(buttonRef.current.read().value > 0.5)) setPicked(pick.index);
      const reading = tiltRef.current.read();
      if (!pick.chosen && reading.source !== 'touch') {
        // nothing chosen: the vial stands on the bench whatever the board does
        h.tilt = Math.max(0, h.tilt - rad(120) * dt);
        h.speed = 0;
      } else if (reading.source !== 'touch') {
        const raw = clamp(rad(reading.value), 0, MAX_TILT);
        const gap = raw - h.tilt;
        const pull = Math.sign(gap) * Math.max(0, Math.abs(gap) - rad(DEAD));
        h.speed += (SMOOTH * SMOOTH * pull - 2 * SMOOTH * h.speed) * dt;
        h.tilt = clamp(h.tilt + h.speed * dt, 0, MAX_TILT);
      } else if (!reducedRef.current && now - h.touched > 6000) {
        // nobody is here: pick the vial up, pour, wait for the colour to run back to yellow, then pour again
        if (!pick.chosen) {
          pick.choose(0);
          setPicked(pick.index);
        }
        if (t.state === 'done') {
          h.rest += dt;
          if (h.rest > 2.5 && w.yellow > 0.9) h.tilt = Math.max(0, h.tilt - rad(120) * dt);
        } else {
          h.rest = 0;
          if (h.tilt < rad(62)) h.tilt += rad(45) * dt;
          else {
            const aim = tourFlow(h.round);
            h.tilt += rad(clamp(aim / 1.9 + 1.6 * (aim - t.q), -8, 30)) * dt;
          }
        }
      }
      // the pour is judged by the colour the flask has just after the last drop
      h.since = t.state === 'done' ? h.since + dt : 0;
      if (h.since > JUDGE_S && !h.verdict) h.verdict = t.shade;
      // Stand the vial up after a pour and, once the flask is yellow again, it has been poured back.
      if (t.state === 'done' && w.theta < rad(12) && w.yellow > 0.9) {
        w.reset();
        if (h.verdict === targetOf(h.round)) h.round++; // a miss gets the same colour to try again
        h.verdict = null;
        history.current = [];
      }
      w.hand = h.tilt;
      audio.current?.set(t.q);
      show(pourFeedback(t, targetOf(h.round)));
      const pts = history.current;
      pts.push({ t: now / 1000, q: t.q, shade: t.shade });
      while (pts.length && pts[0]!.t < now / 1000 - PLOT_S) pts.shift();
    });
    sc.calm = reducedRef.current;
    scene.current = sc;
    again.current = () => {
      sc.world.reset();
      sc.world.theta = 0;
      hand.current.tilt = 0;
      if (hand.current.verdict === targetOf(hand.current.round)) hand.current.round++;
      hand.current.verdict = null;
      history.current = [];
    };

    // Drag, scroll or the arrow keys tip the vial when no board or phone is doing it.
    const el = canvas.current!;
    const touch = () => (hand.current.touched = performance.now());
    const tip = (by: number) => {
      touch();
      if (!pick.chosen) return; // nothing in the hand to tip
      hand.current.tilt = clamp(hand.current.tilt + by, 0, MAX_TILT);
    };
    let drag: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
      touch();
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      tip(rad(((e.clientY - drag.y + (e.clientX - drag.x)) / el.clientHeight) * 110));
      drag = { x: e.clientX, y: e.clientY };
    };
    const up = () => (drag = null);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      tip(rad(e.deltaY * 0.03));
    };
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') tip(rad(0.5));
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') tip(rad(-0.5));
      else if (e.key === 'r' || e.key === 'R') {
        again.current();
        touch();
      } else return;
      e.preventDefault();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
      sc.dispose();
      scene.current = null;
      audio.current?.close();
      audio.current = null;
    };
  }, []);

  useEffect(() => {
    if (scene.current) scene.current.calm = reduced;
  }, [reduced]);

  // The loop, the numbers and the sound run only while the experiment does.
  useEffect(() => {
    scene.current?.run(running);
    if (!running) {
      audio.current?.set(0);
      off();
      return;
    }
    // the page's own pour waits for a moment of nobody touching from the run's first frame (the scene may still be
    // loading now), so a run starts with nothing chosen, as every page does
    hand.current.touched = Number.NaN;
    const id = setInterval(() => {
      if (!latest.current) return;
      setTel(latest.current);
      setRound(hand.current.round);
      setVerdict(hand.current.verdict);
      if (plot.current) drawPlot(plot.current, history.current, performance.now() / 1000, targetOf(hand.current.round));
    }, 60);
    return () => clearInterval(id);
  }, [running, off]);

  const toggleSound = () => {
    if (audio.current) {
      audio.current.close();
      audio.current = null;
    } else audio.current = new Sound();
    setSound(!sound);
  };

  const choose = (i: number) => {
    pick.choose(i);
    setPicked(pick.index);
    hand.current.touched = performance.now();
    if (!pick.chosen) hand.current.tilt = 0;
  };
  const touchDriven = tilt.source === 'touch';
  const state = tel?.state ?? 'idle';
  const shade = tel?.shade ?? 'yellow';
  const word = { yellow: 'Yellow · no oxygen', red: 'Red · a little oxygen', green: 'Green · plenty of oxygen' }[shade];
  const q = state === 'done' ? 0 : (tel?.q ?? 0);
  const target = targetOf(round);
  const how = { red: 'a steady pour, not too slow and not too fast', green: 'a fast pour' }[target];
  const hit = verdict === target;
  const why = verdict === 'yellow' || (verdict === 'red' && target === 'green') ? 'The pour was too slow: not enough air went in.' : 'The pour was too fast: too much air went in.';

  return (
    <div className={`f3d pour ${shade}`}>
      <canvas ref={canvas} className="f3d-canvas" role="img" aria-label="A vial of yellow solution being poured into a flask" />

      <button type="button" className="f3d-btn" onClick={toggleSound} aria-pressed={sound}>
        Sound {sound ? 'on' : 'off'}
      </button>

      <div className="f3d-state">
        <div className="pour-goal">
          <span>
            Turn it <b className={target}>{target}</b>
          </span>
          <small>{how}</small>
        </div>
        <div className="f3d-word">{word}</div>
        <div className="f3d-force mono">
          {q >= 10 ? q.toFixed(0) : q.toFixed(1)}
          <span>ml/s</span>
        </div>
        <dl className="f3d-read mono">
          <div>
            <dt>Tilt</dt>
            <dd>{tel ? Math.round(tel.tilt) : '–'}°</dd>
          </div>
          <div>
            <dt>Oxygen</dt>
            <dd>{Math.round((tel?.oxygen ?? 0) * 100)}%</dd>
          </div>
          <div>
            <dt>Poured</dt>
            <dd>
              {(tel?.poured ?? 0).toFixed(1)} <small>of {VIAL.start} ml</small>
            </dd>
          </div>
        </dl>
      </div>

      {state === 'done' && (
        <div className="pour-result" role="status">
          {verdict ? (
            <>
              <strong className={hit ? 'pour-hit' : 'pour-miss'}>{hit ? `${target === 'red' ? 'Red' : 'Green'}. That was the right pour.` : `Aimed for ${target}, got ${verdict}.`}</strong>
              <p>{hit ? 'Now watch it run back to yellow as the glucose uses up the oxygen.' : `${why} Stand the vial up and try again when the flask is yellow.`}</p>
            </>
          ) : (
            <p>Reading the colour…</p>
          )}
          <button type="button" className="f3d-btn solid" onClick={() => again.current()}>
            {hit ? 'Next colour' : 'Try again'}
          </button>
        </div>
      )}

      <figure className="f3d-plot">
        <figcaption className="mono">Flow (ml/s) · stay in the band</figcaption>
        <canvas ref={plot} aria-hidden="true" />
      </figure>

      {picked === NONE ? (
        <p className="f3d-hint mono">Press button 1 or tap the solution below to pick the vial up</p>
      ) : (
        touchDriven && <p className="f3d-hint mono">Drag down or scroll: tilt · Arrow keys: fine tilt · R: pour again</p>
      )}

      <ReagentStrip items={REAGENTS} selected={picked} onPick={choose} label="Reagents" />
    </div>
  );
}
