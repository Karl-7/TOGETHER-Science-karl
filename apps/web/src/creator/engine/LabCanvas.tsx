// Live lab stage: renders any LabSpec, driven by the kit, the phone or touch through the shared input layer.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCanvas2D, usePointerDrag, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { usePalette } from '../../sims/kit/palette';
import { SourcePill, useProp } from '../../props';
import type { PropKind } from '../../props';
import type { InputKind, LabSpec } from '../spec';
import { buildModel, formatValue, initialControls, type LabModel, type PartialSpec } from './model';
import { isDarkStage, LabRenderer, type Look } from './render';
import { labBoardFeedback } from './board';
import { useBoard } from '../../experiences/_handson/board/useBoard';
import { useT } from '../../i18n';
import { creatorMessages } from '../messages';
import '../creator.css';

/** The shared input kind that drives each lab input. Light and touch labs use the on-screen control (or the kit knob). */
export function propKindFor(kind: InputKind | undefined): PropKind {
  switch (kind) {
    case 'distance':
    case 'tilt':
    case 'sound':
    case 'temperature':
    case 'co2':
      return kind;
    default:
      return 'knob';
  }
}

/** Map the input layer's 0..1 reading onto the lab's own input range. */
export const inputValue = (spec: LabSpec, normalized: number) => spec.input.min + normalized * (spec.input.max - spec.input.min);

function useControlValues(spec: LabSpec) {
  const [values, setValues] = useState<Record<string, number>>(() => initialControls(spec));
  const sig = spec.controls.map((c) => `${c.id}:${c.min}:${c.max}:${c.value}`).join('|');
  useEffect(() => {
    setValues((prev) => {
      const next = initialControls(spec);
      for (const c of spec.controls) {
        const v = prev[c.id];
        if (v !== undefined && v >= c.min && v <= c.max) next[c.id] = v;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  return [values, setValues] as const;
}

interface SceneProps {
  model: LabModel;
  /** Current lab input value, read every frame. */
  getInput: () => number;
  controls: Record<string, number>;
  running?: boolean;
  lite?: boolean;
  /** Called about ten times a second with the current scope (for readouts). */
  onTick?: (scope: Record<string, number>, dt: number) => void;
  /** Called every drawn frame with the current scope (board feedback). */
  onFrame?: (scope: Record<string, number>) => void;
  /** A change of key restarts motion state (a different lab). */
  resetKey?: string;
  /**
   * Objects that join the scene after it first drew (a spec still streaming in, or a refinement) animate in:
   * they scale up, go from blurred to sharp and catch a sweep of light over about 0.4 s. Off by default.
   */
  animateNewObjects?: boolean;
}

/** The canvas alone. Used by the live stage and by gallery previews. */
export function LabScene({ model, getInput, controls, running = true, lite, onTick, onFrame, resetKey, animateNewObjects }: SceneProps) {
  const pal = usePalette();
  const look = useRef<Look>({ dark: false, font: 'system-ui, sans-serif' });
  const renderer = useRef(new LabRenderer());
  const ctl = useRef(controls);
  ctl.current = controls;
  const tickAcc = useRef(0);
  const tickRef = useRef(onTick);
  tickRef.current = onTick;
  const frameRef = useRef(onFrame);
  frameRef.current = onFrame;
  const modelRef = useRef(model);
  modelRef.current = model;
  useEffect(() => renderer.current.reset(), [resetKey]);

  const { ref } = useCanvas2D(
    (f: CanvasFrame) => {
      const m = modelRef.current;
      const scope = m.evaluate(getInput(), ctl.current, f.time);
      const lk = look.current;
      lk.dark = pal.dark;
      lk.font = pal.font;
      lk.lite = lite;
      lk.animateNew = animateNewObjects;
      renderer.current.draw(f.ctx, f.width, f.height, f.dt, f.time, m, scope, lk, f.dpr);
      frameRef.current?.(scope);
      tickAcc.current += f.dt;
      if (tickRef.current && (tickAcc.current >= 0.1 || f.dt === 0)) {
        tickRef.current(scope, tickAcc.current);
        tickAcc.current = 0;
      }
    },
    { running, maxDpr: lite ? 1.5 : 2 },
  );
  return <canvas ref={ref} className="lc-canvas" aria-hidden="true" />;
}

/** A looping preview for cards: the input sweeps slowly through its range. */
export function LabPreview({ spec, playing = true }: { spec: PartialSpec | LabSpec; playing?: boolean }) {
  const model = useMemo(() => buildModel(spec), [spec]);
  const start = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  const controls = useMemo(() => initialControls(model.spec), [model]);
  const getInput = () => {
    const t = ((typeof performance !== 'undefined' ? performance.now() : 0) - start.current) / 1000;
    return inputValue(model.spec, 0.5 + 0.42 * Math.sin(t * 0.7));
  };
  const dark = isDarkStage(model.spec.scene.background, usePalette().dark);
  return (
    <div className="lc-preview" data-dark={dark || undefined}>
      <LabScene model={model} getInput={getInput} controls={controls} running={playing} lite resetKey={model.spec.id} />
    </div>
  );
}

export interface LabCanvasProps {
  spec: PartialSpec | LabSpec;
  running?: boolean;
  /** Hide the input bar (thumbnails). */
  bare?: boolean;
  /** Extra content placed over the stage (top right). */
  overlay?: React.ReactNode;
  className?: string;
  /** New objects animate in as the spec grows or changes (for the Creator). See LabScene. */
  animateNewObjects?: boolean;
  /** Show the lab on the kit's board too (lights, speaker, small screen), from its `board` section or the default. */
  board?: boolean;
}

/** The live lab: canvas, readout chips, the input bar and on-screen controls. */
export function LabCanvas({ spec, running = true, bare, overlay, className, animateNewObjects, board }: LabCanvasProps) {
  const t = useT(creatorMessages);
  const model = useMemo(() => buildModel(spec), [spec]);
  const s = model.spec;
  const prop = useProp(propKindFor(s.input.kind));
  const propRef = useRef(prop);
  propRef.current = prop;
  const [controls, setControls] = useControlValues(s);
  const stage = useRef<HTMLDivElement>(null);
  const [touched, setTouched] = useState(false);
  const pal = usePalette();
  const dark = isDarkStage(s.scene.background, pal.dark);

  // Readouts: values ease toward their targets so they tick rather than jump.
  const chipVals = useRef<(HTMLSpanElement | null)[]>([]);
  const shown = useRef<number[]>([]);
  const inputText = useRef<HTMLSpanElement>(null);
  const onTick = (scope: Record<string, number>, dt: number) => {
    model.readouts.forEach((r, i) => {
      const target = r.f(scope);
      const prev = shown.current[i];
      const k = prev === undefined || !Number.isFinite(prev) ? 0.35 : 1 - Math.exp(-Math.max(dt, 0.016) * 9);
      const v = prev === undefined || !Number.isFinite(prev) ? target * k : prev + (target - prev) * k;
      shown.current[i] = Math.abs(v - target) < Math.abs(target) * 1e-4 ? target : v;
      const el = chipVals.current[i];
      if (el) el.textContent = formatValue(shown.current[i]!, r.digits);
    });
    if (inputText.current) inputText.current.textContent = formatValue(scope.input ?? 0, Math.abs(s.input.max - s.input.min) >= 20 ? 0 : 1);
  };

  // Touch: drag across the stage to change the input.
  const drag = useRef<{ x: number; n: number } | null>(null);
  usePointerDrag(stage, {
    onDown: (x) => {
      if (propRef.current.source !== 'touch') return false;
      drag.current = { x, n: propRef.current.read().normalized };
      setTouched(true);
      return true;
    },
    onMove: (x) => {
      const d = drag.current;
      const w = stage.current?.clientWidth ?? 1;
      if (d) propRef.current.setTouch(d.n + ((x - d.x) / w) * 1.25);
    },
    onUp: () => {
      drag.current = null;
    },
  });

  const getInput = () => inputValue(s, propRef.current.read().normalized);
  const boardFrame = useRef<((scope: Record<string, number>) => void) | undefined>(undefined);
  const touch = prop.source === 'touch';

  return (
    <div className={`lc ${className ?? ''}`} data-dark={dark || undefined}>
      <div className="lc-stage" ref={stage} data-touch={touch || undefined}>
        <LabScene
          model={model}
          getInput={getInput}
          controls={controls}
          running={running}
          onTick={onTick}
          onFrame={board ? (scope) => boardFrame.current?.(scope) : undefined}
          resetKey={s.id}
          animateNewObjects={animateNewObjects}
        />
        {model.readouts.length > 0 && (
          <ul className="lc-readouts" aria-label={t('details.readouts')}>
            {model.readouts.map((r, i) => (
              <li key={`${i}-${r.label}`} className="lc-chip">
                <span className="lc-chip__label">{r.label}</span>
                <span className="lc-chip__value tnum">
                  <span ref={(el) => (chipVals.current[i] = el)}>-</span>
                  {r.unit && <span className="lc-chip__unit">{r.unit}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {overlay && <div className="lc-overlay">{overlay}</div>}
        {board && <BoardDriver model={model} running={running} frame={boardFrame} />}
        {touch && !touched && !bare && (
          <p className="lc-hint" aria-hidden="true">
            {t('lab.drag')}
          </p>
        )}
      </div>
      {!bare && (
        <div className="lc-bar">
          <SourcePill kind={propKindFor(s.input.kind)} className="lc-source" />
          <label className="lc-input">
            <span className="lc-input__head">
              <span className="lc-input__label">{s.input.label}</span>
              <span className="lc-input__value tnum">
                <span ref={inputText}>-</span>
                {s.input.unit && <span className="lc-chip__unit">{s.input.unit}</span>}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={prop.normalized}
              disabled={!touch}
              aria-valuetext={`${formatValue(inputValue(s, prop.normalized), 1)} ${s.input.unit}`}
              onChange={(e) => {
                setTouched(true);
                prop.setTouch(Number(e.target.value));
              }}
            />
          </label>
          {s.controls.map((c) => (
            <label key={c.id} className="lc-input lc-input--control">
              <span className="lc-input__head">
                <span className="lc-input__label">{c.label}</span>
                <span className="lc-input__value tnum">
                  {formatValue(controls[c.id] ?? c.value, c.step >= 1 ? 0 : c.step >= 0.1 ? 1 : 2)}
                  {c.unit && <span className="lc-chip__unit">{c.unit}</span>}
                </span>
              </span>
              <input
                type="range"
                min={c.min}
                max={c.max}
                step={c.step > 0 ? c.step : 'any'}
                value={controls[c.id] ?? c.value}
                onChange={(e) => setControls((v) => ({ ...v, [c.id]: Number(e.target.value) }))}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Sends the lab to the board each frame while it runs, and turns the board off when it stops or closes. A component
 * of its own so only a page that asks for the board opens the kit link for it.
 */
function BoardDriver({ model, running, frame }: { model: LabModel; running: boolean; frame: React.MutableRefObject<((scope: Record<string, number>) => void) | undefined> }) {
  const { show, off } = useBoard();
  useEffect(() => {
    if (!running) {
      off();
      return;
    }
    const feedback = labBoardFeedback(model);
    frame.current = (scope) => show(feedback(scope));
    return () => {
      frame.current = undefined;
      off();
    };
  }, [model, running, frame, show, off]);
  return null;
}
