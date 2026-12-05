// <SceneView>: one scene template with its camera views, evidence legend, layers, inspector and a text
// summary. The canvas renders on demand only: it redraws when data, theme, selection or the camera change,
// never on its own clock, so acquisition and replay run independently of rendering.
import {
  Component, useCallback, useEffect, useId, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent, type ReactNode,
} from 'react';
import { Canvas } from '@react-three/fiber';
import type * as THREE from 'three';
import { Info, Layers, Maximize2, MoreHorizontal, Move3d, RotateCcw, Scan, X } from 'lucide-react';
import { SOURCE_LABEL, type SourceKind } from '@together/protocol';
import { SCENE_TEMPLATES } from '@together/scene';
import { Segmented } from '../design';
import { CameraRig, type CameraRigHandle, type CameraView } from './camera';
import { EVIDENCE_STYLE } from './evidence';
import { RENDERERS } from './renderers';
import { BenchFloor, StageLights } from './stage';
import { useCoarsePointer, useCompactScene, usePrefersReducedMotion, useSceneTheme } from './theme';
import type {
  ApparatusInfo, LayerDef, LayerVisibility, QualityTier, SceneExtras, SceneFreshness, SceneSelection, SceneState, TemplateId,
} from './types';
import './scene.css';

export interface SceneViewProps {
  template: TemplateId;
  /** Resolved frame from @together/scene resolveFrame. Resolve at the newest sample to freeze on disconnect. */
  state: SceneState;
  /** Where the samples come from; always shown as words. */
  source: SourceKind;
  /** Analysis results drawn beside the frame (pass events, periods, trail, earlier conditions). */
  extras?: SceneExtras;
  /** Data freshness. "disconnected" keeps the last frame, desaturated, with its age. */
  freshness?: SceneFreshness;
  /** Initial or controlled layer visibility by layer id (missing ids use the layer default). */
  layers?: Partial<LayerVisibility>;
  onLayersChange?: (layers: LayerVisibility) => void;
  /** Controlled selection (zone, sample or apparatus). Leave undefined for internal state. */
  selection?: SceneSelection | null;
  onSelect?: (selection: SceneSelection | null) => void;
  /** Emphasise the object behind a variable, e.g. from a selected equation symbol ("L", "range"). */
  highlight?: string | null;
  /** Time (s) selected elsewhere, e.g. a graph cursor; the matching sample is emphasised. */
  markTime?: number | null;
  /** Controlled camera view id (see the renderer's views). */
  view?: string;
  onViewChange?: (view: string) => void;
  /** Accessible name. Defaults to the template title. */
  label?: string;
  /** Text summary for screen readers and the 2D fallback. Defaults to the renderer's own summary. */
  summary?: string;
  /** Rendering quality; "auto" steps down when frames are slow. */
  quality?: 'auto' | QualityTier;
  /** Overrides the apparatus inspector content for this template. */
  apparatus?: ApparatusInfo;
  /** Forces reduced motion; defaults to the OS preference. */
  reducedMotion?: boolean;
  /** Hide the HUD (thumbnails, hero). The canvas is then presentation only. */
  chrome?: boolean;
  /** No samples yet: the source chip says "No data yet" instead of naming a source for a bare drawing. */
  empty?: boolean;
  className?: string;
  style?: CSSProperties;
}

const EMPTY_EXTRAS: SceneExtras = {};
const DPR: Record<QualityTier, number | [number, number]> = { high: [1, 2], medium: [1, 1.5], low: 1 };
const LOWER: Record<QualityTier, QualityTier> = { high: 'medium', medium: 'low', low: 'low' };

function initialTier(): QualityTier {
  if (typeof window === 'undefined') return 'medium';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  if ((nav.deviceMemory ?? 8) <= 2 || (nav.hardwareConcurrency ?? 8) <= 2) return 'low';
  return coarse || (nav.hardwareConcurrency ?? 8) <= 4 ? 'medium' : 'high';
}

class CanvasBoundary extends Component<{ fallback: ReactNode; children: ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError?.(); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function Swatch({ evidence, color, width = 26 }: { evidence: LayerDef['evidence']; color: string; width?: number }) {
  const s = EVIDENCE_STYLE[evidence];
  return (
    <svg className="tg-scene__swatch" width={width} height="8" aria-hidden="true">
      <line x1="1" y1="4" x2={width - 1} y2="4" stroke={color} strokeWidth={s.svgWidth} strokeDasharray={s.svgDash || undefined} strokeLinecap="round" />
    </svg>
  );
}

const CAL_TEXT: Record<ApparatusInfo['calibration'], string> = {
  calibrated: 'Calibrated',
  uncalibrated: 'Not calibrated',
  'not-required': 'Not required',
  unknown: 'Unknown',
};

function fmtAge(s: number): string {
  if (s < 90) return `${Math.max(0, Math.round(s))} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  return `${Math.round(s / 3600)} h`;
}

function freshnessText(f: SceneFreshness | undefined): string | null {
  if (!f || f.state === 'live' || f.state === 'idle') return null;
  if (f.state === 'disconnected') return f.ageS !== undefined ? `Disconnected · last reading ${fmtAge(f.ageS)} ago` : 'Disconnected · last reading kept';
  if (f.state === 'paused') return 'Paused';
  return 'Replay';
}

export function SceneView({
  template, state, source, extras = EMPTY_EXTRAS, freshness, layers, onLayersChange, selection: selectionProp, onSelect,
  highlight = null, markTime = null, view: viewProp, onViewChange, label, summary, quality = 'auto', apparatus, reducedMotion,
  chrome = true, empty = false, className, style,
}: SceneViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<THREE.Group>(null);
  const rigRef = useRef<CameraRigHandle>(null);
  const exploreRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const summaryId = useId();
  const theme = useSceneTheme(rootRef);
  const prefersReduced = usePrefersReducedMotion();
  const reduced = reducedMotion ?? prefersReduced;
  const coarse = useCoarsePointer();
  const compact = useCompactScene();
  const renderer = RENDERERS[template];
  const def = SCENE_TEMPLATES[template];

  // Layers: explanatory layers start off; user toggles and props win.
  const layerDefs = useMemo(() => renderer.layers(state, extras), [renderer, state, extras]);
  const [userLayers, setUserLayers] = useState<LayerVisibility>(() => ({ ...(layers as LayerVisibility | undefined) }));
  useEffect(() => {
    if (layers) setUserLayers((v) => ({ ...v, ...(layers as LayerVisibility) }));
  }, [layers]);
  const visible = useMemo(() => {
    const v: LayerVisibility = {};
    for (const l of layerDefs) v[l.id] = userLayers[l.id] ?? !l.defaultOff;
    return { ...userLayers, ...v };
  }, [layerDefs, userLayers]);
  const toggle = (id: string) => {
    const next = { ...visible, [id]: !visible[id] };
    setUserLayers(next);
    onLayersChange?.(next);
  };

  // Selection (controlled or internal).
  const [ownSelection, setOwnSelection] = useState<SceneSelection | null>(null);
  const selection = selectionProp !== undefined ? selectionProp : ownSelection;
  useEffect(() => setOwnSelection(null), [template]);
  const select = useCallback((sel: SceneSelection | null) => {
    setOwnSelection(sel);
    onSelect?.(sel);
  }, [onSelect]);

  // Camera view (controlled or internal).
  const views = renderer.views;
  const [ownView, setOwnView] = useState(views[0]!.id);
  const viewId = viewProp ?? ownView;
  const current: CameraView = views.find((v) => v.id === viewId) ?? views[0]!;
  const firstView = useRef(true);
  useEffect(() => {
    if (firstView.current) { firstView.current = false; return; }
    rigRef.current?.goTo(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.id]);
  const changeView = (id: string) => {
    setOwnView(id);
    onViewChange?.(id);
  };

  // Gestures: on touch-first screens the page keeps scrolling until the user chooses to explore.
  const [expanded, setExpanded] = useState(false);
  const [zoomArmed, setZoomArmed] = useState(false);
  const controlsEnabled = !coarse || expanded;
  const zoomEnabled = coarse ? expanded : zoomArmed || expanded;
  const openExplore = () => setExpanded(true);
  const closeExplore = useCallback(() => {
    setExpanded(false);
    requestAnimationFrame(() => exploreRef.current?.focus());
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => doneRef.current?.focus());
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') closeExplore(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded, closeExplore]);

  // Quality tiers and WebGL context loss.
  const [tier, setTier] = useState<QualityTier>(() => (quality === 'auto' ? initialTier() : quality));
  useEffect(() => { if (quality !== 'auto') setTier(quality); }, [quality]);
  const frameTimes = useRef<number[]>([]);
  const onFrameTime = useCallback((dt: number) => {
    if (quality !== 'auto') return;
    const buf = frameTimes.current;
    buf.push(dt);
    if (buf.length < 45) return;
    const sorted = [...buf].sort((a, b) => a - b);
    frameTimes.current = [];
    if (sorted[Math.floor(sorted.length / 2)]! > 1 / 28) setTier((t) => LOWER[t]);
  }, [quality]);
  const shadowsOn = tier !== 'low';
  const [canvasKey, setCanvasKey] = useState(0);
  const [lost, setLost] = useState(false);
  const [failed, setFailed] = useState(false);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  const restore = () => {
    setLost(false);
    setFailed(false);
    setCanvasKey((k) => k + 1);
  };

  // Panels.
  const [layersOpen, setLayersOpen] = useState(false);
  useEffect(() => {
    if (!layersOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setLayersOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [layersOpen]);
  // Phones: the tools fold into one corner button so the phenomenon stays visible.
  const [menuOpen, setMenuOpen] = useState(false);
  const folded = compact && !expanded;
  useEffect(() => { if (!folded) setMenuOpen(false); }, [folded]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      exploreRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);
  const fromMenu = (fn: () => void) => () => { setMenuOpen(false); fn(); };
  const toggleInfo = () => select(selection?.kind === 'apparatus' ? null : { kind: 'apparatus', id: info.id });

  const info = apparatus ?? (typeof renderer.apparatus === 'function' ? renderer.apparatus(state) : renderer.apparatus);
  const Scene = renderer.Scene;
  const { Readout, Raw, Inspect } = renderer;
  const text = summary ?? renderer.summarize(state, extras);
  const name = label ?? `${renderer.title}, 3D scene`;
  const fresh = freshnessText(freshness);
  const showRaw = !!Raw && current.mode === 'grid';
  const overlayProps = { state, template: def, extras, visible, selection, select, view: current.id, compact };
  const legend = useMemo(() => {
    const seen = new Map<string, LayerDef>();
    for (const l of layerDefs) if (visible[l.id] && !seen.has(l.evidence)) seen.set(l.evidence, l);
    return [...seen.values()];
  }, [layerDefs, visible]);
  const swatchColor = (ev: LayerDef['evidence']) => (ev === 'measured' ? theme.accent : theme.ink);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const rig = rigRef.current;
    if (!rig) return;
    const step = Math.PI / 18;
    const map: Record<string, () => void> = {
      ArrowLeft: () => rig.orbit(step, 0),
      ArrowRight: () => rig.orbit(-step, 0),
      ArrowUp: () => rig.orbit(0, step / 2),
      ArrowDown: () => rig.orbit(0, -step / 2),
      '+': () => rig.dolly(0.85),
      '=': () => rig.dolly(0.85),
      '-': () => rig.dolly(1.18),
      f: () => rig.fit(),
      F: () => rig.fit(),
      '0': () => rig.goTo(current),
      Home: () => rig.goTo(current),
    };
    const fn = map[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  const fallback2D = (
    <div className="tg-scene__lost" role="region" aria-label="Scene as text">
      <h3>{failed ? '3D view unavailable on this device' : '3D view paused'}</h3>
      <p>{failed ? 'The measurements are shown as text and numbers instead.' : 'The graphics context was lost. The measurements are still here.'}</p>
      {Raw ? <Raw {...overlayProps} /> : <p style={{ color: 'var(--scene-ink)' }}>{text}</p>}
      {!failed ? <button type="button" className="tg-scene__btn" onClick={restore}>Restore 3D view</button> : null}
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={`tg-scene${expanded ? ' is-expanded' : ''}${className ? ` ${className}` : ''}`}
      style={style}
      data-template={template}
      data-view={current.id}
      data-tier={tier}
      data-fresh={freshness?.state ?? 'live'}
      data-gestures={controlsEnabled ? 'scene' : 'page'}
      role={chrome ? 'group' : 'img'}
      aria-roledescription={chrome ? '3D scene' : undefined}
      aria-label={name}
      aria-describedby={summaryId}
      tabIndex={chrome ? 0 : undefined}
      onKeyDown={chrome ? onKeyDown : undefined}
      onPointerDown={() => setZoomArmed(true)}
      onPointerLeave={() => setZoomArmed(false)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setZoomArmed(false); }}
    >
      <p id={summaryId} className="tg-sr">
        {text}
        {chrome ? ' Arrow keys rotate, plus and minus zoom, F fits the apparatus, 0 resets the view.' : ''}
      </p>

      <CanvasBoundary key={`b${canvasKey}`} fallback={fallback2D} onError={() => setFailed(true)}>
        <div className="tg-scene__canvas" aria-hidden="true">
          <Canvas
            key={`${template}-${canvasKey}-${shadowsOn ? 's' : 'n'}`}
            frameloop="demand"
            shadows={shadowsOn ? 'soft' : false}
            flat
            dpr={DPR[tier]}
            gl={{ antialias: tier !== 'low', alpha: true, powerPreference: 'high-performance' }}
            camera={{ position: current.position, fov: current.fov, near: 0.005, far: 40 }}
            onPointerMissed={() => select(null)}
            onCreated={({ gl }) => {
              const c = gl.domElement;
              const onLost = (e: Event) => { e.preventDefault(); setLost(true); };
              const onRestored = () => setLost(false);
              c.addEventListener('webglcontextlost', onLost, false);
              c.addEventListener('webglcontextrestored', onRestored, false);
              cleanup.current?.();
              cleanup.current = () => {
                c.removeEventListener('webglcontextlost', onLost);
                c.removeEventListener('webglcontextrestored', onRestored);
              };
            }}
          >
            <StageLights theme={theme} tier={tier} />
            <BenchFloor theme={theme} cell={renderer.gridCell} />
            <CameraRig ref={rigRef} initial={current} content={contentRef} controlsEnabled={controlsEnabled && !showRaw} zoomEnabled={zoomEnabled} reducedMotion={reduced} onFrameTime={onFrameTime} />
            <group ref={contentRef}>
              <Scene
                state={state} template={def} extras={extras} theme={theme} visible={visible} selection={selection} select={select}
                reducedMotion={reduced} highlight={highlight} markTime={markTime} view={current.id} compact={compact}
              />
            </group>
          </Canvas>
        </div>
      </CanvasBoundary>

      {showRaw && !lost && !failed ? <div className="tg-scene__rawgrid"><Raw {...overlayProps} /></div> : null}

      {chrome && !lost && !failed ? (
        <div className="tg-scene__hud">
          <div className="tg-scene__row">
            <div className="tg-scene__cluster">
              {empty ? (
                <span className="tg-scene__chip tg-scene__chip--muted" data-kind="none">No data yet</span>
              ) : (
                <span className="tg-scene__chip" data-kind={source}>
                  <span className="tg-scene__chip-dot" aria-hidden="true" />
                  {SOURCE_LABEL[source]}
                </span>
              )}
              {fresh ? <span className={`tg-scene__chip tg-scene__chip--muted${freshness?.state === 'disconnected' ? ' tg-scene__chip--warn' : ''}`} role="status">{fresh}</span> : null}
              {Readout ? <Readout {...overlayProps} /> : null}
            </div>
            {views.length > 1 ? (
              <Segmented
                className="tg-scene__views"
                size="sm"
                label="Scene view"
                value={current.id}
                onChange={changeView}
                options={views.map((v) => ({ value: v.id, label: v.label }))}
              />
            ) : null}
          </div>
          <div />
          <div className="tg-scene__row tg-scene__row--bottom">
            <div className="tg-scene__legend" aria-label="Evidence key">
              {legend.map((l) => (
                <span key={l.evidence} className="tg-scene__legend-item">
                  <Swatch evidence={l.evidence} color={swatchColor(l.evidence)} width={22} />
                  <b>{EVIDENCE_STYLE[l.evidence].label}</b>
                </span>
              ))}
            </div>
            {folded ? (
              <button ref={exploreRef} type="button" className="tg-scene__tool tg-scene__more" aria-label="Scene tools" title="Scene tools"
                aria-expanded={menuOpen} aria-controls={`${summaryId}-menu`} onClick={() => setMenuOpen((o) => !o)}>
                <MoreHorizontal aria-hidden="true" />
              </button>
            ) : (
            <div className="tg-scene__cluster" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
              {coarse && !expanded ? (
                <button ref={exploreRef} type="button" className="tg-scene__btn" onClick={openExplore}>
                  <Move3d aria-hidden="true" /> Explore
                </button>
              ) : null}
              <div className="tg-scene__tools" role="toolbar" aria-label="Scene tools">
                <button type="button" className="tg-scene__tool" aria-label="Layers" title="Layers" aria-expanded={layersOpen} onClick={() => setLayersOpen((o) => !o)}>
                  <Layers aria-hidden="true" />
                </button>
                <button type="button" className="tg-scene__tool" aria-label="Sensor details" title="Sensor details" aria-pressed={selection?.kind === 'apparatus'}
                  onClick={toggleInfo}>
                  <Info aria-hidden="true" />
                </button>
                <button type="button" className="tg-scene__tool" aria-label="Fit apparatus" title="Fit apparatus" onClick={() => rigRef.current?.fit()}>
                  <Scan aria-hidden="true" />
                </button>
                <button type="button" className="tg-scene__tool" aria-label="Reset view" title="Reset view" onClick={() => rigRef.current?.goTo(current)}>
                  <RotateCcw aria-hidden="true" />
                </button>
                {expanded ? (
                  <button ref={doneRef} type="button" className="tg-scene__tool" aria-label="Done exploring" title="Done" onClick={closeExplore}>
                    <X aria-hidden="true" />
                  </button>
                ) : !coarse ? (
                  <button type="button" className="tg-scene__tool" aria-label="Expand scene" title="Expand" onClick={openExplore}>
                    <Maximize2 aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
            )}
          </div>
        </div>
      ) : null}

      {chrome && folded && menuOpen && !lost && !failed ? (
        <div id={`${summaryId}-menu`} className="tg-scene__panel tg-scene__menu" role="group" aria-label="Scene tools">
          {coarse ? <button type="button" className="tg-scene__menuitem" onClick={fromMenu(openExplore)}><Move3d aria-hidden="true" />Explore</button> : null}
          <button type="button" className="tg-scene__menuitem" aria-expanded={layersOpen} onClick={fromMenu(() => setLayersOpen((o) => !o))}><Layers aria-hidden="true" />Layers</button>
          <button type="button" className="tg-scene__menuitem" aria-pressed={selection?.kind === 'apparatus'} onClick={fromMenu(toggleInfo)}><Info aria-hidden="true" />Sensor details</button>
          <button type="button" className="tg-scene__menuitem" onClick={fromMenu(() => rigRef.current?.fit())}><Scan aria-hidden="true" />Fit apparatus</button>
          <button type="button" className="tg-scene__menuitem" onClick={fromMenu(() => rigRef.current?.goTo(current))}><RotateCcw aria-hidden="true" />Reset view</button>
          {!coarse ? <button type="button" className="tg-scene__menuitem" onClick={fromMenu(openExplore)}><Maximize2 aria-hidden="true" />Expand</button> : null}
        </div>
      ) : null}

      {chrome && layersOpen && !lost && !failed ? (
        <section className="tg-scene__panel tg-scene__popover" aria-label="Layers">
          <div className="tg-scene__panel-head">
            <h3>Layers</h3>
            <button type="button" className="tg-scene__close" aria-label="Close layers" onClick={() => setLayersOpen(false)}><X size={16} aria-hidden="true" /></button>
          </div>
          {layerDefs.map((l) => (
            <label key={l.id} className="tg-scene__layer" data-off={!visible[l.id]}>
              <input type="checkbox" checked={!!visible[l.id]} onChange={() => toggle(l.id)} />
              <span className="tg-scene__layer-name">{l.label}</span>
              <span className="tg-scene__layer-class">
                <Swatch evidence={l.evidence} color={swatchColor(l.evidence)} width={20} />
                {EVIDENCE_STYLE[l.evidence].label}
              </span>
              {l.note ? <span className="tg-scene__layer-note">{l.note}</span> : null}
            </label>
          ))}
          <div className="tg-scene__popover-foot">
            <span>{`Grid ${Math.round(renderer.gridCell * 100)} cm`}</span>
            <span>Keys: arrows, + −, F, 0</span>
          </div>
        </section>
      ) : null}

      {chrome && selection && !lost && !failed ? (
        <section className="tg-scene__panel tg-scene__inspector" aria-label={selection.kind === 'apparatus' ? 'Sensor details' : 'Selected measurement'} aria-live="polite">
          <div className="tg-scene__panel-head">
            <h3>{selection.kind === 'apparatus' ? info.label : selection.kind === 'zone' ? `Zone ${selection.row + 1}, ${selection.col + 1}` : 'Reading'}</h3>
            <button type="button" className="tg-scene__close" aria-label="Close" onClick={() => select(null)}><X size={16} aria-hidden="true" /></button>
          </div>
          {selection.kind === 'apparatus' ? (
            <>
              <dl>
                <dt>Measures</dt><dd>{info.measures}</dd>
                <dt>Unit</dt><dd>{info.unit}</dd>
                {info.range ? (<><dt>Range</dt><dd>{info.range}</dd></>) : null}
                <dt>Calibration</dt>
                <dd className="tg-scene__cal" data-state={info.calibration}>
                  {CAL_TEXT[info.calibration]}{info.calibrationRef ? ` (${info.calibrationRef})` : ''}
                </dd>
              </dl>
              {info.note ? <p>{info.note}</p> : null}
            </>
          ) : Inspect ? <Inspect state={state} template={def} extras={extras} selection={selection} /> : null}
        </section>
      ) : null}

      {lost ? fallback2D : null}
    </div>
  );
}
