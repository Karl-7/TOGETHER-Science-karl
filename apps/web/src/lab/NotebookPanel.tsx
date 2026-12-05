// Auto-generated notebook: one entry per trial, notes anchored to time ranges, JSON and CSV export.
import { SOURCE_LABEL, type ExperimentManifest, type StationProfile } from '@together/protocol';
import { toSig } from './analysis';
import { download, notebookJson, quality, samplesCsv, type LabTrial } from './notebook';

export function NotebookPanel({ manifest, trials, station, explanation, onDeleteNote, actions = true }: {
  manifest: ExperimentManifest; trials: LabTrial[]; station: StationProfile | null; explanation: string; onDeleteNote(trialId: string, noteId: string): void;
  /** Show the export buttons (off when the saved result already offers them). */
  actions?: boolean;
}) {
  const done = trials.filter((t) => t.state !== 'recording');
  const base = `${manifest.id}-${new Date().toISOString().slice(0, 10)}`;
  const variable = (id: string) => manifest.variables.find((v) => v.id === id);
  return (
    <div className="lab-notebook">
      {actions && <div className="lab-notebook-actions">
        <button type="button" className="lab-btn" disabled={!done.length}
          onClick={() => download(`${base}.json`, JSON.stringify(notebookJson(manifest, done, station, explanation), null, 2), 'application/json')}>Export JSON</button>
        <button type="button" className="lab-btn" disabled={!done.length}
          onClick={() => download(`${base}-samples.csv`, samplesCsv(done), 'text/csv')}>Export CSV</button>
      </div>}
      {!done.length && <p className="lab-empty">Each recording adds an entry here.</p>}
      {done.map((t) => {
        const q = quality(t.samples);
        return (
          <article key={t.id} className="lab-entry" aria-labelledby={`entry-${t.id}`}>
            <h3 id={`entry-${t.id}`}>Trial {t.index} <span className="lab-entry-time tnum">{new Date(t.startedAt).toLocaleTimeString()}</span></h3>
            <dl className="lab-entry-grid">
              <dt>Question</dt><dd>{manifest.learning.question}</dd>
              <dt>Prediction</dt><dd>{t.prediction ? `${t.prediction.value}${t.prediction.unit ? ` ${t.prediction.unit}` : ''}` : 'None recorded'}</dd>
              <dt>Setup</dt>
              <dd>{[...Object.entries(t.conditions).map(([k, v]) => `${variable(k)?.label ?? k}: ${v} ${variable(k)?.unit ?? ''}`),
                ...Object.entries(t.manual).filter(([k]) => !(k in t.conditions)).map(([k, m]) => `${variable(k)?.label ?? k}: ${m.value} ${m.unit} (${m.instrument})`)].join(' · ') || '–'}</dd>
              <dt>Device</dt><dd>{t.station ? `${t.station.label} (${SOURCE_LABEL[t.source]})` : SOURCE_LABEL[t.source]}</dd>
              <dt>Samples</dt>
              <dd>{q.samples} readings{q.observedRateHz ? ` at ${toSig(q.observedRateHz, 2)}/s` : ''}{q.invalid ? `, ${q.invalid} invalid` : ''}{q.gaps ? `, ${q.gaps} gap${q.gaps > 1 ? 's' : ''}` : ''}{t.state === 'interrupted' ? ' · interrupted' : ''}</dd>
              <dt>Results</dt>
              <dd>{t.results.length ? <ul>{t.results.map((r) => <li key={r.nodeId} data-ok={r.ok}>{r.text}</li>)}</ul> : 'No results'}</dd>
              {t.model && <><dt>Model</dt><dd>{t.model.label}: {toSig(t.model.value, 3)} {t.model.unit}. {t.model.verdict}</dd></>}
              {t.roles && <><dt>Roles</dt><dd>{Object.entries(t.roles).map(([role, who]) => `${role}: ${who}`).join(' · ')}</dd></>}
              <dt>Notes</dt>
              <dd>
                {t.notes.length ? (
                  <ul className="lab-notes">
                    {t.notes.map((n) => (
                      <li key={n.id}>
                        {n.t0 !== undefined && <span className="lab-note-range">{n.t0.toFixed(1)}–{n.t1?.toFixed(1)} s</span>} {n.text}
                        <button type="button" className="lab-link" aria-label={`Delete note: ${n.text}`} onClick={() => onDeleteNote(t.id, n.id)}>Delete</button>
                      </li>
                    ))}
                  </ul>
                ) : 'None'}
              </dd>
            </dl>
          </article>
        );
      })}
    </div>
  );
}
