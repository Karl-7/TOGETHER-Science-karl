// Equations: every model of an experiment as a live equation, shown with a labelled rehearsal set.
// Route: /equations/:experimentId (version pins and package source follow the shared manifest reference).
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import type { ExperimentManifest, ModelSpec } from '@together/protocol';
import { EmptyState, SourceIndicator, useReportSource } from '../design';
import { useLocale, useT } from '../i18n';
import { parseManifestRef } from '../library/data/manifests';
import { listModelExperiments, loadManifest, rehearsalValues } from './data';
import { LiveEquation } from './LiveEquation';
import { equationMessages } from './messages';
import './equations.css';

const DEFAULT_EXPERIMENT = 'mechanics.pendulum-period';

type Load = { status: 'loading' } | { status: 'missing' } | { status: 'ready'; manifest: ExperimentManifest };

export default function EquationsPage() {
  const { experimentId } = useParams();
  const { search } = useLocation();
  const t = useT(equationMessages);
  const ref = useMemo(() => parseManifestRef(experimentId ?? DEFAULT_EXPERIMENT, search), [experimentId, search]);
  const navigate = useNavigate();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [options, setOptions] = useState<Array<{ id: string; title: string }>>([]);
  // Every value on this page is from the labelled rehearsal set.
  useReportSource('synthetic-fixture');

  useEffect(() => {
    let live = true;
    setLoad({ status: 'loading' });
    loadManifest(ref).then(
      (m) => live && setLoad(m ? { status: 'ready', manifest: m } : { status: 'missing' }),
      () => live && setLoad({ status: 'missing' }),
    );
    return () => { live = false; };
  }, [ref]);
  useEffect(() => { listModelExperiments().then(setOptions, () => setOptions([])); }, []);

  const manifest = load.status === 'ready' ? load.manifest : undefined;
  const id = ref.id;
  const pickable = options.some((o) => o.id === id) ? options : manifest ? [{ id, title: manifest.title }, ...options] : options;

  return (
    <main className="eqp">
      <header className="eqp-head">
        <div>
          <p className="eqp-kicker">{t('title')}</p>
          <h1>{manifest?.title ?? t('fallbackTitle')}</h1>
        </div>
        <div className="eqp-controls">
          {pickable.length > 1 && (
            <label className="eqp-pick">
              <span className="sr-only">{t('experiment')}</span>
              <select value={id} onChange={(e) => navigate(`/equations/${e.target.value}`)}>
                {pickable.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
              </select>
            </label>
          )}
          <SourceIndicator source="synthetic-fixture" />
        </div>
      </header>

      {load.status === 'loading' && <p className="eqp-status" role="status">{t('loading')}</p>}
      {load.status === 'missing' && <EmptyState title={t('notFound')}>“{id}”</EmptyState>}
      {manifest && manifest.models.length === 0 && <EmptyState title={t('noModels')} />}
      {manifest?.models.map((model) => <ModelSection key={model.id} manifest={manifest} model={model} />)}
    </main>
  );
}

function ModelSection({ manifest, model }: { manifest: ExperimentManifest; model: ModelSpec }) {
  const t = useT(equationMessages);
  const { locale } = useLocale();
  const values = useMemo(() => rehearsalValues(manifest, model, locale), [manifest, model, locale]);
  return (
    <section className="eqp-model" aria-labelledby={`m-${model.id}`}>
      <div>
        <h2 id={`m-${model.id}`}>{model.label}</h2>
        <LiveEquation model={model} values={values} editable />
      </div>
      {(model.assumptions.length > 0 || model.validity) && (
        <aside className="eqp-assume" aria-label={t('assumptionsOf', { m: model.label })}>
          <h3>{t('assumes')}</h3>
          {model.assumptions.length > 0 && <ul>{model.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>}
          {model.validity && <p><strong>{t('validWhen')}</strong> {model.validity}</p>}
        </aside>
      )}
    </section>
  );
}
