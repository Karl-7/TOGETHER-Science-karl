// The chemical traffic light as a lab lesson, live in 3D (lightLesson.ts): the lab sheet on the left walks through
// the steps, each done in the scene; what is in the flask stands on the right. The reagents stand in the row along
// the bottom (_shared/ReagentStrip): button 1 steps along it, a tap chooses. A solution the step needs is measured
// into the cylinder, and tilting the board (or a drag, the scroll wheel, the arrow keys, the held Pour button) pours
// it; the dye goes in from the dropper, a drop per tilt of the board (or per press of Space or the button). Shaking
// the board (or holding the Shake button or S) shakes the flask and lets air in. The board has button 1 only.
import { useEffect, useRef, useState } from 'react';
import { useCompact, useReducedMotion } from '../../design/media';
import { useLocale, useT } from '../../i18n';
import { useProp } from '../../props';
import { useBoard } from '../_handson/board/useBoard';
import type { ExperienceProps } from '../registry';
import '../_friend3d/lab.css';
import './pour.css';
import { LessonPanel } from '../_shared/LessonPanel';
import { ReagentStrip } from '../_shared/ReagentStrip';
import { SeenLog, StepTracker } from '../_shared/lesson';
import { NONE, ReagentPick } from '../_shared/reagentStrip';
import { usePanelInset } from '../_shared/usePanelInset';
import { CLEAR, flaskColour } from './dye';
import { REAGENTS, pourFeedback, toSrgb } from './feedback';
import { DOSE_ML, DYE_DROPS, LIGHT_STEPS, NEEDS, lightApplyOf, lightStepDone, observations, type LightReagent, type LightStep, type ObservationRow } from './lightLesson';
import { lightMessages } from './messages';
import { DROP_ML, MAX_TILT, type Shade } from './pourPhysics';
import { DROPPER_TIP, PourScene, type PourTelemetry } from './pourScene';
import { Sound } from './sound';

const rad = (deg: number) => (deg * Math.PI) / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// The sensor trembles in the hand. The vial follows it like a weight on a soft spring: quick enough to feel
// like your hand, too heavy to shake. Raise SMOOTH for a snappier vial, lower it for a calmer one.
const SMOOTH = 7; // 1/s
const DEAD = 0.35; // degrees of tremble that are ignored outright
// How the hands drive it (controls, not chemistry): the held Pour button tips the cylinder this fast (deg/s), and
// a cylinder nobody holds is stood back up this fast; past DRIP_FROM degrees of the board's tilt the dropper lets one
// drop go (the Hands-on Lab's titration tap opens there too).
const TIP_RATE = 45;
const STAND_RATE = 120;
const DRIP_FROM = 20;

interface Snapshot {
  step: number;
  tel: PourTelemetry | null;
  flaskMl: number;
  drops: number;
  rows: ObservationRow[];
  refused: LightStep | null;
}

export default function Experience({ running }: ExperienceProps) {
  // Nothing heavy (WebGL, the model, the physics) is made before the first Start.
  const [started, setStarted] = useState(running);
  useEffect(() => {
    if (running) setStarted(true);
  }, [running]);
  return started ? <Stage running={running} /> : <div className="f3d pour" />;
}

function Stage({ running }: ExperienceProps) {
  const t = useT(lightMessages);
  const { formatNumber } = useLocale();
  const compact = useCompact();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lessonEl = useRef<HTMLElement>(null);
  const flaskEl = useRef<HTMLElement>(null);
  const controlsEl = useRef<HTMLDivElement>(null);
  // The vial's angle from the board (or the phone), in degrees, as it comes: the spring below does the smoothing.
  const tilt = useProp('tilt', { min: 0, max: (MAX_TILT * 180) / Math.PI, raw: true });
  const button = useProp('button');
  const shake = useProp('shake');
  const inputs = useRef({ tilt, button, shake });
  inputs.current = { tilt, button, shake };
  const pick = useRef(new ReagentPick(REAGENTS.length)).current;
  const [picked, setPicked] = useState(NONE);
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [sound, setSound] = useState(false);
  const scene = useRef<PourScene | null>(null);
  // the lesson: its steps, the colours seen during each, and what is in the cylinder
  const lab = useRef({ steps: new StepTracker(LIGHT_STEPS), seen: new SeenLog<LightStep, Shade>(), loaded: null as LightReagent | null, refused: null as LightStep | null, clock: 0 });
  // values the animation loop reads every frame
  const hand = useRef({ tilt: 0, speed: 0, pour: false, shake: false, tapped: false, was: false });
  const audio = useRef<Sound | null>(null);
  const latest = useRef<PourTelemetry | null>(null);
  const again = useRef(() => {});
  // The board shows the flask too: its colour on the lights, the stream on the speaker (see feedback.ts).
  const { show, off } = useBoard();

  useEffect(() => {
    let prev = performance.now();
    const sc = new PourScene(canvas.current!, (tel) => {
      latest.current = tel;
      const h = hand.current;
      const L = lab.current;
      const w = sc.world;
      const now = performance.now();
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      L.clock += dt;
      const { tilt: tl, button: b, shake: sh } = inputs.current;
      if (pick.button(b.read().value > 0.5)) setPicked(pick.index);
      const reagent = pick.chosen ? REAGENTS[pick.index]!.id : null;
      const step = L.steps.current;
      const act = reagent ? lightApplyOf(step, reagent) : 'none';
      // the solution the step needs is measured into the empty cylinder as soon as it is chosen
      if (act === 'pour' && L.loaded !== reagent && w.state === 'done') {
        w.fillVial(DOSE_ML);
        L.loaded = reagent;
      }
      const reading = tl.read();
      const board = reading.source !== 'touch';
      const tiltable = act === 'pour' && L.loaded === reagent && w.state !== 'done';
      if (!tiltable) {
        // nothing to pour: the cylinder stands on the bench whatever the board does
        h.tilt = Math.max(0, h.tilt - rad(STAND_RATE) * dt);
        h.speed = 0;
      } else if (board) {
        const raw = clamp(rad(reading.value), 0, MAX_TILT);
        const gap = raw - h.tilt;
        const pull = Math.sign(gap) * Math.max(0, Math.abs(gap) - rad(DEAD));
        h.speed += (SMOOTH * SMOOTH * pull - 2 * SMOOTH * h.speed) * dt;
        h.tilt = clamp(h.tilt + h.speed * dt, 0, MAX_TILT);
      } else if (h.pour) h.tilt = clamp(h.tilt + rad(TIP_RATE) * dt, 0, MAX_TILT);
      w.hand = h.tilt;
      // a drop of dye for each press, or each tilt of the board past DRIP_FROM
      const down = h.tapped || h.pour || (board && reading.value > DRIP_FROM);
      h.tapped = false;
      if (down && !h.was) {
        if (act === 'drip') w.drip(DROPPER_TIP.x, DROPPER_TIP.y);
        L.refused = act === 'wrong' ? step : null;
      }
      h.was = down;
      // the "this step needs ..." hint lasts until the step changes or its reagent is chosen
      if (L.refused !== null && (step !== L.refused || (step !== null && reagent === NEEDS[step]))) L.refused = null;
      // shaking: the board's shake, or the held button or S
      const sr = sh.read();
      w.shake = Math.max(h.shake ? 1 : 0, sr.source !== 'touch' ? sr.value : 0);
      sc.dropper = step === 'dye' || act === 'drip';
      // what was seen, and whether the step is done
      if (w.dyeMl > 0) L.seen.note(step, w.shade);
      L.steps.update((id) => lightStepDone(id, { loaded: L.loaded, poured: w.state === 'done', dyeMl: w.dyeMl, shade: w.shade }), L.clock);
      audio.current?.set(tel.q);
      show(pourFeedback(tel));
    });
    sc.world.startMl = 0;
    sc.world.vol = 0;
    sc.calm = reducedRef.current;
    scene.current = sc;
    again.current = () => {
      const L = lab.current;
      sc.world.reset();
      sc.world.startMl = 0;
      sc.world.vol = 0;
      sc.world.theta = 0;
      hand.current.tilt = 0;
      L.steps.reset();
      L.seen.clear();
      L.loaded = null;
      L.refused = null;
    };

    // Drag, scroll or the arrow keys tip the cylinder when no board or phone is doing it; Space drops the dye; S shakes.
    const el = canvas.current!;
    const tip = (by: number) => (hand.current.tilt = clamp(hand.current.tilt + by, 0, MAX_TILT));
    let drag: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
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
      if ((e.key === ' ' || e.key === 'Enter') && e.target instanceof HTMLButtonElement) return; // a focused button keeps its keys
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') tip(rad(0.5));
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') tip(rad(-0.5));
      else if (e.key === ' ') {
        if (!e.repeat) hand.current.tapped = true;
      } else if (e.key === 's' || e.key === 'S') hand.current.shake = true;
      else return;
      e.preventDefault();
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.key === 's' || e.key === 'S') hand.current.shake = false;
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', keyup);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', keyup);
      sc.dispose();
      scene.current = null;
      audio.current?.close();
      audio.current = null;
    };
  }, [show]);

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
    const id = setInterval(() => {
      const L = lab.current;
      const w = scene.current?.world;
      if (!w) return;
      setSnap({ step: L.steps.index, tel: latest.current, flaskMl: w.flaskMl, drops: Math.round(w.dyeMl / DROP_ML), rows: observations(L.steps, L.seen), refused: L.refused });
    }, 60);
    return () => clearInterval(id);
  }, [running, off]);

  usePanelInset({ root, lesson: lessonEl, readout: flaskEl, controls: controlsEl }, compact, (inset) => {
    if (scene.current) scene.current.inset = inset;
  });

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
  };
  const hold = (k: 'pour' | 'shake', on: boolean) => () => {
    hand.current[k] = on;
    if (on && k === 'pour') hand.current.tapped = true;
  };

  const s: Snapshot = snap ?? { step: 0, tel: null, flaskMl: 0, drops: 0, rows: [], refused: null };
  const finished = s.step >= LIGHT_STEPS.length;
  const current = finished ? null : LIGHT_STEPS[s.step]!;
  const tel = s.tel;
  const tinted = (tel?.tint ?? 0) > 0;
  const shade = tel?.shade ?? 'yellow';
  const colourWord = (c: Shade | 'clear') => t(`light.colour.${c}`);
  const nowColour = tinted ? colourWord(shade) : colourWord('clear');
  const name = (r: LightReagent) => t(REAGENTS.find((x) => x.id === r)!.key);
  const reagent = picked === NONE ? null : REAGENTS[picked]!.id;
  const act = reagent ? lightApplyOf(current, reagent) : 'none';
  const need = current ? NEEDS[current] : undefined;

  const ml = (v: number) => formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const notes: Record<LightStep, string | undefined> = {
    glucose: s.flaskMl > 0 ? t('light.note.poured', { v: ml(Math.min(s.flaskMl, DOSE_ML)) }) : undefined,
    naoh: s.step >= 1 && s.flaskMl > DOSE_ML ? t('light.note.poured', { v: ml(s.flaskMl) }) : undefined,
    dye: s.drops === 1 ? t('light.note.dropOne') : s.drops > 1 ? t('light.note.drops', { n: s.drops }) : undefined,
    settle: undefined,
    gentle: undefined,
    hard: undefined,
    back: undefined,
  };
  if (current && !NEEDS[current]) notes[current] = t('light.note.colour', { colour: nowColour });
  const steps = LIGHT_STEPS.map((id, k) => ({
    text: t(`light.step.${id}`, { n: DYE_DROPS }),
    note: notes[id],
    state: k < s.step ? ('done' as const) : k === s.step ? ('current' as const) : ('todo' as const),
  }));
  const rows = s.rows.map((r) => [t(`light.row.${r.what}`), r.colours.map(colourWord).join(' → ') || '–', r.seconds === null ? '–' : formatNumber(r.seconds, { minimumFractionDigits: 1, maximumFractionDigits: 1 })]);
  const back = s.rows.find((r) => r.what === 'back');
  const conclusion = finished ? (
    <>
      <p>{t('light.conclusion')}</p>
      {back?.seconds != null && <p>{t('light.conclusion.time', { s: formatNumber(back.seconds, { maximumFractionDigits: 0 }) })}</p>}
    </>
  ) : undefined;

  const hint =
    need && picked === NONE
      ? t('light.choose', { name: name(need) })
      : s.refused && NEEDS[s.refused]
        ? t('light.wrong', { name: name(NEEDS[s.refused]!) })
        : current && !need && reagent
          ? t('light.flaskStep')
          : t(button.source === 'touch' ? 'light.hint' : 'light.boardHint');
  const [r, g, b] = toSrgb(tel ? flaskColour(...tel.dye, tel.tint) : CLEAR);

  return (
    <div ref={root} className={`f3d pour${compact ? ' compact' : ''}`}>
      <canvas ref={canvas} className="f3d-canvas" role="img" aria-label={t('light.aria')} />

      <LessonPanel
        ref={lessonEl}
        compact={compact}
        title={t('light.title')}
        aim={t('light.aim')}
        principle={t('light.principle')}
        equipment={t('light.equipment')}
        steps={steps}
        table={{ head: [t('light.col.what'), t('light.col.colours'), t('light.col.time')], rows }}
        conclusion={conclusion}
        discussion={[t('light.discuss.back'), t('light.discuss.sealed'), t('light.discuss.used')]}
        cautions={[t('light.care.naoh'), t('light.care.stopper')]}
        actions={
          <button type="button" onClick={() => again.current()}>
            {t('light.again')}
          </button>
        }
      />

      <section ref={flaskEl} className="light-flask" aria-label={t('light.flask')}>
        <div className="light-flask-head">
          <small>{t('light.flask')}</small>
          <button type="button" onClick={toggleSound} aria-pressed={sound}>
            {t('light.sound')} {sound ? t('light.on') : t('light.off')}
          </button>
        </div>
        <div className="light-colour">
          <i style={{ background: `rgb(${r} ${g} ${b})` }} aria-hidden="true" />
          {nowColour}
        </div>
        <div className="light-o2">
          <span>{t('light.oxygen')}</span>
          <b className="mono">{Math.round((tel?.oxygen ?? 0) * 100)} %</b>
          <i className="light-bar" aria-hidden="true">
            <i style={{ width: `${Math.round((tel?.oxygen ?? 0) * 100)}%` }} />
          </i>
        </div>
      </section>

      <div ref={controlsEl} className="light-controls">
        {hint && <p className="light-hint">{hint}</p>}
        {need && (
          <button
            type="button"
            className="light-apply"
            disabled={act !== 'pour' && act !== 'drip'}
            onPointerDown={hold('pour', true)}
            onPointerUp={hold('pour', false)}
            onPointerLeave={hold('pour', false)}
            onPointerCancel={hold('pour', false)}
          >
            {need === 'dye' ? t('light.apply.drip') : t('light.apply.pour')}
            {need !== 'dye' && <small>{t('light.apply.pourHold')}</small>}
          </button>
        )}
        {current && !need && (
          <button
            type="button"
            className="light-apply"
            onPointerDown={hold('shake', true)}
            onPointerUp={hold('shake', false)}
            onPointerLeave={hold('shake', false)}
            onPointerCancel={hold('shake', false)}
          >
            {t('light.shake')}
            <small>{t('light.shakeHold')}</small>
          </button>
        )}
      </div>

      <ReagentStrip items={REAGENTS.map((x) => ({ name: t(x.key), color: x.color }))} selected={picked} onPick={choose} label={t('light.reagents')} />
    </div>
  );
}
