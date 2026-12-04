// Hypothesis Arena: students commit competing hypotheses before measuring, see each one against the data,
// and get a suggested next trial they may take or ignore.
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Lock, Plus, X } from 'lucide-react';
import type { ExperimentManifest } from '@together/protocol';
import {
  compareHypotheses, expandCandidates, fmt, hypothesisFromExpression, nextTrial, prettyExpression,
  type CandidateSpec, type Hypothesis, type NextTrialResult, type NoiseModel,
} from '@together/discovery';
import { Button, Card, IconButton, Tag, cx } from '../design';
import { arenaAxes, manifestCandidates, type ArenaAxes } from './arenaSetup';
import { ArenaPlot, HYPOTHESIS_DASH } from './ArenaPlot';
import './arena.css';

export interface ArenaTrial {
  id?: string;
  /** Value of the controlled variable (e.g. length L in the manifest's unit). */
  x: number;
  /** Measured result (e.g. period T). */
  y: number;
  /** Standard uncertainty of y, when known. */
  sy?: number;
}

export interface HypothesisArenaProps {
  experiment: ExperimentManifest;
  /** Completed measurements, one per trial. */
  trials: ArenaTrial[];
  /** Called only when the student accepts the suggested condition. */
  onPick?: (condition: number, suggestion: NextTrialResult) => void;
  /** Lock hypotheses (recording has started). Defaults to locked once any trial exists. */
  locked?: boolean;
  /** Controlled hypotheses; omit to let the arena keep its own list. */
  hypotheses?: Hypothesis[];
  onHypothesesChange?: (hypotheses: Hypothesis[]) => void;
  /** Name stored with each hypothesis the student writes. */
  author?: string;
  /** Teacher-approved conditions. Defaults to the manifest's planned values. */
  candidates?: CandidateSpec;
  /** Expected uncertainty of one trial. Without it, uncertainty comes from the data. */
  noiseModel?: NoiseModel;
  className?: string;
}

const LETTERS = 'ABCDEFGH';
const MAX_HYPOTHESES = LETTERS.length;

function presets(ax: ArenaAxes): { expression: string; text: string }[] {
  const s = ax.symbol;
  return [
    { expression: 'k', text: `${ax.ySymbol} = constant` },
    { expression: `k*${s}`, text: `${ax.ySymbol} ∝ ${s}` },
    { expression: `k*${s}^0.5`, text: `${ax.ySymbol} ∝ √${s}` },
    { expression: `k*${s}^2`, text: `${ax.ySymbol} ∝ ${s}²` },
  ];
}

export function HypothesisArena({
  experiment, trials, onPick, locked, hypotheses, onHypothesesChange, author = 'Student', candidates, noiseModel, className,
}: HypothesisArenaProps) {
  const ax = useMemo(() => arenaAxes(experiment), [experiment]);
  const [own, setOwn] = useState<Hypothesis[]>([]);
  const list = hypotheses ?? own;
  const setList = (next: Hypothesis[]) => { if (!hypotheses) setOwn(next); onHypothesesChange?.(next); };
  const isLocked = locked ?? trials.length > 0;

  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  const data = useMemo(() => trials.map(({ x, y, sy }) => (sy !== undefined ? { x, y, sy } : { x, y })), [trials]);
  const allowed = useMemo<CandidateSpec | null>(() => {
    if (candidates) return candidates;
    const fromManifest = manifestCandidates(experiment);
    if (fromManifest) return fromManifest;
    const xs = data.map((d) => d.x);
    return xs.length ? [...new Set(xs)] : null;
  }, [candidates, experiment, data]);
  const opts = { symbol: ax.symbol, unit: ax.xUnit, yUnit: ax.yUnit, noiseModel };
  const comparison = useMemo(
    () => (list.length && data.length ? compareHypotheses(list, data, { ...opts, candidates: allowed ?? undefined }) : null),
    [list, data, allowed, noiseModel, ax], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const suggestion = useMemo(
    () => (allowed && list.length >= 2 ? comparison?.suggestion ?? nextTrial(list, data, { ...opts, candidates: allowed }) : null),
    [comparison, allowed, list, data, noiseModel, ax], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const letterOf = (h: Hypothesis) => LETTERS[list.indexOf(h)] ?? '?';
  const add = (expression: string) => {
    if (isLocked) return;
    if (list.some((h) => h.expression.replace(/\s+/g, '') === expression.replace(/\s+/g, ''))) {
      setError('That hypothesis is already in the arena.');
      return;
    }
    const used = new Set(list.map((h) => h.id));
    const letter = [...LETTERS].find((l) => !used.has(`h-${l}`)) ?? String(list.length);
    const r = hypothesisFromExpression(expression, { id: `h-${letter}`, label: `Hypothesis ${letter}`, author, variable: ax.symbol, constants: ax.constants });
    if (!r.hypothesis) { setError(r.error ?? 'Cannot use that expression.'); return; }
    setError(null);
    setDraft('');
    setList([...list, r.hypothesis]);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); add(draft); };
  const remaining = presets(ax).filter((p) => !list.some((h) => h.expression === p.expression));
  const rankOf = (id: string) => comparison?.ranking.find((r) => r.hypothesis.id === id);
  const xs = allowed ? expandCandidates(allowed) : [];
  const canPick = !!suggestion && suggestion.condition !== null && suggestion.verdict !== 'cannot-distinguish';

  return (
    <section className={cx('hya', className)} aria-labelledby={`${inputId}-title`}>
      <header className="hya-head">
        <h3 id={`${inputId}-title`}>Hypotheses</h3>
        {isLocked
          ? <Tag icon={<Lock />}>Locked</Tag>
          : <span className="hya-hint">Add two or more before recording.</span>}
      </header>

      {list.length > 0 && !(isLocked && data.length > 0) && (
        <ol className="hya-list">
          {list.map((h, i) => (
            <li key={h.id} className="hya-item">
              <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" focusable="false" className="hya-swatch">
                <line x1="1" y1="5" x2="27" y2="5" strokeDasharray={HYPOTHESIS_DASH[i % HYPOTHESIS_DASH.length]} />
              </svg>
              <span className="hya-item__name">{LETTERS[i]}</span>
              <code className="hya-item__expr">{ax.ySymbol} = {prettyExpression(h.expression)}</code>
              {!isLocked && (
                <IconButton label={`Remove hypothesis ${LETTERS[i]}`} icon={<X />} size="sm" onClick={() => setList(list.filter((o) => o !== h))} />
              )}
            </li>
          ))}
        </ol>
      )}

      {!isLocked && list.length < MAX_HYPOTHESES && (
        <div className="hya-add">
          {remaining.length > 0 && (
            <div className="hya-presets" role="group" aria-label="Common hypotheses">
              {remaining.map((p) => (
                <Button key={p.expression} size="sm" variant="secondary" icon={<Plus />} onClick={() => add(p.expression)}>{p.text}</Button>
              ))}
            </div>
          )}
          <form className="hya-form" onSubmit={submit}>
            <label htmlFor={inputId}><span className="sr-only">Your own hypothesis: </span>{ax.ySymbol} =</label>
            <input
              id={inputId}
              value={draft}
              onChange={(e) => { setDraft(e.target.value); setError(null); }}
              placeholder={`k*${ax.symbol}^0.5`}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
            />
            <Button type="submit" size="sm">Add</Button>
          </form>
          <p id={errorId} className="hya-error" role="alert">{error}</p>
        </div>
      )}

      {data.length > 0 && list.length > 0 && (
        <ArenaPlot axes={ax} data={data} hypotheses={list} comparison={comparison} suggested={canPick ? suggestion!.condition : null} candidates={xs} />
      )}

      {comparison && (
        <div className="hya-verdict" role="status">
          <p>{comparison.summary}</p>
        </div>
      )}

      {suggestion && suggestion.condition !== null && (
        <Card tone="subtle" padding="sm" className="hya-next">
          <h4>{onPick && canPick ? 'Suggested next trial' : `Suggested next trial: ${ax.symbol} ≈ ${fmt(suggestion.condition)} ${ax.xUnit}`}</h4>
          <p>{suggestion.rationale}</p>
          {onPick && canPick && (
            <Button size="sm" onClick={() => onPick(suggestion.condition!, suggestion)}>
              Use {ax.symbol} = {fmt(suggestion.condition)} {ax.xUnit}
            </Button>
          )}
        </Card>
      )}

      {comparison && comparison.ranking.length > 0 && (
        <table className="hya-table">
          <caption className="sr-only">Fit of each hypothesis to the measurements</caption>
          <thead>
            <tr><th scope="col"><span className="sr-only">Hypothesis</span></th><th scope="col">k</th><th scope="col">Within 2σ</th><th scope="col">vs best</th></tr>
          </thead>
          <tbody>
            {list.map((h) => {
              const r = rankOf(h.id);
              const f = r?.fit;
              const k = f?.params[h.freeParams[0] ?? ''];
              return (
                <tr key={h.id}>
                  <th scope="row">{letterOf(h)}</th>
                  <td>{!f?.ok ? '–' : k ? `${fmt(k.value, 4)}${Number.isFinite(k.sigma) ? ` ± ${fmt(k.sigma, 2)}` : ''}` : 'none'}</td>
                  <td>{f?.ok && f.normalized ? `${r!.within2Sigma} of ${f.n}` : '–'}</td>
                  <td>{!f?.ok ? (f?.error ?? '–') : r!.rank === 1 ? 'Best' : `ΔAIC ${fmt(r!.deltaAic, 2)}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {comparison && <p className="hya-caveat">{comparison.caveats.join(' ')}</p>}
    </section>
  );
}
