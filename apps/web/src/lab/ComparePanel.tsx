// Compare trials: overlaid traces and the result against the condition with the model curve (Theory, dashed).
import { useMemo } from 'react';
import type { CompileReport, ExperimentManifest } from '@together/protocol';
import { formatWithUncertainty, toSig } from './analysis';
import { analyseAcross, comparisonSpec, modelAt } from './runAnalysis';
import type { LabTrial } from './notebook';
import { TracePlot, type Trace } from './TracePlot';
import { monotonic, sampleTraces } from './traces';

const PALETTE = ['var(--signal)', '#b4540a', '#2f7d5b', '#7b4bb3', '#a8323e', '#3d6f8f'];
const cssColor = (c: string) => (c.startsWith('var(') ? getComputedStyle(document.documentElement).getPropertyValue(c.slice(4, -1)).trim() || '#0a5ad4' : c);

export function ComparePanel({ manifest, report, trials }: { manifest: ExperimentManifest; report: CompileReport | null; trials: LabTrial[] }) {
  const done = trials.filter((t) => t.state === 'completed');
  const across = useMemo(() => analyseAcross(manifest, report, trials), [manifest, report, trials]);
  const { xVar, yNode, model, variable } = comparisonSpec(manifest);
  const swVar = manifest.variables.find((v) => v.source.kind === 'manual' && v.quantity === 'time');
  const stopwatch = swVar && done.some((t) => t.manual[swVar.id]) ? swVar : undefined;
  const condLabel = (t: LabTrial) => (xVar && t.conditions[xVar] !== undefined ? `${xVar === 'length' ? 'L' : xVar} = ${t.conditions[xVar]} ${variable?.unit ?? ''}` : '');
  const primaryUnit = done[0]?.samples.find((s) => typeof s.value === 'number')?.unit ?? '';

  const overlay = useMemo(() => done.slice(-6).flatMap((t, i) => {
    const [main] = sampleTraces(t.samples, t.t0, `Trial ${t.index}${condLabel(t) ? ` · ${condLabel(t)}` : ''}`, cssColor(PALETTE[i % PALETTE.length]!));
    return main ? [monotonic(main)] : [];
  }), [done]); // eslint-disable-line react-hooks/exhaustive-deps

  const scatter = useMemo(() => {
    if (!xVar) return null;
    const pts = done.flatMap((t) => {
      const x = t.conditions[xVar];
      const r = t.results.find((res) => res.nodeId === yNode) ?? t.results.find((res) => res.ok);
      return x !== undefined && r?.ok && r.value !== undefined ? [{ x, y: r.value }] : [];
    }).sort((a, b) => a.x - b.x);
    const sw = stopwatch ? done.flatMap((t) => {
      const x = t.conditions[xVar];
      const v = t.manual[stopwatch.id]?.value;
      return x !== undefined && v !== undefined ? [{ x, y: stopwatch.id.startsWith('t10') ? v / 10 : v }] : [];
    }).sort((a, b) => a.x - b.x) : [];
    const xsAll = [...pts, ...sw].map((p) => p.x);
    const xMax = Math.max(...xsAll, ...(manifest.acquisition.trials.conditions.find((c) => c.variable === xVar)?.values ?? [1])) * 1.15;
    const traces: Trace[] = [];
    const dedupe = (p: { x: number; y: number }[]) => { const m = new Map<number, number[]>(); p.forEach((q) => m.set(q.x, [...(m.get(q.x) ?? []), q.y])); return [...m.entries()].sort((a, b) => a[0] - b[0]); };
    // uPlot needs one y per x; repeats at the same condition are averaged for the dot and listed in the table.
    const mean = (ys: number[]) => ys.reduce((a, b) => a + b, 0) / ys.length;
    if (pts.length) { const d = dedupe(pts); traces.push({ label: 'Sensor period', evidence: 'derived', x: d.map((e) => e[0]), y: d.map((e) => mean(e[1])), line: false, points: true }); }
    if (sw.length) { const d = dedupe(sw); traces.push({ label: 'Stopwatch ÷ 10', evidence: 'measured', x: d.map((e) => e[0]), y: d.map((e) => mean(e[1])), line: false, points: true, color: cssColor('#b4540a') }); }
    if (model) {
      const xs = Array.from({ length: 41 }, (_, i) => (xMax * (i + 1)) / 41);
      traces.push({ label: 'Theory', evidence: 'predicted', x: xs, y: xs.map((x) => modelAt(manifest, x) ?? null) });
    }
    return traces;
  }, [done, xVar, yNode, model, stopwatch, manifest]);

  if (!done.length) return <p className="lab-empty">Record a trial to compare results here.</p>;
  return (
    <div className="lab-compare">
      <TracePlot title="All trials overlaid" traces={overlay} xLabel="Time (s)" yLabel={primaryUnit ? `Distance (${primaryUnit})` : 'Value'} height={200} />
      {scatter && scatter.length > 0 && (
        <TracePlot title={`Result against ${variable?.label ?? xVar}`} traces={scatter} xLabel={`${variable?.label ?? xVar} (${variable?.unit ?? ''})`} yLabel={model ? `${model.output.symbol} (${model.output.unit})` : 'Result'} height={240} />
      )}
      {across.length > 0 && <ul className="lab-across">{across.map((l) => <li key={l}>{l}</li>)}</ul>}
      <table className="lab-table lab-results-table">
        <caption className="sr-only">Results by trial</caption>
        <thead><tr><th scope="col">Trial</th>{xVar && <th scope="col">{variable?.label.split('(')[0]?.trim() ?? xVar}</th>}<th scope="col">Sensor result</th>{stopwatch && <th scope="col">Stopwatch ÷ 10</th>}{model && <th scope="col">Theory</th>}</tr></thead>
        <tbody>
          {done.map((t) => {
            const r = t.results.find((res) => res.nodeId === yNode) ?? t.results[0];
            const sw = stopwatch ? t.manual[stopwatch.id]?.value : undefined;
            return (
              <tr key={t.id}>
                <td>{t.index}</td>
                {xVar && <td>{t.conditions[xVar] ?? '–'} {variable?.unit}</td>}
                <td>{r ? (r.ok && r.value !== undefined ? formatWithUncertainty(r.value, r.uncertainty, r.unit ?? '') : 'Not enough data') : '–'}</td>
                {stopwatch && <td>{sw !== undefined ? `${toSig(stopwatch.id.startsWith('t10') ? sw / 10 : sw, 3)} s` : '–'}</td>}
                {model && <td>{t.model ? `${toSig(t.model.value, 3)} ${t.model.unit}` : '–'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
