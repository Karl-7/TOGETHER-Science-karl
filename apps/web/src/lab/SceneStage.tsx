// The live phenomenon. Uses the shared <SceneView> renderer when it is present; otherwise a plain
// measured-distance drawing fills the slot (SCENE SLOT: replaced automatically once ../scene exports SceneView).
import { Component, lazy, Suspense, useMemo, type ComponentType, type ReactNode } from 'react';
import type { ExperimentManifest, Sample } from '@together/protocol';
import { resolveSceneState, sceneTemplate } from './integrations';

type SceneViewType = ComponentType<{ template: string; state: unknown; bindings?: unknown; reducedMotion?: boolean; chrome?: boolean; className?: string }>;

const SCENE_MODULES = import.meta.glob(['../scene/index.ts', '../scene/index.tsx', '../scene/SceneView.tsx']);
const sceneKey = ['../scene/index.ts', '../scene/index.tsx', '../scene/SceneView.tsx'].find((k) => SCENE_MODULES[k]);
const LazySceneView: SceneViewType | null = sceneKey
  ? (lazy(async () => {
      const mod = (await SCENE_MODULES[sceneKey]!()) as { SceneView?: SceneViewType };
      if (!mod.SceneView) throw new Error('SceneView not exported yet');
      return { default: mod.SceneView };
    }) as unknown as SceneViewType)
  : null;

class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export interface SceneInputs {
  /** Samples per binding source ("var:range" etc.), already in time order. */
  series: Record<string, { unit: string; samples: Sample[] }>;
  /** Single values per binding source (manual conditions, derived results, model values). */
  values: Record<string, { unit: string; value: number | null }>;
  t?: number;
}

export function SceneStage({ manifest, inputs, latest, unit, reducedMotion }: {
  manifest: ExperimentManifest; inputs: SceneInputs; latest: number | undefined; unit: string; reducedMotion: boolean;
}) {
  const templateId = manifest.visualization.scene;
  const template = useMemo(() => sceneTemplate(templateId), [templateId]);
  const hasTemplate = typeof template === 'object';

  const state = useMemo(() => {
    if (!hasTemplate) return null;
    const values: Record<string, unknown> = {};
    for (const [k, s] of Object.entries(inputs.series)) {
      values[k] = {
        kind: 'series', unit: s.unit,
        samples: s.samples.map((x) => ({ t: x.t, value: typeof x.value === 'number' && x.quality.every((q) => q === 'ok') ? x.value : null, quality: x.quality })),
      };
    }
    const t = inputs.t ?? 0;
    for (const [k, v] of Object.entries(inputs.values)) {
      values[k] = { kind: 'series', unit: v.unit, staleAfterS: Number.POSITIVE_INFINITY, samples: [{ t: -1e9, value: v.value }] };
    }
    return resolveSceneState(template, manifest.visualization.bindings, values, inputs.t === undefined ? undefined : t);
  }, [hasTemplate, template, inputs, manifest.visualization.bindings]);

  const fallback = <DistanceDrawing value={latest} unit={unit} />;
  if (!LazySceneView || !hasTemplate || !state) return <div className="lab-scene">{fallback}</div>;
  return (
    <div className="lab-scene">
      <SceneBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <LazySceneView template={templateId} state={state} reducedMotion={reducedMotion} />
        </Suspense>
      </SceneBoundary>
    </div>
  );
}

/** Minimal honest drawing: sensor on the left, a bar to the nearest target, the measured value. */
function DistanceDrawing({ value, unit }: { value: number | undefined; unit: string }) {
  const max = 500;
  const x = value === undefined ? null : 60 + Math.min(1, value / max) * 480;
  return (
    <svg className="lab-scene-fallback" viewBox="0 0 600 220" role="img" aria-label={value === undefined ? 'No reading' : `Nearest target ${value} ${unit} from the sensor`}>
      <rect x="20" y="80" width="40" height="60" rx="6" className="lab-sensor" />
      <text x="40" y="160" textAnchor="middle" className="lab-scene-caption">sensor</text>
      {x === null ? (
        <text x="300" y="115" textAnchor="middle" className="lab-scene-caption">No reading</text>
      ) : (
        <>
          <line x1="60" y1="110" x2={x} y2="110" className="lab-beam" />
          <rect x={x} y="70" width="10" height="80" rx="3" className="lab-target" />
          <text x={(60 + x) / 2} y="98" textAnchor="middle" className="lab-scene-value">{value} {unit}</text>
          <text x={(60 + x) / 2} y="132" textAnchor="middle" className="lab-scene-caption">measured</text>
        </>
      )}
    </svg>
  );
}
