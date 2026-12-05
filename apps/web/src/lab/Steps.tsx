// The student's steps beside the scene: predict (a tap commits a choice), set up the trial, see results.
import { useState } from 'react';
import type { ExperimentManifest, Variable } from '@together/protocol';
import { useLocale } from '../i18n';
import type { LabTrial, Prediction } from './notebook';
import { useLabT } from './parts';
import { modeOf } from './source';

type PromptSpec = NonNullable<ExperimentManifest['learner']['prediction']>;

export function PredictStep({ prompt, prediction, skipped, locked, onCommit, onChange, onSkip, compact }: {
  prompt: PromptSpec; prediction: Prediction | null; skipped: boolean; locked: boolean;
  onCommit(p: Prediction): void; onChange(): void; onSkip(): void; compact?: boolean;
}) {
  const t = useLabT();
  const [draft, setDraft] = useState('');
  const commit = (value: string) => onCommit({ kind: prompt.kind, value, unit: prompt.unit, committedAt: new Date().toISOString() });

  if (prediction || skipped) {
    return (
      <div className="lab-predicted" aria-live="polite">
        <p className="lab-predicted-text">
          <span className="lab-muted">{t('predict.yours')}</span>
          <strong>{prediction ? `${prediction.value}${prediction.unit ? ` ${prediction.unit}` : ''}` : t('predict.skipped')}</strong>
        </p>
        {locked
          ? <p className="lab-muted lab-small">{t('predict.locked')}</p>
          : <button type="button" className="lab-linkbtn" onClick={onChange}>{t('predict.change')}</button>}
      </div>
    );
  }
  return (
    <div className="lab-predict">
      <p className="lab-prompt" id="lab-predict-prompt">{prompt.prompt}</p>
      {prompt.kind === 'choice' && prompt.choices?.length ? (
        <div className="lab-choices" role="group" aria-labelledby="lab-predict-prompt" data-compact={compact || undefined}>
          {prompt.choices.map((c) => (
            <button key={c} type="button" className="lab-choice" onClick={() => commit(c)}>{c}</button>
          ))}
        </div>
      ) : (
        <form className="lab-predict-form" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) commit(draft.trim()); }}>
          {prompt.kind === 'value' ? (
            <label className="lab-field">
              <span className="lab-field-label">{t('predict.value')}</span>
              <span className="lab-field-row">
                <input type="number" step="any" inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} />
                {prompt.unit && <span className="lab-unit">{prompt.unit}</span>}
              </span>
            </label>
          ) : (
            <label className="lab-field">
              <span className="lab-field-label">{t('predict.text')}</span>
              <textarea className="lab-textarea" rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} />
            </label>
          )}
          <button type="submit" className="lab-btn" disabled={!draft.trim()}>{t('predict.commit')}</button>
        </form>
      )}
      <button type="button" className="lab-linkbtn lab-skip" onClick={onSkip}>{t('predict.skip')}</button>
    </div>
  );
}

export function plannedValues(manifest: ExperimentManifest, v: Variable): number[] {
  return manifest.acquisition.trials.conditions.find((c) => c.variable === v.id)?.values ?? [];
}

/** Condition fields for the next trial. Planned values are one tap away. */
export function TrialFields({ manifest, vars, inputs, setInput, disabled, optional }: {
  manifest: ExperimentManifest; vars: Variable[]; inputs: Record<string, string>; setInput(id: string, v: string): void; disabled: boolean; optional?: boolean;
}) {
  const t = useLabT();
  const { formatNumber } = useLocale();
  return (
    <>
      {vars.map((v) => {
        const planned = plannedValues(manifest, v);
        const hintId = `lab-hint-${v.id}`;
        const instrument = v.source.kind === 'manual' ? v.source.instrument : undefined;
        return (
          <div key={v.id} className="lab-field">
            <label className="lab-field-label" htmlFor={`lab-in-${v.id}`}>
              {v.label}{optional ? <span className="lab-muted"> ({t('trial.optional')})</span> : null}
            </label>
            <span className="lab-field-row">
              <input id={`lab-in-${v.id}`} type="number" inputMode="decimal" disabled={disabled}
                step={v.source.kind === 'manual' ? v.source.resolution ?? 'any' : 'any'}
                value={inputs[v.id] ?? ''} onChange={(e) => setInput(v.id, e.target.value)} aria-describedby={instrument || planned.length ? hintId : undefined} />
              <span className="lab-unit">{v.unit}</span>
            </span>
            {(instrument || planned.length > 0) && (
              <div id={hintId} className="lab-field-hint">
                {instrument && <span>{t('trial.measureWith', { instrument })}</span>}
                {planned.length > 0 && (
                  <span className="lab-planned" role="group" aria-label={`${t('trial.planned')}: ${v.label}`}>
                    {planned.map((p) => (
                      <button key={p} type="button" className="lab-chip" disabled={disabled} aria-pressed={inputs[v.id] === String(p)}
                        onClick={() => setInput(v.id, String(p))}>{formatNumber(p)}</button>
                    ))}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

const MODE_WORD = { live: 'mode.live', recorded: 'mode.recorded', rehearsal: 'mode.rehearsal' } as const;

/** Recorded trials: one row each, the selected one shown on the stage. */
export function TrialList({ trials, selectedId, onSelect, condition, resultOf }: {
  trials: LabTrial[]; selectedId: string | null; onSelect(id: string | null): void;
  condition(t: LabTrial): string; resultOf(t: LabTrial): string;
}) {
  const t = useLabT();
  if (!trials.length) return null;
  return (
    <ol className="lab-trials">
      {trials.map((tr) => {
        const mode = modeOf(tr.source);
        return (
          <li key={tr.id}>
            <button type="button" className="lab-trial" aria-pressed={selectedId === tr.id} onClick={() => onSelect(selectedId === tr.id ? null : tr.id)}>
              <span className="lab-trial-n">{tr.index}</span>
              <span className="lab-trial-cond">{condition(tr)}</span>
              <span className="lab-trial-res">{resultOf(tr)}</span>
              {mode && <span className="lab-trial-src" data-mode={mode}>{t(MODE_WORD[mode])}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
