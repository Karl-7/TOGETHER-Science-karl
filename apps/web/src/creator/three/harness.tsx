/**
 * Development harness for the 3D labs: /three-harness.html?lab=<id>&input=<value>&t=<seconds>&<control>=<value>[&generic=1][&example=1]
 * Renders one lab's 3D scene with its real LabSpec expressions, an input slider, and a frozen time when `t` is
 * given (for repeatable screenshots). `generic=1` shows the studio view every lab can use; `example=1` takes the lab from the
 * built-in EXAMPLE_LABS instead of labs/*.json. Not part of the built app.
 */
import { StrictMode, Suspense, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { compileLab, EXAMPLE_LABS, validateLabSpec, type LabSpec } from '@together/labspec';
import { GENERIC_3D, LAB_3D } from './registry';
import type { LabFrame } from './types';

const files = import.meta.glob<{ default: unknown }>('../../../../../labs/*.json', { eager: true });
const labs: Record<string, LabSpec> = {};
for (const mod of Object.values(files)) {
  const r = validateLabSpec(mod.default);
  if (r.ok) labs[r.spec.id] = r.spec;
}
const examples: Record<string, LabSpec> = Object.fromEntries(EXAMPLE_LABS.map((l) => [l.id, l]));

function Harness() {
  const q = new URLSearchParams(location.search);
  const id = q.get('lab') ?? 'pendulum-length-and-period';
  const spec = (q.has('example') ? examples : labs)[id];
  const Scene = q.has('generic') ? GENERIC_3D : LAB_3D[id];
  const frozenT = q.has('t') ? Number(q.get('t')) : null;
  const [input, setInput] = useState(() => (q.has('input') ? Number(q.get('input')) : spec ? (spec.input.min + spec.input.max) / 2 : 0));
  const inputRef = useRef(input);
  inputRef.current = input;
  const runtime = useMemo(() => (spec ? compileLab(spec) : null), [spec]);
  const controls = useMemo(() => {
    const c = runtime ? runtime.initialControls() : {};
    for (const k of Object.keys(c)) if (q.has(k)) c[k] = Number(q.get(k));
    return c;
  }, [runtime]);
  const start = useRef(performance.now());
  const frame = (): LabFrame => {
    const t = frozenT ?? (performance.now() - start.current) / 1000;
    const vars = runtime ? runtime.scope(inputRef.current, controls, t) : {};
    return { t, input: inputRef.current, controls, vars };
  };
  if (!spec) return <p style={{ padding: 24 }}>No valid lab file labs/{id}.json yet. Known: {Object.keys(labs).join(', ')}</p>;
  if (!Scene) return <p style={{ padding: 24 }}>No 3D scene registered for {id}.</p>;
  return (
    <div style={{ height: '100%', display: 'grid', gridTemplateRows: '1fr auto' }}>
      <Suspense fallback={<p style={{ padding: 24 }}>Loading</p>}>
        <Scene spec={spec} frame={frame} reducedMotion={false} />
      </Suspense>
      <label style={{ padding: 12, display: 'flex', gap: 12, alignItems: 'center' }}>
        {spec.input.label}
        <input type="range" min={spec.input.min} max={spec.input.max} step={(spec.input.max - spec.input.min) / 200} value={input} onChange={(e) => setInput(Number(e.target.value))} style={{ flex: 1 }} />
        {input.toFixed(1)} {spec.input.unit}
      </label>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
