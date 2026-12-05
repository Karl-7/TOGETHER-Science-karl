// A titration, live in 3D: sodium hydroxide from a burette into hydrochloric acid with phenolphthalein. The sodium
// hydroxide is chosen from the row along the bottom like every reagent (_shared/ReagentStrip): button 1 steps along
// it, a tap chooses; with nothing chosen no drop falls. Tilting the board opens the burette's tap, shaking it swirls
// the flask; its second button, if it has one, records the end point. Without a board: the on-screen button or Space
// for drops, a drag or S to swirl.
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../design/media';
import { useLocale, useT } from '../../i18n';
import { useProp } from '../../props';
import { useBoard } from '../_handson/board/useBoard';
import type { ExperienceProps } from '../registry';
import '../_friend3d/lab.css';
import './titration.css';
import { REAGENTS, titrationFeedback, toSrgb } from './feedback';
import { ReagentStrip } from '../_shared/ReagentStrip';
import { NONE, ReagentPick } from '../_shared/reagentStrip';
import { titrationMessages } from './messages';
import { drawCurve } from './plot';
import { DROP_ML, Titration, acidFrom, equivalence, phenolphthaleinColour, randomRecipe, type Stage } from './titrationModel';
import { TitrationScene, fallSeconds } from './titrationScene';

// How the hands drive it (controls, not chemistry):
const STREAM = 3; // drops per second while the drop button is held, or the board tilted fully: a tap opened to a fast drip
// The board's tilt turns the tap, by the Hands-on Lab's titration rule (engine.js TAP_FROM, TAP_SPAN): shut up to
// TAP_FROM degrees, fully open TAP_SPAN degrees further, the flow going as the square so a slight tilt gives single drops.
const TAP_FROM = 20;
const TAP_SPAN = 60;
const SWIRL_HOLD = 0.5; // s: a swirl passes through rest twice a turn, so it is held this long
const DRAG_FADE = 0.15; // s: a drag's swirl fades this fast once the pointer stops

interface Snapshot {
  reading: number;
  drops: number;
  stage: Stage;
  empty: boolean;
  tone: string;
  swirl: number;
}
interface Result {
  reading: number;
  end: number;
  eq: number;
  over: number;
  cYours: number;
  cTrue: number;
}

export default function Experience({ running }: ExperienceProps) {
  // Nothing heavy (WebGL, the scene) is made before the first Start.
  const [started, setStarted] = useState(running);
  useEffect(() => {
    if (running) setStarted(true);
  }, [running]);
  return started ? <Bench running={running} /> : <div className="f3d titr" />;
}

const newRound = () => {
  const r = randomRecipe();
  return new Titration(r, fallSeconds(r.vAcid));
};

function Bench({ running }: ExperienceProps) {
  const t = useT(titrationMessages);
  const { formatNumber } = useLocale();
  const canvas = useRef<HTMLCanvasElement>(null);
  const curve = useRef<HTMLCanvasElement>(null);
  const button = useProp('button');
  const button2 = useProp('button2');
  const shake = useProp('shake');
  const tilt = useProp('tilt');
  const inputs = useRef({ button, button2, shake, tilt });
  inputs.current = { button, button2, shake, tilt };
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const model = useRef<Titration>(null!);
  if (!model.current) model.current = newRound();
  // what the hands do, read by the loop every frame
  const hand = useRef({ screen: false, key: false, keySwirl: false, drag: 0, wasDown: false, was2: false, acc: 0, tapAcc: 0, swirl: 0, done: false });
  const pick = useRef(new ReagentPick(REAGENTS.length)).current;
  const [picked, setPicked] = useState(NONE);
  const scene = useRef<TitrationScene | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const actions = useRef({ record: () => {}, again: () => {} });
  const { show, off } = useBoard();

  actions.current.record = () => {
    const m = model.current;
    if (hand.current.done || m.released === 0) return;
    hand.current.done = true;
    const end = m.endDrops * DROP_ML;
    setResult({ reading: m.reading, end, eq: equivalence(m.recipe), over: m.released - m.endDrops, cYours: acidFrom(m.recipe, m.reading), cTrue: m.recipe.cAcid });
  };
  actions.current.again = () => {
    model.current = newRound();
    hand.current.done = false;
    hand.current.acc = 0;
    setResult(null);
  };

  useEffect(() => {
    const sc = new TitrationScene(canvas.current!, (dt) => {
      const h = hand.current;
      const m = model.current;
      const { button: b, button2: b2, shake: sh, tilt: tl } = inputs.current;
      // button 1 chooses the reagent; with none chosen nothing drops
      if (pick.button(b.read().value > 0.5)) setPicked(pick.index);
      // drops from the screen or keyboard: one on the press, then a steady stream while held
      const down = pick.chosen && (h.screen || h.key);
      if (down && !h.done) {
        if (!h.wasDown) {
          m.addDrop();
          h.acc = 0;
        } else {
          h.acc += dt * STREAM;
          while (h.acc >= 1) {
            h.acc -= 1;
            m.addDrop();
          }
        }
      }
      h.wasDown = down;
      const d2 = b2.read().value > 0.5;
      if (d2 && !h.was2) (h.done ? actions.current.again : actions.current.record)();
      h.was2 = d2;
      // swirl: the board's shake, a drag or the S key
      let want = h.keySwirl ? 1 : h.drag;
      h.drag *= Math.exp(-dt / DRAG_FADE);
      const sr = sh.read();
      if (sr.source !== 'touch') want = Math.max(want, sr.value);
      h.swirl = Math.max(Math.min(1, want), h.swirl * Math.exp(-dt / SWIRL_HOLD));
      // drops from the board: its tilt opens the tap (not while it is being swirled)
      const tr = tl.read();
      let tapOpen = false;
      if (tr.source !== 'touch' && pick.chosen && !h.done && h.swirl < 0.05) {
        const k = Math.min(1, Math.max(0, (tr.value - TAP_FROM) / TAP_SPAN));
        tapOpen = k > 0;
        h.tapAcc += dt * STREAM * k * k;
        while (h.tapAcc >= 1) {
          h.tapAcc -= 1;
          m.addDrop();
        }
      } else h.tapAcc = 0;
      const landed = m.step(dt, h.swirl);
      const flask = phenolphthaleinColour(m.mixedPh);
      show(titrationFeedback({ reading: m.reading, flask, cloud: m.cloud, cloudPh: m.cloudPh, landed, swirl: h.swirl, stage: m.stage, empty: m.empty }));
      return {
        delivered: m.delivered,
        flaskMl: m.flaskMl,
        flask,
        cloudColour: phenolphthaleinColour(m.cloudPh),
        cloud: m.cloud,
        swirl: reducedRef.current ? 0 : h.swirl,
        falling: m.inAir,
        tap: (down || tapOpen) && !h.done && !m.empty,
      };
    });
    sc.calm = reducedRef.current;
    scene.current = sc;

    // Drag on the picture to swirl; Space drops, S swirls, Enter records, N starts again.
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
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return; // a focused button keeps its Enter
      if (e.key === ' ') hand.current.key = true;
      else if (e.key === 's' || e.key === 'S') hand.current.keySwirl = true;
      else if (e.key === 'Enter') actions.current.record();
      else if (e.key === 'n' || e.key === 'N') actions.current.again();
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
      const m = model.current;
      const [r, g, b] = toSrgb(phenolphthaleinColour(m.mixedPh));
      setSnap({ reading: m.reading, drops: m.released, stage: m.stage, empty: m.empty, tone: `rgb(${r} ${g} ${b})`, swirl: hand.current.swirl });
    }, 60);
    return () => clearInterval(id);
  }, [running, off]);

  useEffect(() => {
    if (result && curve.current) drawCurve(curve.current, model.current.recipe, result.reading, result.end);
  }, [result]);

  const r = model.current.recipe;
  const n2 = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  const n4 = { minimumFractionDigits: 4, maximumFractionDigits: 4 };
  const ml = (v: number) => `${formatNumber(v, n2)} mL`;
  const s = snap ?? { reading: 0, drops: 0, stage: 'acid' as Stage, empty: false, tone: '#fff', swirl: 0 };
  const holdDrop = (on: boolean) => () => (hand.current.screen = on);
  const choose = (i: number) => {
    pick.choose(i);
    setPicked(pick.index);
  };
  const verdict = result
    ? result.over === 0
      ? t('titr.result.spot')
      : result.over < 0
        ? t('titr.result.early')
        : result.over === 1
          ? t('titr.result.over.one')
          : t('titr.result.over.other', { n: result.over })
    : '';

  return (
    <div className="f3d titr" style={{ ['--tone' as string]: s.tone }}>
      <canvas ref={canvas} className="f3d-canvas" role="img" aria-label={t('titr.aria')} />

      <button type="button" className="f3d-btn" onClick={() => actions.current.again()}>
        {t('titr.again')}
      </button>

      <div className="f3d-state">
        <div className="titr-goal">
          <span>{t('titr.goal')}</span>
          <small>{t('titr.goalHow')}</small>
        </div>
        <div className="f3d-word">{s.empty ? t('titr.stage.empty') : t(`titr.stage.${s.stage}`)}</div>
        <div className="f3d-force mono" aria-label={t('titr.reading')}>
          {formatNumber(s.reading, n2)}
          <span>mL</span>
        </div>
        <dl className="f3d-read mono">
          <div>
            <dt>{t('titr.drops')}</dt>
            <dd>{s.drops}</dd>
          </div>
          <div>
            <dt>{t('titr.swirl')}</dt>
            <dd>{Math.round(s.swirl * 100)}%</dd>
          </div>
          <div>
            <dt>{t('titr.burette')}</dt>
            <dd>{t('titr.buretteValue', { c: formatNumber(r.cBase, { minimumFractionDigits: 3 }) })}</dd>
          </div>
          <div>
            <dt>{t('titr.flask')}</dt>
            <dd>{t('titr.flaskValue', { v: formatNumber(r.vAcid, { minimumFractionDigits: 1 }) })}</dd>
          </div>
        </dl>
      </div>

      {!result && (
        <div className="titr-controls">
          <button
            type="button"
            className="titr-drop"
            disabled={s.empty || picked === NONE}
            onPointerDown={holdDrop(true)}
            onPointerUp={holdDrop(false)}
            onPointerLeave={holdDrop(false)}
            onPointerCancel={holdDrop(false)}
          >
            {t('titr.drop')}
            <small>{t('titr.dropHold')}</small>
          </button>
          <button type="button" className="f3d-btn solid" disabled={s.drops === 0} onClick={() => actions.current.record()}>
            {t('titr.record')}
          </button>
        </div>
      )}

      {result && (
        <div className="titr-result" role="status">
          <strong className={result.over === 0 ? 'titr-hit' : 'titr-miss'}>{verdict}</strong>
          <dl className="mono">
            <dt>{t('titr.result.yours')}</dt>
            <dd>{ml(result.reading)}</dd>
            <dt>{t('titr.result.end')}</dt>
            <dd>{ml(result.end)}</dd>
            <dt>{t('titr.result.eq')}</dt>
            <dd>{ml(result.eq)}</dd>
            <dt>{t('titr.result.cYours')}</dt>
            <dd>{formatNumber(result.cYours, n4)} M</dd>
            <dt>{t('titr.result.cTrue')}</dt>
            <dd>{formatNumber(result.cTrue, n4)} M</dd>
          </dl>
          <small className="mono">{t('titr.result.formula')}</small>
          <figure className="titr-curve">
            <figcaption className="mono">{t('titr.result.curve')}</figcaption>
            <canvas ref={curve} aria-hidden="true" />
          </figure>
          <button type="button" className="f3d-btn solid" onClick={() => actions.current.again()}>
            {t('titr.again')}
          </button>
        </div>
      )}

      {picked === NONE ? (
        <p className="f3d-hint mono">{t('titr.choose')}</p>
      ) : (
        <p className="f3d-hint mono">{t(button.source === 'touch' ? 'titr.hint' : 'titr.boardHint')}</p>
      )}

      <ReagentStrip items={REAGENTS.map((r) => ({ name: t(r.key), color: r.color }))} selected={picked} onPick={choose} label={t('titr.reagents')} />
    </div>
  );
}
