// Mounts the scene rehearsal when the page URL has ?scene-demo=1 (optionally &template=..&t=..&nearest=1).
// Import it anywhere; it renders nothing otherwise.
import { lazy, Suspense } from 'react';
import type { TemplateId } from './types';

const SceneDemo = lazy(() => import('./Demo'));
const IDS: TemplateId[] = ['tof-lattice', 'pendulum', 'linear-track', 'sensor-bench'];

export function SceneDemoGate() {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  if (!q.has('scene-demo')) return null;
  const tpl = q.get('template') as TemplateId | null;
  const t = q.get('t');
  return (
    <Suspense fallback={null}>
      <SceneDemo
        initialTemplate={tpl && IDS.includes(tpl) ? tpl : 'tof-lattice'}
        initialT={t !== null && Number.isFinite(Number(t)) ? Number(t) : undefined}
        nearestOnly={q.get('nearest') === '1'}
      />
    </Suspense>
  );
}

export default SceneDemoGate;
