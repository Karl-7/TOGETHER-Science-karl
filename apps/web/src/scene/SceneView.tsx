// <SceneView>: renders one scene template with evidence layers, a layer panel and the apparatus inspector.
// The canvas renders on demand only: it redraws when data, theme, selection or the camera change,
// never on its own clock, so analysis and replay run independently of rendering.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { SOURCE_LABEL, type SourceKind } from '@together/protocol';
import { SCENE_TEMPLATES } from '@together/scene';
import { EVIDENCE_STYLE } from './evidence';
import { RENDERERS } from './renderers';
import type { TemplateRenderer } from './renderers/contract';
import { usePrefersReducedMotion, useSceneTheme, type SceneTheme } from './theme';
import type { ApparatusInfo, LayerDef, LayerVisibility, SceneExtras, SceneSelection, SceneState, TemplateId } from './types';
import './scene.css';

export interface SceneViewProps {
  template: TemplateId;
  /** Resolved frame from @together/scene resolveFrame. */
  state: SceneState;
  /** Where the samples come from; shown as text in the layer panel. */
  source: SourceKind;
  /** Analysis results drawn beside the frame (pass events, periods, trail). */
  extras?: SceneExtras;
  /** Initial or controlled layer visibility by layer id (missing ids are visible). */
  layers?: Partial<LayerVisibility>;
  onLayersChange?: (layers: LayerVisibility) => void;
  onSelect?: (selection: SceneSelection | null) => void;
  /** Overrides the apparatus inspector content for this template. */
  apparatus?: ApparatusInfo;
  /** Forces reduced motion; defaults to the OS preference. */
  reducedMotion?: boolean;
  /** Hide the layer panel, inspector and overlays (e.g. thumbnails). */
  chrome?: boolean;
  className?: string;
  style?: CSSProperties;
}

const EMPTY_EXTRAS: SceneExtras = {};

function Stage({ theme, renderer, reducedMotion }: { theme: SceneTheme; renderer: TemplateRenderer; reducedMotion: boolean }) {
  const { camera, invalidate } = useThree();
  useEffect(() => invalidate(), [theme, invalidate]);
  const cell = renderer.gridCell;
  return (
    <>
      <hemisphereLight args={[theme.dark ? '#d8d2c8' : '#fffaf2', theme.dark ? '#1b1a18' : '#d9cdbb', theme.dark ? 0.85 : 1.25]} />
      <directionalLight
        position={[1.5, 2.8, -1.1]}
        intensity={theme.dark ? 1.25 : 1.5}
        color="#fff4e6"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-1.5}
        shadow-camera-right={1.5}
        shadow-camera-top={1.5}
        shadow-camera-bottom={-1.5}
        shadow-bias={-0.0004}
        shadow-radius={6}
      />
      <directionalLight position={[-1.6, 1.4, 2.0]} intensity={theme.dark ? 0.35 : 0.45} color="#e8eef5" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.0005, 0]} receiveShadow>
        <planeGeometry args={[12, 12]} />
        <shadowMaterial transparent opacity={theme.dark ? 0.35 : 0.13} />
      </mesh>
      <Grid
        position={[0, 0, 0]}
        args={[10, 10]}
        cellSize={cell}
        cellThickness={0.6}
        cellColor={theme.grid}
        sectionSize={cell * 5}
        sectionThickness={1}
        sectionColor={theme.gridMajor}
        fadeDistance={6}
        fadeStrength={1.6}
        infiniteGrid
        followCamera={false}
      />
      <OrbitControls
        makeDefault
        camera={camera}
        target={renderer.camera.target}
        enableDamping={!reducedMotion}
        dampingFactor={0.12}
        minDistance={0.25}
        maxDistance={6}
        maxPolarAngle={Math.PI * 0.495}
      />
    </>
  );
}

function Swatch({ evidence, color }: { evidence: LayerDef['evidence']; color: string }) {
  const s = EVIDENCE_STYLE[evidence];
  return (
    <svg className="tg-scene__swatch" width="26" height="8" aria-hidden="true">
      <line x1="1" y1="4" x2="25" y2="4" stroke={color} strokeWidth={s.svgWidth} strokeDasharray={s.svgDash || undefined} strokeLinecap="round" />
    </svg>
  );
}

const CAL_TEXT: Record<ApparatusInfo['calibration'], string> = {
  calibrated: 'Calibrated',
  uncalibrated: 'Not calibrated',
  'not-required': 'Not required',
  unknown: 'Unknown',
};

function Inspector({ info, onClose }: { info: ApparatusInfo; onClose: () => void }) {
  return (
    <section className="tg-scene__panel tg-scene__inspector" aria-label="Apparatus inspector">
      <div className="tg-scene__inspector-head">
        <span className="tg-scene__title">{info.label}</span>
        <button type="button" className="tg-scene__close" onClick={onClose} aria-label="Close inspector">×</button>
      </div>
      <dl>
        <dt>Measures</dt>
        <dd>{info.measures}</dd>
        <dt>Unit</dt>
        <dd>{info.unit}</dd>
        {info.range ? (<><dt>Range</dt><dd>{info.range}</dd></>) : null}
        <dt>Calibration</dt>
        <dd className="tg-scene__cal" data-state={info.calibration}>
          {CAL_TEXT[info.calibration]}{info.calibrationRef ? ` (${info.calibrationRef})` : ''}
        </dd>
      </dl>
      {info.note ? <p style={{ margin: '6px 0 0', color: 'var(--scene-muted)' }}>{info.note}</p> : null}
    </section>
  );
}

export function SceneView({ template, state, source, extras = EMPTY_EXTRAS, layers, onLayersChange, onSelect, apparatus, reducedMotion, chrome = true, className, style }: SceneViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const theme = useSceneTheme(rootRef);
  const prefersReduced = usePrefersReducedMotion();
  const reduced = reducedMotion ?? prefersReduced;
  const renderer = RENDERERS[template];
  const def = SCENE_TEMPLATES[template];

  const [visible, setVisible] = useState<LayerVisibility>(() => ({ ...(layers as LayerVisibility | undefined) }));
  useEffect(() => {
    if (layers) setVisible((v) => ({ ...v, ...(layers as LayerVisibility) }));
  }, [layers]);
  const [selection, setSelection] = useState<SceneSelection | null>(null);
  useEffect(() => setSelection(null), [template]);

  const select = useCallback((sel: SceneSelection | null) => {
    setSelection(sel);
    onSelect?.(sel);
  }, [onSelect]);

  const toggle = (id: string) => {
    setVisible((v) => {
      const next = { ...v, [id]: v[id] === false };
      onLayersChange?.(next);
      return next;
    });
  };

  const layerDefs = useMemo(() => renderer.layers(state, extras), [renderer, state, extras]);
  const info = apparatus ?? (typeof renderer.apparatus === 'function' ? renderer.apparatus(state) : renderer.apparatus);
  const Scene = renderer.Scene;
  const Overlay = renderer.Overlay;
  const cam = renderer.camera;
  const swatchColor = (ev: LayerDef['evidence']) => (ev === 'measured' ? theme.accent : theme.ink);

  return (
    <div ref={rootRef} className={`tg-scene${className ? ` ${className}` : ''}`} style={style} data-template={template}>
      <Canvas
        key={template}
        frameloop="demand"
        shadows
        flat
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        camera={{ position: cam.position, fov: cam.fov ?? 38, near: 0.005, far: 40 }}
        onPointerMissed={() => select(null)}
        onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFSoftShadowMap; }}
        aria-label={`${renderer.title} scene`}
      >
        <Stage theme={theme} renderer={renderer} reducedMotion={reduced} />
        <Scene state={state} template={def} extras={extras} theme={theme} visible={visible} selection={selection} select={select} reducedMotion={reduced} />
      </Canvas>

      {chrome ? (
        <>
          <section className="tg-scene__panel tg-scene__layers" aria-label="Layers">
            <div className="tg-scene__layers-head">
              <span className="tg-scene__title">{renderer.title}</span>
              <span className="tg-scene__source" data-kind={source}>{SOURCE_LABEL[source]}</span>
            </div>
            {layerDefs.map((l) => (
              <label key={l.id} className="tg-scene__layer" data-off={visible[l.id] === false}>
                <input type="checkbox" checked={visible[l.id] !== false} onChange={() => toggle(l.id)} />
                <span className="tg-scene__layer-name">{l.label}</span>
                <span className="tg-scene__layer-class">{EVIDENCE_STYLE[l.evidence].label}</span>
                <Swatch evidence={l.evidence} color={swatchColor(l.evidence)} />
              </label>
            ))}
            <div className="tg-scene__source" style={{ marginTop: 4 }}>{`Grid ${Math.round(renderer.gridCell * 100)} cm`}</div>
          </section>
          {selection?.kind === 'apparatus' ? (
            <Inspector info={info} onClose={() => select(null)} />
          ) : (
            <button type="button" className="tg-scene__apparatus-btn" onClick={() => select({ kind: 'apparatus', id: info.id })}>
              Inspect sensor
            </button>
          )}
          {Overlay ? <Overlay state={state} template={def} extras={extras} visible={visible} selection={selection} select={select} /> : null}
        </>
      ) : null}
    </div>
  );
}
