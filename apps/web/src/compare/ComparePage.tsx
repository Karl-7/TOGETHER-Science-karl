// Replication workbench: two independent runs of one package, checked for compatibility, then compared
// condition by condition against their combined uncertainty. Proposes investigations; never picks a station.
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, Ban, Check, Download, FlaskConical, Info, Upload } from 'lucide-react';
import type { ExperimentManifest } from '@together/protocol';
import { SOURCE_LABEL } from '@together/protocol';
import type { RunSummary } from '@together/runtime';
import { Button, EmptyState, Segmented, SourceIndicator, Tag } from '../design';
import { useLibrary } from '../state';
import {
  ALIGN_TEXT, checkCompatibility, compareConditions, conditionName, dependentVariable, formatNumber,
  overallVerdict, proposeInvestigations, replicationRecord,
  type AlignMethod, type CheckLevel, type CompareRun, type TrialValue,
} from './model';
import { computeValues, listDeviceRuns, loadDeviceRun, loadManifest, manifestForRun, manifestHash, parseRunFile, traceChannel } from './sources';
import { REHEARSAL_EXPERIMENT, rehearsalSet } from './rehearsal';
import { DotPlot, TracePlot, type Selection } from './Plots';
import './compare.css';

const NAME_A = 'Station A';
const NAME_B = 'Station B';

const LEVEL_ICON: Record<CheckLevel, JSX.Element> = {
  ok: <Check size={16} />, info: <Info size={16} />, warn: <AlertTriangle size={16} />, refuse: <Ban size={16} />,
};
const LEVEL_TEXT: Record<CheckLevel, string> = { ok: 'OK', info: 'Note', warn: 'Warning', refuse: 'Refused' };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Analysis {
  manifestA?: ExperimentManifest;
  manifestB?: ExperimentManifest;
  values: TrialValue[];
  unitA?: string;
  unitB?: string;
}

export default function ComparePage() {
  const [runs, setRuns] = useState<CompareRun[]>([]);
  const [attached, setAttached] = useState<Record<string, ExperimentManifest>>({});
  const [device, setDevice] = useState<RunSummary[] | null>(null);
  const [aKey, setAKey] = useState('');
  const [bKey, setBKey] = useState('');
  const [align, setAlign] = useState<AlignMethod>('first-event');
  const [selected, setSelected] = useState<Selection>();
  const [traceCond, setTraceCond] = useState('');
  const [approved, setApproved] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState<Analysis>();
  const fileRef = useRef<HTMLInputElement>(null);

  const library = useLibrary();
  useEffect(() => { void listDeviceRuns().then(setDevice); void library.load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addRuns = (more: CompareRun[], manifests: Record<string, ExperimentManifest> = {}, pick = false) => {
    setRuns((prev) => [...prev.filter((r) => !more.some((m) => m.key === r.key)), ...more]);
    setAttached((prev) => ({ ...prev, ...manifests }));
    if (pick && more.length >= 2) { setAKey(more[0]!.key); setBKey(more[1]!.key); }
    else if (more.length) {
      setAKey((k) => k || more[0]!.key);
      setBKey((k) => k || (more[1] ?? more[0])!.key);
    }
  };

  async function generateRehearsal() {
    setBusy(true);
    try {
      const m = await loadManifest(REHEARSAL_EXPERIMENT);
      if (!m) { setProblems([`The ${REHEARSAL_EXPERIMENT} package is not in this library.`]); return; }
      await new Promise((r) => setTimeout(r, 0));
      const set = rehearsalSet(m);
      addRuns(set.runs, set.manifests, true);
    } finally { setBusy(false); }
  }

  async function importFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    const errs: string[] = [];
    const got: CompareRun[] = [];
    const mans: Record<string, ExperimentManifest> = {};
    for (const f of files) {
      const r = parseRunFile(await f.text(), f.name);
      if (r.error) errs.push(r.error);
      if (r.run) { got.push(r.run); if (r.manifest) mans[r.run.key] = r.manifest; }
    }
    setProblems(errs);
    addRuns(got, mans);
  }

  async function loadFromDevice(id: string) {
    const r = await loadDeviceRun(id);
    if (r) addRuns([r]);
    else setProblems([`Run ${id} could not be read from this device.`]);
  }

  const a = runs.find((r) => r.key === aKey);
  const b = runs.find((r) => r.key === bKey);

  // Analyse both runs with their own package version.
  useEffect(() => {
    let live = true;
    setAnalysis(undefined);
    setSelected(undefined);
    if (!a || !b || a.key === b.key) return;
    void (async () => {
      const [manifestA, manifestB] = await Promise.all([manifestForRun(a, attached[a.key]), manifestForRun(b, attached[b.key])]);
      const hint = dependentVariable(manifestA ?? manifestB ?? (await loadManifest(a.experiment.id)));
      const node = hint?.source.kind === 'derived' ? hint.source.node : undefined;
      const va = computeValues(a, 'a', manifestA, node);
      const vb = computeValues(b, 'b', manifestB, node);
      if (live) setAnalysis({ manifestA, manifestB, values: [...va.values, ...vb.values], unitA: va.unit, unitB: vb.unit });
    })();
    return () => { live = false; };
  }, [a, b, attached]);

  const result = useMemo(() => {
    if (!a || !b || !analysis) return undefined;
    const keysOf = (run: 'a' | 'b') => [...new Set(analysis.values.filter((v) => v.run === run).map((v) => v.condKey))];
    const compat = checkCompatibility({ a, b, manifestA: analysis.manifestA, manifestB: analysis.manifestB, unitA: analysis.unitA, unitB: analysis.unitB, condKeysA: keysOf('a'), condKeysB: keysOf('b') });
    if (!compat.canCompare) return { compat };
    const values = analysis.values.map((v) => (v.run === 'b' && v.value !== undefined ? { ...v, value: compat.convertB(v.value), ...(v.uncertainty !== undefined ? { uncertainty: Math.abs(compat.convertB(v.uncertainty) - compat.convertB(0)) } : {}) } : v));
    const m = analysis.manifestA ?? analysis.manifestB;
    const dep = dependentVariable(m);
    const conds = m?.acquisition.trials.conditions.map((c) => c.variable) ?? [];
    const conditionUnits = Object.fromEntries(conds.map((id) => [id, m?.variables.find((v) => v.id === id)?.unit ?? '']));
    const conditionNames = Object.fromEntries(conds.map((id) => [id, conditionName(m, id)]));
    const unit = compat.unit ?? '';
    const ctx = { unit, noun: dep ? `${dep.id.replace(/_/g, ' ')}s` : 'values', nameA: NAME_A, nameB: NAME_B, conditionUnits, conditionNames };
    const rows = compareConditions(values, compat.sharedConditions, ctx);
    const investigations = proposeInvestigations({ rows, compat, manifest: m, a, b });
    const verdict = overallVerdict(rows, ctx);
    return { compat, values, rows, investigations, verdict, unit, quantity: dep?.label ?? 'Result', manifest: m };
  }, [a, b, analysis]);

  const rows = result?.rows;
  useEffect(() => { if (rows?.length && !rows.some((r) => r.key === traceCond)) setTraceCond(rows[0]!.key); }, [rows, traceCond]);

  const selValue = result?.values?.find((v) => selected && v.run === selected.run && v.trialId === selected.trialId);
  const selRun = selected ? (selected.run === 'a' ? a : b) : undefined;
  const selTrial = selRun?.trials.find((t) => t.id === selected?.trialId);

  const select = (s: Selection) => {
    setSelected((cur) => (cur && cur.run === s.run && cur.trialId === s.trialId ? undefined : s));
    const v = result?.values?.find((x) => x.run === s.run && x.trialId === s.trialId);
    if (v) setTraceCond(v.condKey);
  };

  const channel = traceChannel(result?.manifest);
  const traces = useMemo(() => {
    if (!a || !b || !result?.values) return [];
    return result.values.filter((v) => v.condKey === traceCond).map((v) => {
      const run = v.run === 'a' ? a : b;
      const t = run.trials.find((x) => x.id === v.trialId)!;
      return { run: v.run, trialId: v.trialId, index: v.index, samples: t.samples, ...(v.firstEventT !== undefined ? { firstEventT: v.firstEventT } : {}) };
    });
  }, [a, b, result, traceCond]);

  function exportRecord() {
    if (!a || !b || !result?.rows) return;
    const rec = replicationRecord({
      a: a.experiment.manifestHash || !result.manifest ? a : { ...a, experiment: { ...a.experiment, manifestHash: manifestHash(result.manifest) } },
      b, compat: result.compat,
      packageHash: library.entries.find((e) => e.id === a.experiment.id && e.version === a.experiment.version)?.packageHash, rows: result.rows, values: result.values!, verdict: result.verdict!, investigations: result.investigations!,
      align, unit: result.unit!, quantity: result.quantity!, approvedForSharing: approved,
    });
    download(`replication-${a.experiment.id}-${a.experiment.version}.json`, JSON.stringify(rec, null, 2));
  }

  const rehearsal = [a, b].some((r) => r?.source === 'synthetic-fixture');
  const runOption = (r: CompareRun) => `${r.label} · ${r.experiment.id} v${r.experiment.version}${r.origin === 'rehearsal' ? '' : ` · ${SOURCE_LABEL[r.source]}`}`;

  return (
    <main className="cmp">
      <header className="cmp-head">
        <div>
          <h1>Replication</h1>
        </div>
        {rehearsal && <SourceIndicator source="synthetic-fixture" detail="not a measurement" />}
      </header>

      <div className="cmp-body">
        <aside className="cmp-side" aria-label="Runs">
          <section>
            <label className="cmp-field">
              <span><svg width="12" height="12" aria-hidden="true"><circle className="cmp-mark cmp-mark--a" cx="6" cy="6" r="5" /></svg> {NAME_A}</span>
              <select value={aKey} onChange={(e) => setAKey(e.target.value)} disabled={!runs.length}>
                {runs.map((r) => <option key={r.key} value={r.key}>{runOption(r)}</option>)}
              </select>
            </label>
            <label className="cmp-field">
              <span><svg width="12" height="12" aria-hidden="true"><rect className="cmp-mark cmp-mark--b" x="1" y="1" width="10" height="10" rx="1.5" /></svg> {NAME_B}</span>
              <select value={bKey} onChange={(e) => setBKey(e.target.value)} disabled={!runs.length}>
                {runs.map((r) => <option key={r.key} value={r.key}>{runOption(r)}</option>)}
              </select>
            </label>
          </section>

          <section>
            <div className="cmp-actions">
              <Button icon={<Upload />} onClick={() => fileRef.current?.click()}>Import run files</Button>
              <input ref={fileRef} type="file" accept=".json,application/json" multiple hidden onChange={importFiles} />
              <Button icon={<FlaskConical />} onClick={generateRehearsal} disabled={busy}>{busy ? 'Generating…' : 'Generate rehearsal set'}</Button>
            </div>
            <h3 className="cmp-h3">On this device</h3>
            {device === null ? <p className="cmp-muted">Reading…</p> : device.length === 0 ? <p className="cmp-muted">No saved runs.</p> : (
              <ul className="cmp-device">
                {device.map((d) => (
                  <li key={d.runId}>
                    <span>{d.experimentId} v{d.experimentVersion}<small>{new Date(d.createdAt).toLocaleString()} · {d.trials} trials · {SOURCE_LABEL[d.source]}</small></span>
                    <Button size="sm" variant="quiet" onClick={() => loadFromDevice(d.runId)} disabled={runs.some((r) => r.key === d.runId)}>
                      {runs.some((r) => r.key === d.runId) ? 'Loaded' : 'Load'}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {problems.length > 0 && <ul className="cmp-problems" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          </section>
        </aside>

        <div className="cmp-main">
          {!a || !b ? (
            <EmptyState icon={<FlaskConical />} title="Choose two runs" />
          ) : a.key === b.key ? (
            <EmptyState title="Pick two different runs" />
          ) : !result ? (
            <p className="cmp-muted" aria-busy="true">Analysing…</p>
          ) : (
            <>
              <section aria-labelledby="cmp-compat">
                <h2 id="cmp-compat" className="cmp-h2">Compatibility</h2>
                <ul className="cmp-checks">
                  {result.compat.checks.map((c) => (
                    <li key={c.id} className={`cmp-check cmp-check--${c.level}`}>
                      <span className="cmp-check__icon" aria-hidden="true">{LEVEL_ICON[c.level]}</span>
                      <div>
                        <strong><span className="sr-only">{LEVEL_TEXT[c.level]}: </span>{c.label}</strong>
                        {c !== result.compat.checks.find((x) => x.level === 'refuse') && c.detail.map((d) => <p key={d}>{d}</p>)}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              {!result.compat.canCompare ? (
                <section className="cmp-refusal" role="alert">
                  <Ban size={20} aria-hidden="true" />
                  <div>
                    <h2 className="cmp-h2">Not compared</h2>
                    <p>{result.compat.refusal}</p>
                  </div>
                </section>
              ) : (
                <>
                  <section aria-labelledby="cmp-summary" className="cmp-summary">
                    <h2 id="cmp-summary" className="cmp-h2">Difference</h2>
                    <p className="cmp-verdict">{result.verdict}</p>
                    <ul className="cmp-rows">
                      {result.rows!.map((r) => (
                        <li key={r.key}>
                          <Tag tone={r.verdict === 'within' ? 'ok' : r.verdict === 'outside' ? 'warn' : 'neutral'}>
                            {r.verdict === 'within' ? 'Within' : r.verdict === 'outside' ? 'Outside' : 'Undetermined'}
                          </Tag>
                          <span>{r.sentence}</span>
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section aria-labelledby="cmp-dist">
                    <h2 id="cmp-dist" className="cmp-h2">{result.quantity} per trial</h2>
                    <div className="cmp-split">
                      <DotPlot rows={result.rows!} values={result.values!} unit={result.unit!} quantity={result.quantity!} nameA={NAME_A} nameB={NAME_B} selected={selected} onSelect={select} />
                      <div className="cmp-detail" aria-live="polite">
                        {!selValue || !selTrial || !selRun ? <p className="cmp-muted">Select a point or trace.</p> : (
                          <>
                            <h3 className="cmp-h3">{selected!.run === 'a' ? NAME_A : NAME_B} · trial {selValue.index}</h3>
                            <dl>
                              <dt>Run</dt><dd>{selRun.label}</dd>
                              <dt>State</dt><dd>{selTrial.state}{selTrial.exclusionReason ? `: ${selTrial.exclusionReason}` : ''}</dd>
                              <dt>{result.quantity}</dt>
                              <dd>{selValue.value !== undefined ? `${formatNumber(selValue.value, 4)}${selValue.uncertainty !== undefined ? ` ± ${formatNumber(selValue.uncertainty, 2)}` : ''} ${result.unit}` : '—'}</dd>
                              <dt>In statistics</dt><dd>{selValue.included ? 'Yes' : 'No'}{selValue.reason ? `. ${selValue.reason}` : ''}</dd>
                              {Object.keys(selValue.flags).length > 0 && <><dt>Quality flags</dt>
                              <dd>{Object.entries(selValue.flags).map(([f, n]) => `${f} × ${n}`).join(', ')}</dd></>}
                              <dt>First event</dt><dd>{selValue.firstEventT !== undefined ? `${formatNumber(selValue.firstEventT - (selTrial.samples[0]?.t ?? 0), 3)} s` : 'none detected'}</dd>
                            </dl>
                          </>
                        )}
                      </div>
                    </div>
                  </section>

                  {channel && (
                    <section aria-labelledby="cmp-traces">
                      <div className="cmp-row">
                        <h2 id="cmp-traces" className="cmp-h2">Aligned traces</h2>
                        <div className="cmp-controls">
                          <label className="cmp-inline">
                            <span className="sr-only">Condition</span>
                            <select value={traceCond} onChange={(e) => setTraceCond(e.target.value)}>
                              {result.rows!.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                            </select>
                          </label>
                          <Segmented size="sm" label="Time origin" value={align} onChange={setAlign}
                            options={[{ value: 'first-event', label: 'First event' }, { value: 'trial-start', label: 'Trial start' }]} />
                        </div>
                      </div>
                      <p className="cmp-method"><strong>Method:</strong> {ALIGN_TEXT[align]}</p>
                      <TracePlot traces={traces} channel={channel} evidence={rehearsal ? 'rehearsal' : 'measured'} method={align} nameA={NAME_A} nameB={NAME_B} selected={selected} onSelect={select} />
                    </section>
                  )}

                  <section aria-labelledby="cmp-inv">
                    <h2 id="cmp-inv" className="cmp-h2">Investigate next</h2>
                    <ul className="cmp-inv">
                      {result.investigations!.map((i) => <li key={i.text}>{i.text}</li>)}
                    </ul>
                  </section>

                  <section aria-labelledby="cmp-record" className="cmp-record">
                    <h2 id="cmp-record" className="cmp-h2">Replication record</h2>
                    <p className="cmp-muted">Package, stations, statistics and summary. No student names.</p>
                    <div className="cmp-row">
                      <label className="cmp-check-toggle">
                        <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                        Teacher approves sharing
                      </label>
                      <Button variant="primary" icon={<Download />} onClick={exportRecord}>Export record</Button>
                    </div>
                  </section>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
