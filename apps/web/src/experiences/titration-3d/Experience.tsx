// A titration as a lab lesson, live in 3D (titrationLesson.ts): the lab sheet on the left walks through the steps,
// each done in the scene; the pH of the flask, and its curve against the sodium hydroxide added, stand on the right.
// The reagents stand in the row along the bottom (_shared/ReagentStrip): button 1 steps along it, a tap chooses.
// Using the chosen reagent: tilt the board, or hold the on-screen button or Space. It does the current step if it is
// that step's reagent (the pipette runs out, a drop of indicator falls, the burette fills, the tap opens). Shaking the
// board, a drag on the picture or S swirls the flask. The end point notes itself once the pale pink has stayed after
// a swirl with nothing more added; Enter or the on-screen button note it at once. The board has button 1 only.
import { useEffect, useRef, useState } from 'react';
import { useCompact, useReducedMotion } from '../../design/media';
import { useLocale, useT } from '../../i18n';
import { useProp } from '../../props';
import { useBoard } from '../_handson/board/useBoard';
import type { ExperienceProps } from '../registry';
import '../_friend3d/lab.css';
import './titration.css';
import { REAGENTS, titrationFeedback } from './feedback';
import { LessonPanel } from '../_shared/LessonPanel';
import { ReagentStrip } from '../_shared/ReagentStrip';
import { StepTracker } from '../_shared/lesson';
import { usePanelInset } from '../_shared/usePanelInset';
import { NONE, ReagentPick } from '../_shared/reagentStrip';
import { titrationMessages } from './messages';
import { drawPhCurve } from './plot';
import { LASTS_S, NEEDS, TITR_STEPS, applyOf, canRecord, errorShare, pinkStays, runOf, stepDone, table, type Run, type TitrStep } from './titrationLesson';
import { PHENOLPHTHALEIN, Titration, curvePoints, randomRecipe, randomStart, shadeOf, type Recipe, type Shade } from './titrationModel';
import { TitrationScene, fallSeconds } from './titrationScene';

// How the hands drive it (controls, not chemistry):
// Held, the button opens the tap from a fast drip (STREAM drops a second) to wide open (STREAM_MAX, about 1 mL/s)
// over RAMP_S seconds, so the bulk goes in quickly and a short press is still a drop or two.
const STREAM = 3;
const STREAM_MAX = 20;
const RAMP_S = 3;
// The board's tilt turns the tap, by the Hands-on Lab's titration rule (engine.js TAP_FROM, TAP_SPAN): shut up to
// TAP_FROM degrees, fully open (STREAM_MAX) TAP_SPAN degrees further, the flow going as the square so a slight tilt
// gives single drops.
// Past TAP_FROM the board also uses the other reagents, once per tilt.
const TAP_FROM = 20;
const TAP_SPAN = 60;
const SWIRL_HOLD = 0.5; // s: a swirl passes through rest twice a turn, so it is held this long
const DRAG_FADE = 0.15; // s: a drag's swirl fades this fast once the pointer stops

interface Snapshot {
  step: number;
  acidMl: number;
  indicator: number;
  filled: boolean;
  start: number;
  reading: number;
  landed: number;
  ph: number;
  shade: Shade;
  pinkFor: number;
  empty: boolean;
  runs: Run[];
  refused: TitrStep | null;
}

export default function Experience({ running }: ExperienceProps) {
  // Nothing heavy (WebGL, the scene) is made before the first Start.
  const [started, setStarted] = useState(running);
  useEffect(() => {
    if (running) setStarted(true);
  }, [running]);
  return started ? <Bench running={running} /> : <div className="f3d titr" />;
}

const newRun = (r: Recipe) => new Titration(r, fallSeconds(r.vAcid), randomStart());

function Bench({ running }: ExperienceProps) {
  const t = useT(titrationMessages);
  const { formatNumber } = useLocale();
  const compact = useCompact();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const curve = useRef<HTMLCanvasElement>(null);
  const lessonEl = useRef<HTMLElement>(null);
  const phEl = useRef<HTMLElement>(null);
  const controlsEl = useRef<HTMLDivElement>(null);
  const button = useProp('button');
  const shake = useProp('shake');
  const tilt = useProp('tilt');
  const inputs = useRef({ button, shake, tilt });
  inputs.current = { button, shake, tilt };
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  // the lesson: one unknown acid, a run on it at a time, the runs noted so far
  const lab = useRef<{ recipe: Recipe; m: Titration; steps: StepTracker<TitrStep>; runs: Run[]; recorded: boolean; refused: TitrStep | null; clock: number }>(null!);
  if (!lab.current) {
    const recipe = randomRecipe();
    lab.current = { recipe, m: newRun(recipe), steps: new StepTracker(TITR_STEPS), runs: [], recorded: false, refused: null, clock: 0 };
  }
  // what the hands do, read by the loop every frame
  const hand = useRef({ screen: false, key: false, tapped: false, keySwirl: false, drag: 0, wasDown: false, held: 0, acc: 0, swirl: 0, record: false });
  const pick = useRef(new ReagentPick(REAGENTS.length)).current;
  const [picked, setPicked] = useState(NONE);
  const scene = useRef<TitrationScene | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const actions = useRef({ another: () => {}, newAcid: () => {} });
  const { show, off } = useBoard();

  actions.current.another = () => {
    const L = lab.current;
    L.m = newRun(L.recipe);
    L.steps.reset();
    L.recorded = false;
    L.refused = null;
    hand.current.acc = hand.current.held = 0;
  };
  actions.current.newAcid = () => {
    const L = lab.current;
    L.recipe = randomRecipe();
    L.runs = [];
    actions.current.another();
  };

  useEffect(() => {
    const sc = new TitrationScene(canvas.current!, (dt) => {
      const h = hand.current;
      const L = lab.current;
      const { button: b, shake: sh, tilt: tl } = inputs.current;
      L.clock += dt;
      // button 1 chooses the reagent
      if (pick.button(b.read().value > 0.5)) setPicked(pick.index);
      const reagent = pick.chosen ? REAGENTS[pick.index]!.id : null;
      // swirl: the board's shake, a drag or the S key
      let want = h.keySwirl ? 1 : h.drag;
      h.drag *= Math.exp(-dt / DRAG_FADE);
      const sr = sh.read();
      if (sr.source !== 'touch') want = Math.max(want, sr.value);
      h.swirl = Math.max(Math.min(1, want), h.swirl * Math.exp(-dt / SWIRL_HOLD));
      // using the reagent: the screen, the keyboard, or the board tilted (not while it is being swirled)
      const tr = tl.read();
      const board = tr.source !== 'touch' && h.swirl < 0.05 ? Math.min(1, Math.max(0, (tr.value - TAP_FROM) / TAP_SPAN)) : 0;
      // a press shorter than a frame still counts: `tapped` holds it until a frame has seen it
      const down = reagent !== null && (h.screen || h.key || h.tapped || board > 0);
      h.tapped = false;
      const step = L.steps.current;
      const act = reagent ? applyOf(step, reagent) : 'none';
      let m = L.m;
      if (down && !h.wasDown) {
        if (act === 'another') {
          actions.current.another();
          m = L.m;
          m.pipetteIn();
        } else if (act === 'pipette') m.pipetteIn();
        else if (act === 'indicator') m.addIndicator();
        else if (act === 'fill') m.fillBurette();
        else if (act === 'tap' && !L.recorded) m.addDrop();
        L.refused = act === 'wrong' ? step : null;
        h.acc = h.held = 0;
      } else if (down && act === 'tap' && !L.recorded) {
        // held: a stream from the screen or keyboard that opens up the longer it is held, a flow by the tilt from the board
        h.held += dt;
        const rate = h.screen || h.key ? STREAM + (STREAM_MAX - STREAM) * Math.min(1, h.held / RAMP_S) : STREAM_MAX * board * board;
        h.acc += dt * rate;
        while (h.acc >= 1) {
          h.acc -= 1;
          m.addDrop();
        }
      }
      // the "this step needs ..." hint lasts until the step changes or its reagent is chosen
      if (L.refused !== null && (step !== L.refused || (step !== null && reagent === NEEDS[step]))) L.refused = null;
      h.wasDown = down;
      const landed = m.step(dt, h.swirl);
      // the end point: noted by hand, or by itself once the pink has stayed
      if (canRecord(step) && !L.recorded && (h.record || pinkStays(m))) {
        L.recorded = true;
        L.runs = [...L.runs, runOf(m)];
      }
      h.record = false;
      L.steps.update((id) => stepDone(id, m, L.recorded), L.clock);
      const flask = m.flaskColour;
      show(titrationFeedback({ reading: m.reading, flask, cloud: m.cloud, cloudPh: m.cloudPh, landed, swirl: h.swirl, stage: m.stage, empty: m.empty }));
      return {
        meniscus: m.meniscus,
        flaskMl: m.flaskMl,
        pipette: m.pipette,
        dropper: L.steps.current === 'indicator' || m.indicatorInAir.length > 0,
        dropperFalling: m.indicatorInAir,
        flask,
        cloudColour: m.cloudColour,
        cloud: m.cloud,
        swirl: reducedRef.current ? 0 : h.swirl,
        falling: m.inAir,
        tap: down && act === 'tap' && !L.recorded && !m.empty,
      };
    });
    sc.calm = reducedRef.current;
    scene.current = sc;

    // Drag on the picture to swirl; Space uses the reagent, S swirls, Enter notes the end point.
    const el = canvas.current!;
    let last: { x: number; y: number; t: number } | null = null;
    const pdown = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY, t: performance.now() };
      el.setPointerCapture(e.pointerId);
    };
    const pmove = (e: PointerEvent) => {
      if (!last) return;
      const now = performance.now();
      const dt = Math.max(1, now - last.t) / 1000;
      // one picture height a second is a full swirl
      const speed = Math.hypot(e.clientX - last.x, e.clientY - last.y) / el.clientHeight / dt;
      hand.current.drag = Math.max(hand.current.drag, Math.min(1, speed));
      last = { x: e.clientX, y: e.clientY, t: now };
    };
    const pup = () => (last = null);
    const keydown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLButtonElement) return; // a focused button keeps its keys
      if (e.key === ' ') {
        if (!e.repeat) hand.current.tapped = true;
        hand.current.key = true;
      }
      else if (e.key === 's' || e.key === 'S') hand.current.keySwirl = true;
      else if (e.key === 'Enter') hand.current.record = true;
      else return;
      e.preventDefault();
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.key === ' ') hand.current.key = false;
      else if (e.key === 's' || e.key === 'S') hand.current.keySwirl = false;
    };
    el.addEventListener('pointerdown', pdown);
    el.addEventListener('pointermove', pmove);
    el.addEventListener('pointerup', pup);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    return () => {
      el.removeEventListener('pointerdown', pdown);
      el.removeEventListener('pointermove', pmove);
      el.removeEventListener('pointerup', pup);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      sc.dispose();
      scene.current = null;
    };
  }, [show]);

  useEffect(() => {
    if (scene.current) scene.current.calm = reduced;
  }, [reduced]);

  // The loop and the numbers run only while the experiment does.
  useEffect(() => {
    scene.current?.run(running);
    if (!running) {
      off();
      return;
    }
    const id = setInterval(() => {
      const L = lab.current;
      const m = L.m;
      const ph = m.mixedPh;
      setSnap({
        step: L.steps.index,
        acidMl: m.acidMl,
        indicator: m.indicator,
        filled: m.filled,
        start: m.start,
        reading: m.reading,
        landed: m.landed,
        ph,
        shade: m.indicator > 0 && !Number.isNaN(ph) ? shadeOf(ph) : 'colourless',
        pinkFor: m.pinkFor,
        empty: m.filled && m.empty,
        runs: L.runs,
        refused: L.refused,
      });
      if (curve.current) drawPhCurve(curve.current, m.acidIn ? curvePoints(L.recipe, m.landed) : []);
    }, 60);
    return () => clearInterval(id);
  }, [running, off]);

  // The bench is framed in the room the panels leave: beside them on a wide screen, under them on a phone.
  usePanelInset({ root, lesson: lessonEl, readout: phEl, controls: controlsEl }, compact, (inset) => {
    if (scene.current) scene.current.inset = inset;
  });

  const L = lab.current;
  const s: Snapshot = snap ?? { step: 0, acidMl: 0, indicator: 0, filled: false, start: L.m.start, reading: 0, landed: 0, ph: Number.NaN, shade: 'colourless', pinkFor: 0, empty: false, runs: [], refused: null };
  const n1 = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
  const n2 = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  const n4 = { minimumFractionDigits: 4, maximumFractionDigits: 4 };
  const f2 = (v: number) => formatNumber(v, n2);
  const f4 = (v: number) => formatNumber(v, n4);
  const finished = s.step >= TITR_STEPS.length;
  const current = finished ? null : TITR_STEPS[s.step]!;
  const name = (step: TitrStep) => t(REAGENTS.find((r) => r.id === NEEDS[step])!.key);
  const choose = (i: number) => {
    pick.choose(i);
    setPicked(pick.index);
  };
  const holdApply = (on: boolean) => () => {
    hand.current.screen = on;
    if (on) hand.current.tapped = true;
  };

  // the steps, each with what was noted while doing it
  const notes: Record<TitrStep, string | undefined> = {
    acid: s.acidMl > 0 ? t('titr.note.acid', { v: f2(s.acidMl) }) : undefined,
    indicator: s.indicator === 1 ? t('titr.note.indicatorOne') : s.indicator > 1 ? t('titr.note.indicator', { n: s.indicator }) : undefined,
    fill: s.filled ? t('titr.note.fill', { v: f2(s.start) }) : undefined,
    titrate: s.landed > 0 ? t('titr.note.titrate', { v: f2(s.reading - s.start) }) : undefined,
    end: finished
      ? t('titr.note.end', { v: f2(s.runs[s.runs.length - 1]?.final ?? s.reading) })
      : s.pinkFor > 0
        ? t('titr.note.wait', { s: formatNumber(Math.min(LASTS_S, s.pinkFor), { maximumFractionDigits: 0 }), n: LASTS_S })
        : undefined,
  };
  const steps = TITR_STEPS.map((id, k) => ({ text: t(`titr.step.${id}`), note: notes[id], state: k < s.step ? ('done' as const) : k === s.step ? ('current' as const) : ('todo' as const) }));

  // the data table: the runs noted, and the run under way
  const tab = table(s.runs, L.recipe.cBase);
  const rows = tab.rows.map((r, i) => [String(i + 1), f2(r.vAcid), f2(r.start), f2(r.final), f2(r.used), f4(r.c)]);
  if (!finished) rows.push([String(s.runs.length + 1), s.acidMl > 0 ? f2(s.acidMl) : '–', s.filled ? f2(s.start) : '–', '–', '–', '–']);
  const foot = tab.rows.length > 1 ? [t('titr.mean'), '', '', '', f2(tab.meanUsed!), f4(tab.meanC!)] : undefined;

  // the conclusion, from the last run and the mean of all
  const last = tab.rows[tab.rows.length - 1];
  const verdict = last
    ? last.over === 0
      ? t('titr.result.spot')
      : last.over < 0
        ? t('titr.result.early')
        : last.over === 1
          ? t('titr.result.overOne')
          : t('titr.result.over', { n: last.over })
    : '';
  const conclusion =
    finished && last ? (
      <>
        <p className="mono">{t('titr.conc.calc', { v: f2(last.used), c: f4(last.c) })}</p>
        {tab.rows.length > 1 && <p>{t('titr.conc.mean', { n: tab.rows.length, c: f4(tab.meanC!) })}</p>}
        <p>{verdict}</p>
        <p>{t('titr.conc.check', { c: f4(L.recipe.cAcid), e: formatNumber(100 * errorShare(tab.meanC!, L.recipe.cAcid), { maximumFractionDigits: 1, signDisplay: 'exceptZero' }) })}</p>
      </>
    ) : undefined;

  // what the on-screen button does now
  const applyKey = current === 'acid' ? 'titr.apply.acid' : current === 'indicator' ? 'titr.apply.indicator' : current === 'fill' ? 'titr.apply.fill' : 'titr.apply.tap';
  const tapping = current === 'titrate' || current === 'end';
  const hint = finished
    ? t('titr.done')
    : picked === NONE
      ? t('titr.choose', { name: name(current ?? 'acid') })
      : s.refused
        ? t('titr.wrong', { name: name(s.refused) })
        : s.empty
          ? t('titr.empty')
          : t(button.source === 'touch' ? 'titr.hint' : 'titr.boardHint');
  const hasPh = !Number.isNaN(s.ph);

  return (
    <div ref={root} className={`f3d titr${compact ? ' compact' : ''}`}>
      <canvas ref={canvas} className="f3d-canvas" role="img" aria-label={t('titr.aria')} />

      <LessonPanel
        ref={lessonEl}
        compact={compact}
        title={t('titr.title')}
        aim={t('titr.aim')}
        principle={t('titr.principle')}
        equipment={t('titr.equipment')}
        steps={steps}
        observation={finished ? t('titr.obs.end') : t('titr.obs', { colour: t(`titr.colour.${s.shade}`) })}
        table={{ head: [t('titr.col.run'), t('titr.col.vAcid'), t('titr.col.start'), t('titr.col.final'), t('titr.col.used'), t('titr.col.c')], rows, foot }}
        conclusion={conclusion}
        discussion={[t('titr.discuss.swirl'), t('titr.discuss.drop'), t('titr.discuss.repeat')]}
        cautions={[t('titr.care.corrosive'), t('titr.care.read'), t('titr.care.slow')]}
        actions={
          finished && (
            <>
              <button type="button" onClick={() => actions.current.another()}>
                {t('titr.another')}
              </button>
              <button type="button" onClick={() => actions.current.newAcid()}>
                {t('titr.newAcid')}
              </button>
            </>
          )
        }
      />

      <section ref={phEl} className="titr-ph" aria-label={t('titr.ph.meter')}>
        <small>{t('titr.ph.meter')}</small>
        <div className="titr-ph-value mono" aria-live="off">
          <span>{t('titr.ph')}</span>
          {hasPh ? f2(s.ph) : '–'}
        </div>
        {!hasPh && <small>{t('titr.ph.none')}</small>}
        <figure className="titr-curve">
          <figcaption>{t('titr.ph.curve')}</figcaption>
          <canvas ref={curve} aria-hidden="true" />
        </figure>
        <ul className="titr-legend">
          <li className="neutral">{t('titr.ph.neutral')}</li>
          <li className="range">{t('titr.ph.range', { from: formatNumber(PHENOLPHTHALEIN.from, n1), to: formatNumber(PHENOLPHTHALEIN.to, n1) })}</li>
        </ul>
      </section>

      <div ref={controlsEl} className="titr-controls">
        {hint && <p className="titr-hint">{hint}</p>}
        {!finished && (
          <>
            <button
              type="button"
              className="titr-apply"
              disabled={picked === NONE}
              onPointerDown={holdApply(true)}
              onPointerUp={holdApply(false)}
              onPointerLeave={holdApply(false)}
              onPointerCancel={holdApply(false)}
            >
              {t(applyKey)}
              {tapping && <small>{t('titr.apply.tapHold')}</small>}
            </button>
            <button type="button" className="titr-record" disabled={!canRecord(current)} onClick={() => (hand.current.record = true)}>
              {t('titr.record')}
            </button>
          </>
        )}
      </div>

      <ReagentStrip items={REAGENTS.map((r) => ({ name: t(r.key), color: r.color }))} selected={picked} onPick={choose} label={t('titr.reagents')} />
    </div>
  );
}
