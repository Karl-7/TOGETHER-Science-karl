// Equations: every model of an experiment as a live equation, shown with a labelled rehearsal set.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { ExperimentManifest, ModelSpec } from '@together/protocol';
import { Card, EmptyState, SourceIndicator } from '../design';
import { listModelExperiments, loadManifest, rehearsalValues } from './data';
import { LiveEquation } from './LiveEquation';
import './equations.css';

const DEFAULT_EXPERIMENT = 'mechanics.pendulum-period';

type Load = { status: 'loading' } | { status: 'missing' } | { status: 'ready'; manifest: ExperimentManifest };

export default function EquationsPage() {
  const { experimentId } = useParams();
  const id = experimentId ?? DEFAULT_EXPERIMENT;
  const navigate = useNavigate();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [options, setOptions] = useState<Array<{ id: string; title: string }>>([]);

  useEffect(() => {
    let live = true;
    setLoad({ status: 'loading' });
    loadManifest(id).then(
      (m) => live && setLoad(m ? { status: 'ready', manifest: m } : { status: 'missing' }),
      () => live && setLoad({ status: 'missing' }),
    );
    return () => { live = false; };
  }, [id]);
  useEffect(() => { listModelExperiments().then(setOptions, () => setOptions([])); }, []);

  const manifest = load.status === 'ready' ? load.manifest : undefined;
  const pickable = options.some((o) => o.id === id) ? options : manifest ? [{ id, title: manifest.title }, ...options] : options;

  return (
    <main className="eqp">
      <header className="eqp-head">
        <div>
          <p className="eqp-kicker">Live equations</p>
          <h1>{manifest?.title ?? 'Equations'}</h1>
        </div>
        <div className="eqp-controls">
          {pickable.length > 1 && (
            <label className="eqp-pick">
              <span className="sr-only">Experiment</span>
              <select value={id} onChange={(e) => navigate(`/equations/${e.target.value}`)}>
                {pickable.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
              </select>
            </label>
          )}
          <SourceIndicator source="synthetic-fixture" />
        </div>
      </header>

      {load.status === 'loading' && <p className="eqp-status" role="status">Loading…</p>}
      {load.status === 'missing' && <EmptyState title="Experiment not found">“{id}”</EmptyState>}
      {manifest && manifest.models.length === 0 && <EmptyState title="No models" />}
      {manifest?.models.map((model) => <ModelSection key={model.id} manifest={manifest} model={model} />)}
    </main>
  );
}

function ModelSection({ manifest, model }: { manifest: ExperimentManifest; model: ModelSpec }) {
  const values = useMemo(() => rehearsalValues(manifest, model), [manifest, model]);
  return (
    <Card as="section" padding="lg" className="eqp-model" aria-labelledby={`m-${model.id}`}>
      <div>
        <h2 id={`m-${model.id}`}>{model.label}</h2>
        <LiveEquation model={model} values={values} editable />
      </div>
      {(model.assumptions.length > 0 || model.validity) && (
        <aside className="eqp-assume" aria-label={`Assumptions of ${model.label}`}>
          <h3>Assumes</h3>
          {model.assumptions.length > 0 && <ul>{model.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>}
          {model.validity && <p><strong>Valid when:</strong> {model.validity}</p>}
        </aside>
      )}
    </Card>
  );
}
