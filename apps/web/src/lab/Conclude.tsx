// The Result view: the conclusion in the student's words, saving the investigation, and everything that
// belongs to the saved result (Compare, export, notebook).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Check, Download, GitCompare } from 'lucide-react';
import { SOURCE_LABEL, type ExperimentManifest, type StationProfile } from '@together/protocol';
import { Button } from '../design';
import { download, notebookJson, samplesCsv, type LabTrial, type Prediction } from './notebook';
import { NotebookPanel } from './NotebookPanel';
import { useLabT } from './parts';
import type { SavedRef } from './persist';

export function Conclude({ manifest, trials, prediction, explanation, setExplanation, saved, saving, saveError, onSave, onStartOver, station, onDeleteNote }: {
  manifest: ExperimentManifest; trials: LabTrial[]; prediction: Prediction | null;
  explanation: string; setExplanation(v: string): void;
  saved: SavedRef[]; saving: boolean; saveError: string; onSave(): void; onStartOver(): void;
  station: StationProfile | null; onDeleteNote(trialId: string, noteId: string): void;
}) {
  const t = useLabT();
  const [notebook, setNotebook] = useState(false);
  const done = trials.filter((x) => x.state !== 'recording');
  const savedIds = new Set(saved.flatMap((s) => s.trialIds));
  const unsaved = done.filter((x) => !savedIds.has(x.id));
  const base = `${manifest.id}-${new Date().toISOString().slice(0, 10)}`;
  const latest = saved.at(-1);

  return (
    <div className="lab-conclude">
      <section aria-labelledby="lab-conclude-h">
        <h2 id="lab-conclude-h" className="lab-section-h">{t('conclude.title')}</h2>
        <p className="lab-question">{manifest.learning.question}</p>
        {prediction && <p className="lab-muted">{t('conclude.predicted', { p: `${prediction.value}${prediction.unit ? ` ${prediction.unit}` : ''}` })}</p>}
        <label className="lab-field" htmlFor="lab-explanation">
          <span className="lab-field-label">{t('conclude.question')}</span>
          <textarea id="lab-explanation" className="lab-textarea" rows={4} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
        </label>
      </section>

      <section className="lab-save" aria-labelledby="lab-save-h">
        <h2 id="lab-save-h" className="sr-only">{t('conclude.save')}</h2>
        {!done.length ? (
          <p className="lab-empty">{t('conclude.empty')}</p>
        ) : (
          <>
            {saved.length > 0 && (
              <div className="lab-saved" role="status">
                <Check size={18} aria-hidden="true" />
                <div>
                  <p className="lab-saved-title">{t('conclude.saved')}</p>
                  {saved.map((s) => (
                    <p key={s.runId} className="lab-muted lab-small tnum">{t('conclude.savedDetail', { trials: s.trials === 1 ? t('conclude.trialOne') : t('conclude.trialCount', { n: s.trials }), samples: s.samples, source: SOURCE_LABEL[s.source] })}</p>
                  ))}
                </div>
              </div>
            )}
            {unsaved.length > 0 && (
              <div className="lab-save-row">
                {saved.length > 0 && <p className="lab-muted">{t('conclude.moreTrials', { n: unsaved.length })}</p>}
                <Button variant="primary" onClick={onSave} disabled={saving}>{saving ? t('conclude.saving') : t('conclude.save')}</Button>
                {saveError && <p className="lab-error" role="alert">{t('conclude.failed', { why: saveError })}</p>}
              </div>
            )}
            <div className="lab-result-actions" role="group" aria-label={t('view.result')}>
              {latest && (
                <Link className="lab-action" to={`/compare?experiment=${encodeURIComponent(manifest.id)}&run=${encodeURIComponent(latest.runId)}`}>
                  <GitCompare size={18} aria-hidden="true" />{t('conclude.compare')}
                </Link>
              )}
              <button type="button" className="lab-action" onClick={() => download(`${base}.json`, JSON.stringify(notebookJson(manifest, done, station, explanation), null, 2), 'application/json')}>
                <Download size={18} aria-hidden="true" />{t('conclude.exportJson')}
              </button>
              <button type="button" className="lab-action" onClick={() => download(`${base}-samples.csv`, samplesCsv(done), 'text/csv')}>
                <Download size={18} aria-hidden="true" />{t('conclude.exportCsv')}
              </button>
              <button type="button" className="lab-action" aria-expanded={notebook} onClick={() => setNotebook((v) => !v)}>
                <BookOpen size={18} aria-hidden="true" />{notebook ? t('conclude.hideNotebook') : t('conclude.notebook')}
              </button>
            </div>
          </>
        )}
      </section>

      {notebook && <NotebookPanel manifest={manifest} trials={done} station={station} explanation={explanation} onDeleteNote={onDeleteNote} actions={false} />}

      {(done.length > 0 || saved.length > 0) && (
        <button type="button" className="lab-linkbtn lab-startover" onClick={onStartOver}>{saved.length ? t('conclude.again') : t('resume.startOver')}</button>
      )}
    </div>
  );
}
