// Live lab stage: renders any LabSpec, driven by the kit, the phone or touch through the shared input layer.
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { compileLab } from '@together/labspec';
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
import { Segmented } from '../../design';
import type { Lab3DProps, LabFrame } from '../three/types';
import '../creator.css';

/** The viewer's reduced-motion setting, kept current. */
function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined;
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

let webgl2: boolean | undefined;
/** Whether this browser can draw WebGL2 (checked once, the test context released at once). */
function hasWebGL2(): boolean {
  if (webgl2 !== undefined) return webgl2;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    webgl2 = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webgl2 = false;
  }
  return webgl2;
}

const VIEW_KEY = 'together.view3d';
function readView3d(): boolean {
  try {
    return localStorage.getItem(VIEW_KEY) !== '0';
  } catch {
    return true;
  }
}
export function writeView3d(on: boolean) {
  try {
    localStorage.setItem(VIEW_KEY, on ? '1' : '0');
  } catch {
    /* private mode: the choice lasts for this visit */
  }
}

/** Shows the 2D stage if the 3D view throws, and reports it so the toggle falls back too. */
class View3DBoundary extends Component<{ fallback: ReactNode; onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

interface View3DHostProps {
  View3D: ComponentType<Lab3DProps>;
  spec: LabSpec;
  getInput: () => number;
  controls: Record<string, number>;
  running: boolean;
  reducedMotion: boolean;
  onTick: (scope: Record<string, number>, dt: number) => void;
  onFrame?: (scope: Record<string, number>) => void;
  /** Called once if the view cannot hold a usable frame rate, so the lab can switch to the 2D stage. */
  onSlow?: () => void;
}

/** Below this many frames per second, measured over a few seconds after warm-up, a 3D view hands over to 2D. */
const MIN_3D_FPS = 20;

/**
 * Runs the lab's own frame loop for a 3D view: computes the scope each frame, keeps the readouts and the board
 * fed, and hands the scene a `frame()` that returns one reused object (no allocation per call).
 */
function View3DHost({ View3D, spec, getInput, controls, running, reducedMotion, onTick, onFrame, onSlow }: View3DHostProps) {
  const runtime = useMemo(() => compileLab(spec), [spec]);
  const live = useRef<LabFrame>({ t: 0, input: 0, controls, vars: {} });
  const ctl = useRef(controls);
  ctl.current = controls;
  const cb = useRef({ getInput, onTick, onFrame, onSlow });
  cb.current = { getInput, onTick, onFrame, onSlow };
  const frame = useMemo(() => () => live.current, []);
  // Fill the first frame before the scene mounts, so its first read is real.
  if (live.current.t === 0 && Object.keys(live.current.vars).length === 0) {
    const scope = runtime.scope(getInput(), controls, 0);
    live.current.input = scope.input ?? 0;
    live.current.vars = scope;
  }

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const f = live.current;
    // Frame-rate probe: after 1.5 s of warm-up (shaders compiling), count frames for 3 s. A long gap means the
    // tab was hidden, so the probe starts over instead of counting it.
    const mounted = last;
    let probeStart = 0;
    let probeFrames = 0;
    let probed = false;
    const loop = (now: number) => {
      const gap = now - last;
      const dt = Math.min(0.1, Math.max(0, gap / 1000));
      last = now;
      if (!probed && now - mounted > 1500) {
        if (!probeStart || gap > 5000) {
          probeStart = now;
          probeFrames = 0;
        } else if (++probeFrames && now - probeStart >= 3000) {
          probed = true;
          if ((probeFrames * 1000) / (now - probeStart) < MIN_3D_FPS) cb.current.onSlow?.();
        }
      }
      f.t += dt;
      const scope = runtime.scope(cb.current.getInput(), ctl.current, f.t);
      f.input = scope.input ?? 0;
      f.controls = ctl.current;
      f.vars = scope;
      cb.current.onFrame?.(scope);
      acc += dt;
      if (acc >= 0.1) {
        cb.current.onTick(scope, acc);
        acc = 0;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running, runtime]);

  return <View3D spec={spec} frame={frame} reducedMotion={reducedMotion} />;
}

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
   * Objects that join the scene (a spec still streaming in, or a refinement) animate in: they scale up and fade in
   * with a soft glint over 0.3 s, one after another in spec order. Objects already on stage keep going untouched
   * however often the spec updates. With reduced motion they only fade in, quickly. Off by default.
   */
  animateNewObjects?: boolean;
}

/** The canvas alone. Used by the live stage and by gallery previews. */
export function LabScene({ model, getInput, controls, running = true, lite, onTick, onFrame, resetKey, animateNewObjects }: SceneProps) {
  const pal = usePalette();
  const reduced = useReducedMotion();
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
      lk.dark = true; // the blueprint stage is always dark
      lk.font = pal.font;
      lk.lite = lite;
      lk.animateNew = animateNewObjects;
      lk.reduced = reduced;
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
  const dark = true; // every lab sits on the dark blueprint stage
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
  /** A photoreal 3D view of this lab. When given, it is shown by default, with a 3D / 2D switch on the stage. */
  view3d?: ComponentType<Lab3DProps>;
  /** Show the lab on the kit's board too (lights, speaker, small screen), from its `board` section or the default. */
  board?: boolean;
}

/** The live lab: canvas, readout chips, the input bar and on-screen controls. */
export function LabCanvas({ spec, running = true, bare, overlay, className, animateNewObjects, board, view3d }: LabCanvasProps) {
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
  const dark = true; // every lab sits on the dark blueprint stage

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
  const reducedMotion = useReducedMotion();
  const [want3d, setWant3d] = useState(readView3d);
  const [failed3d, setFailed3d] = useState(false);
  const can3d = !!view3d && !failed3d && typeof document !== 'undefined' && hasWebGL2();
  const show3d = can3d && want3d;
  const onBoardFrame = board ? (scope: Record<string, number>) => boardFrame.current?.(scope) : undefined;
  const scene2d = (
    <LabScene
      model={model}
      getInput={getInput}
      controls={controls}
      running={running}
      onTick={onTick}
      onFrame={onBoardFrame}
      resetKey={s.id}
      animateNewObjects={animateNewObjects}
    />
  );

  return (
    <div className={`lc ${className ?? ''}`} data-dark={dark || undefined}>
      <div className="lc-stage" ref={stage} data-touch={touch || undefined}>
        {show3d && view3d ? (
          <View3DBoundary fallback={scene2d} onError={() => setFailed3d(true)}>
            <Suspense fallback={scene2d}>
              <View3DHost
                View3D={view3d}
                spec={s}
                getInput={getInput}
                controls={controls}
                running={running}
                reducedMotion={reducedMotion}
                onTick={onTick}
                onFrame={onBoardFrame}
                onSlow={() => setFailed3d(true)}
              />
            </Suspense>
          </View3DBoundary>
        ) : (
          scene2d
        )}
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
        {(overlay || can3d) && (
          <div className="lc-overlay">
            {can3d && (
              <Segmented
                size="sm"
                label={t('plan.view')}
                value={show3d ? '3d' : '2d'}
                onChange={(v) => {
                  setWant3d(v === '3d');
                  writeView3d(v === '3d');
                }}
                options={[
                  { value: '3d', label: '3D' },
                  { value: '2d', label: '2D' },
                ]}
              />
            )}
            {overlay}
          </div>
        )}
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
