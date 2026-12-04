// Route-free scene demo: every template on rehearsal (synthetic) data, with replay.
import { useMemo, useState } from 'react';
import { SCENE_TEMPLATES, resolveFrame } from '@together/scene';
import { SceneView } from './SceneView';
import { TimelineScrubber, useReplayClock } from './TimelineScrubber';
import { demoScenario } from './demoData';
import type { TemplateId } from './types';
import { RENDERERS } from './renderers';
import './scene.css';

const TEMPLATES: TemplateId[] = ['tof-lattice', 'pendulum', 'linear-track', 'sensor-bench'];
const START: Record<TemplateId, number> = { 'tof-lattice': 6.4, pendulum: 9.15, 'linear-track': 4.2, 'sensor-bench': 3 };

export interface SceneDemoProps {
  initialTemplate?: TemplateId;
  initialT?: number;
  nearestOnly?: boolean;
}

function DemoScene({ template, nearestOnly, initialT }: { template: TemplateId; nearestOnly: boolean; initialT?: number }) {
  const scenario = useMemo(() => demoScenario(template, { nearestOnly }), [template, nearestOnly]);
  const clock = useReplayClock(0, scenario.duration, { initial: initialT ?? START[template] });
  const t = clock.t;
  const state = useMemo(() => resolveFrame(SCENE_TEMPLATES[template], scenario.bindings, scenario.values, t), [template, scenario, t]);
  const extras = useMemo(() => scenario.extrasAt(t), [scenario, t]);
  return (
    <>
      <div style={{ height: 'min(68vh, 600px)' }}>
        <SceneView template={template} state={state} source="synthetic-fixture" extras={extras} />
      </div>
      <TimelineScrubber t0={0} t1={scenario.duration} t={t} onChange={clock.seek} playing={clock.playing} onPlayingChange={clock.setPlaying} marks={extras.passes} />
    </>
  );
}

export function SceneDemo({ initialTemplate = 'tof-lattice', initialT, nearestOnly: initialNearest = false }: SceneDemoProps) {
  const [template, setTemplate] = useState<TemplateId>(initialTemplate);
  const [nearestOnly, setNearestOnly] = useState(initialNearest);
  return (
    <section className="tg-scene-demo" aria-label="Scene rehearsal" style={{ display: 'grid', gap: 10, padding: 16, maxWidth: 1180, margin: '0 auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <div role="tablist" aria-label="Scene" style={{ display: 'flex', gap: 4 }}>
          {TEMPLATES.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={template === id}
              onClick={() => setTemplate(id)}
              className="tg-scene-demo__tab"
            >
              {RENDERERS[id].title}
            </button>
          ))}
        </div>
        {template === 'tof-lattice' ? (
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={nearestOnly} onChange={(e) => setNearestOnly(e.target.checked)} />
            Current firmware
          </label>
        ) : null}
      </div>
      <DemoScene key={`${template}-${nearestOnly}`} template={template} nearestOnly={nearestOnly} initialT={template === initialTemplate ? initialT : undefined} />
    </section>
  );
}

export default SceneDemo;
