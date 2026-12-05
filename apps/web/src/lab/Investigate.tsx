// The Graph view: the relationship under investigation. Trials side by side, the theory as a live equation
// tied to the chosen trial, competing explanations, or the repeatability lesson's error and spread.
import { useMemo, type ReactNode } from 'react';
import type { CompileReport, ExperimentManifest } from '@together/protocol';
import { HypothesisArena } from '../discovery';
import { LiveEquation } from '../equations';
import { convert } from './integrations';
import { ComparePanel } from './ComparePanel';
import type { LabTrial } from './notebook';
import { useLabT } from './parts';
import { RepeatabilityPanel } from './RepeatabilityPanel';
import { summariseRepeatability } from './repeatability';
import { comparisonSpec } from './runAnalysis';
import { TracePlot } from './TracePlot';
import { monotonic, sampleTraces } from './traces';

/** A still-target accuracy lesson: a ruler-measured length condition and a robust summary of the readings. */
export function isRepeatabilityLesson(manifest: ExperimentManifest): boolean {
  const cond = manifest.acquisition.trials.conditions.map((c) => manifest.variables.find((v) => v.id === c.variable));
  return manifest.analysis.some((n) => n.op === 'robust_summary') && !manifest.models.length
    && cond.some((v) => v?.quantity === 'length' && v.source.kind === 'manual');
}

export function referenceVar(manifest: ExperimentManifest) {
  return manifest.acquisition.trials.conditions.map((c) => manifest.variables.find((v) => v.id === c.variable))
    .find((v) => v?.quantity === 'length' && v.source.kind === 'manual');
}

const PALETTE = ['--signal', '--ink-2', '--warn', '--ok', '--danger', '--ink-3'];
const cssColor = (token: string) => getComputedStyle(document.documentElement).getPropertyValue(token).trim() || '#0a5ad4';

export function Investigate({ manifest, report, trials, focus, onPick, locked, onSelectSymbol, children }: {
  manifest: ExperimentManifest; report: CompileReport | null; trials: LabTrial[];
  /** The trial the equation describes (selected, else the latest). */
  focus: LabTrial | null;
  onPick(condition: number): void;
  locked: boolean;
  /** A symbol picked in the equation: the scene emphasises its object. */
  onSelectSymbol?: (symbol: string | null) => void;
  /** Extra content first (the live plot in the phone composition). */
  children?: ReactNode;
}) {
  const t = useLabT();
  const done = trials.filter((x) => x.state === 'completed');
  const repeat = isRepeatabilityLesson(manifest);
  const refVar = repeat ? referenceVar(manifest) : undefined;
  const summary = useMemo(() => (refVar ? summariseRepeatability(
    trials.map((x) => ({ id: x.id, index: x.index, reference: x.conditions[refVar.id], samples: x.samples, state: x.state })),
    refVar.unit, (v, u) => convert(v, u, refVar.unit),
  ) : null), [trials, refVar]);
  const { xVar, yNode, model: theory } = comparisonSpec(manifest);
  const lengthVar = manifest.variables.find((v) => v.id === xVar);

  const overlay = useMemo(() => done.slice(-6).flatMap((x, i) => {
    const cond = refVar && x.conditions[refVar.id] !== undefined ? ` · ${x.conditions[refVar.id]} ${refVar.unit}` : '';
    const [main] = sampleTraces(x.samples, x.t0, `Trial ${x.index}${cond}`, cssColor(PALETTE[i % PALETTE.length]!));
    return main ? [monotonic(main)] : [];
  }), [done, refVar]);

  const arenaTrials = trials.flatMap((x) => {
    const cx = xVar ? x.conditions[xVar] : undefined;
    const r = x.results.find((res) => res.nodeId === yNode);
    return x.state === 'completed' && cx !== undefined && r?.ok && r.value !== undefined ? [{ id: x.id, x: cx, y: r.value, sy: r.uncertainty }] : [];
  });

  const equationValues = (x: LabTrial) => {
    const out: Record<string, { value: number; unit: string; evidence: 'measured' | 'derived' | 'predicted'; source: string }> = {};
    if (!theory) return out;
    for (const [name, sym] of Object.entries(theory.symbols)) {
      const vid = sym.from?.startsWith('var:') ? sym.from.slice(4) : undefined;
      const raw = vid ? x.conditions[vid] ?? x.manual[vid]?.value : undefined;
      const unitFrom = manifest.variables.find((v) => v.id === vid)?.unit ?? sym.unit;
      const v = raw !== undefined ? convert(raw, unitFrom, sym.unit) : sym.value;
      if (v !== undefined) out[name] = { value: v, unit: sym.unit, evidence: raw !== undefined ? 'measured' : 'predicted', source: raw !== undefined ? `trial ${x.index}` : 'constant' };
    }
    const r = x.results.find((res) => res.nodeId === yNode);
    if (r?.ok && r.value !== undefined) out[theory.output.symbol] = { value: r.value, unit: r.unit ?? theory.output.unit, evidence: 'derived', source: `trial ${x.index}` };
    return out;
  };

  return (
    <div className="lab-investigate">
      {children}
      {!done.length && <p className="lab-empty">{t('graph.empty')}</p>}
      {repeat && summary && <RepeatabilityPanel summary={summary} unit={refVar?.unit ?? 'mm'} />}
      {repeat && overlay.length > 0 && (
        <TracePlot title={t('graph.allTrials')} traces={overlay} xLabel={t('graph.time')} yLabel={`Distance (${done[0]?.samples[0]?.unit ?? 'mm'})`} height={200} />
      )}
      {!repeat && done.length > 0 && <ComparePanel manifest={manifest} report={report} trials={trials} />}
      {!repeat && theory && focus && focus.state === 'completed' && (
        <section className="lab-equation" aria-labelledby="lab-eq-h">
          <h2 id="lab-eq-h" className="lab-section-h">{t('graph.equation')} · {t('result.trial', { n: focus.index })}</h2>
          <LiveEquation model={theory} values={equationValues(focus) as never} onSelectSymbol={onSelectSymbol} />
        </section>
      )}
      {!repeat && theory && lengthVar && (
        <section className="lab-arena" aria-labelledby="lab-arena-h">
          <h2 id="lab-arena-h" className="lab-section-h">{t('graph.hypotheses')}</h2>
          <HypothesisArena experiment={manifest} trials={arenaTrials} locked={locked} onPick={(x: number) => onPick(x)} />
        </section>
      )}
    </div>
  );
}
