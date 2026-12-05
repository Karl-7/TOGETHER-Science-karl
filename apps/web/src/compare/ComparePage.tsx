// Compare runs: two independent runs of one package, checked for compatibility, then compared condition
// by condition against their combined uncertainty. Proposes investigations; never picks a winner.
// Runs come from this device's run store (saved in the Lab), imported run or notebook files, or a
// generated rehearsal set. Deep link: /compare?run=<runId>&run=<runId> preloads saved runs.
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Ban, Check, Download, FlaskConical, Info, Upload } from 'lucide-react';
import type { ExperimentManifest, SourceKind } from '@together/protocol';
import { Button, Disclosure, EmptyState, Segmented, SourceIndicator, Tag, cx, useReportSource } from '../design';
import { useLocale, useT } from '../i18n';
import { useLibrary } from '../state';
import { importRunFile, useRuns } from '../state/runs';
import {
  checkCompatibility, compareConditions, conditionName, COVERAGE_K, dependentVariable, formatNumber,
  overallVerdict, proposeInvestigations, replicationRecord,
  type AlignMethod, type Check as CompatCheck, type CheckLevel, type CompareRun, type TrialValue,
} from './model';
import { computeValues, loadDeviceRun, loadManifest, manifestForRun, manifestHash, parseRunFile, traceChannel } from './sources';
import { REHEARSAL_EXPERIMENT, rehearsalSet } from './rehearsal';
import { ConditionPanel, fallbackCount, Marker, TracePlot, type Selection } from './Plots';
import { compareMessages } from './messages';
import { sourceLabel, type Lang } from './text';
import './compare.css';

const LEVEL_ICON: Record<CheckLevel, JSX.Element> = {
  ok: <Check size={16} />, info: <Info size={16} />, warn: <AlertTriangle size={16} />, refuse: <Ban size={16} />,
};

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
  const t = useT(compareMessages);
  const { locale } = useLocale();
  const lang: Lang = locale;
  const nameA = t('runA');
  const nameB = t('runB');
  const [params] = useSearchParams();

  const [runs, setRuns] = useState<CompareRun[]>([]);
  const [attached, setAttached] = useState<Record<string, ExperimentManifest>>({});
  const [aKey, setAKey] = useState('');
  const [bKey, setBKey] = useState('');
  const [align, setAlign] = useState<AlignMethod>('first-event');
  const [selected, setSelected] = useState<Selection>();
  const [cond, setCond] = useState('');
  const [approved, setApproved] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(true);
  const [analysis, setAnalysis] = useState<Analysis>();
  const fileRef = useRef<HTMLInputElement>(null);

  const library = useLibrary();
  // Saved runs from the Lab, kept current as runs are saved or imported.
  const device = useRuns();
  useEffect(() => { void library.load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const aKeyRef = useRef(aKey);
  const bKeyRef = useRef(bKey);
  aKeyRef.current = aKey;
  bKeyRef.current = bKey;

  /** Add runs; fill empty slots in order, or replace both when a matched pair arrives together. */
  const addRuns = (more: CompareRun[], manifests: Record<string, ExperimentManifest> = {}, pair = false) => {
    setRuns((prev) => [...prev.filter((r) => !more.some((m) => m.key === r.key)), ...more]);
    setAttached((prev) => ({ ...prev, ...manifests }));
    let nextA = aKeyRef.current;
    let nextB = bKeyRef.current;
    if (pair && more.length >= 2) { nextA = more[0]!.key; nextB = more[1]!.key; }
    else for (const r of more) {
      if (!nextA) nextA = r.key;
      else if ((!nextB || nextB === nextA) && r.key !== nextA) nextB = r.key;
    }
    setAKey(nextA);
    setBKey(nextB);
  };

  // Deep link from the Lab: /compare?run=<id>&run=<id>.
  useEffect(() => {
    const ids = params.getAll('run').slice(0, 2);
    if (!ids.length) return;
    void (async () => {
      const got: CompareRun[] = [];
      for (const id of ids) {
        const r = await loadDeviceRun(id).catch(() => undefined);
        if (r) got.push(r);
        else setProblems((p) => [...p, t('unreadable', { id })]);
      }
      if (got.length) addRuns(got, {}, got.length >= 2);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function generateRehearsal() {
    setBusy(true);
    try {
      const m = await loadManifest(REHEARSAL_EXPERIMENT);
      if (!m) { setProblems([t('missingPackage', { id: REHEARSAL_EXPERIMENT })]); return; }
      await new Promise((r) => setTimeout(r, 0));
      const set = rehearsalSet(m);
      addRuns(set.runs, set.manifests, true);
      setAdding(false);
    } finally { setBusy(false); }
  }

  async function importFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    const errs: string[] = [];
    const got: CompareRun[] = [];
    const mans: Record<string, ExperimentManifest> = {};
    for (const f of files) {
      const text = await f.text();
      const r = parseRunFile(text, f.name);
      if (r.error) { errs.push(r.error); continue; }
      if (!r.run) continue;
      // A checked together.run file is also saved on this device (idempotent), like the Library import.
      if (/"format"\s*:\s*"together\.run\/0\.1"/.test(text)) {
        const saved = await importRunFile(text);
        if (saved.ok) {
          const dev = await loadDeviceRun(saved.run.runId).catch(() => undefined);
          if (dev) { got.push(dev); if (r.manifest) mans[dev.key] = r.manifest; continue; }
        } else if (saved.code !== 'conflict') { errs.push(`${f.name}: ${saved.reason}`); continue; }
      }
      got.push(r.run);
      if (r.manifest) mans[r.run.key] = r.manifest;
    }
    setProblems(errs);
    addRuns(got, mans, got.length >= 2);
  }

  async function loadFromDevice(id: string) {
    const r = await loadDeviceRun(id).catch(() => undefined);
    if (!r) { setProblems([t('unreadable', { id })]); return; }
    addRuns([r]);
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
      const va = computeValues(a, 'a', manifestA, node, lang);
      const vb = computeValues(b, 'b', manifestB, node, lang);
      if (live) setAnalysis({ manifestA, manifestB, values: [...va.values, ...vb.values], unitA: va.unit, unitB: vb.unit });
    })();
    return () => { live = false; };
  }, [a, b, attached, lang]);

  const result = useMemo(() => {
    if (!a || !b || !analysis) return undefined;
    const keysOf = (run: 'a' | 'b') => [...new Set(analysis.values.filter((v) => v.run === run).map((v) => v.condKey))];
    const compat = checkCompatibility({ a, b, manifestA: analysis.manifestA, manifestB: analysis.manifestB, unitA: analysis.unitA, unitB: analysis.unitB, condKeysA: keysOf('a'), condKeysB: keysOf('b'), lang });
    if (!compat.canCompare) return { compat };
    const values = analysis.values.map((v) => (v.run === 'b' && v.value !== undefined ? { ...v, value: compat.convertB(v.value), ...(v.uncertainty !== undefined ? { uncertainty: Math.abs(compat.convertB(v.uncertainty) - compat.convertB(0)) } : {}) } : v));
    const m = analysis.manifestA ?? analysis.manifestB;
    const dep = dependentVariable(m);
    const conds = m?.acquisition.trials.conditions.map((c) => c.variable) ?? [];
    const conditionUnits = Object.fromEntries(conds.map((id) => [id, m?.variables.find((v) => v.id === id)?.unit ?? '']));
    const conditionNames = Object.fromEntries(conds.map((id) => [id, conditionName(m, id)]));
    const unit = compat.unit ?? '';
    const ctx = { unit, noun: dep ? `${dep.id.replace(/_/g, ' ')}s` : 'values', nameA, nameB, conditionUnits, conditionNames, lang };
    const rows = compareConditions(values, compat.sharedConditions, ctx);
    const investigations = proposeInvestigations({ rows, compat, manifest: m, a, b, lang });
    const verdict = overallVerdict(rows, ctx);
    return { compat, values, rows, investigations, verdict, unit, quantity: dep?.label ?? 'Result', manifest: m };
  }, [a, b, analysis, lang, nameA, nameB]);

  const rows = result?.rows;
  useEffect(() => { if (rows?.length && !rows.some((r) => r.key === cond)) setCond(rows[0]!.key); }, [rows, cond]);

  const selValue = result?.values?.find((v) => selected && v.run === selected.run && v.trialId === selected.trialId);
  const selRun = selected ? (selected.run === 'a' ? a : b) : undefined;
  const selTrial = selRun?.trials.find((x) => x.id === selected?.trialId);

  const select = (s: Selection) => {
    setSelected((cur) => (cur && cur.run === s.run && cur.trialId === s.trialId ? undefined : s));
    const v = result?.values?.find((x) => x.run === s.run && x.trialId === s.trialId);
    if (v) setCond(v.condKey);
  };

  const channel = traceChannel(result?.manifest);
  const traces = useMemo(() => {
    if (!a || !b || !result?.values) return [];
    return result.values.filter((v) => v.condKey === cond).map((v) => {
      const run = v.run === 'a' ? a : b;
      const tr = run.trials.find((x) => x.id === v.trialId)!;
      return { run: v.run, trialId: v.trialId, index: v.index, samples: tr.samples, ...(v.firstEventT !== undefined ? { firstEventT: v.firstEventT } : {}) };
    });
  }, [a, b, result, cond]);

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

  const shown = [a, b].filter((r): r is CompareRun => !!r);
  const sources = [...new Set(shown.map((r) => r.source))] as SourceKind[];
  const rehearsal = sources.includes('synthetic-fixture');
  // The top bar shows what the page shows: rehearsal wins when any compared run is a rehearsal.
  useReportSource(rehearsal ? 'synthetic-fixture' : sources[0] ?? null);
  const runOption = (r: CompareRun) => `${r.label} · ${sourceLabel(r.source, lang)} · v${r.experiment.version}`;
  const levelText = (l: CheckLevel) => t(`level.${l}` as const);
  const verdictText = (v: 'within' | 'outside' | 'undetermined') => t(`verdict.${v}` as const);
  const trialWord = (n: number) => t('trial', { n });

  const runPicker = (slot: 'a' | 'b') => {
    const value = slot === 'a' ? aKey : bKey;
    const set = slot === 'a' ? setAKey : setBKey;
    return (
      <label className="cmp-field">
        <span>
          <svg width="12" height="12" aria-hidden="true"><Marker run={slot} x={6} y={6} /></svg>
          {slot === 'a' ? nameA : nameB}
        </span>
        <select value={value} onChange={(e) => set(e.target.value)} disabled={!runs.length}>
          {!value && <option value="">{t('pick')}</option>}
          {runs.map((r) => <option key={r.key} value={r.key}>{runOption(r)}</option>)}
        </select>
      </label>
    );
  };

  return (
    <main className="cmp">
      <header className="cmp-head">
        <h1>{t('title')}</h1>
        {sources.length > 0 && (
          <div className="cmp-sources">
            {sources.map((s) => <SourceIndicator key={s} source={s} size="sm" />)}
          </div>
        )}
      </header>

      <div className="cmp-body">
        <section className="cmp-side" aria-label={t('runs')}>
          <div className="cmp-pickers">
            {runPicker('a')}
            {runPicker('b')}
          </div>

          <Disclosure className="cmp-add" summary={t('addRuns')} open={adding} onOpenChange={setAdding}>
            <div className="cmp-actions">
              <Button icon={<Upload />} onClick={() => fileRef.current?.click()}>{t('import')}</Button>
              <input ref={fileRef} type="file" accept=".json,application/json" multiple hidden onChange={importFiles} />
              <Button icon={<FlaskConical />} onClick={generateRehearsal} disabled={busy}>{busy ? t('generating') : t('rehearsal')}</Button>
            </div>
            <h2 className="cmp-h3">{t('device')}</h2>
            {device.loading ? <p className="cmp-muted">{t('reading')}</p> : device.runs.length === 0 ? (
              <p className="cmp-muted">{t('noSaved')} <Link to="/lab">{t('openLab')}</Link></p>
            ) : (
              <ul className="cmp-device">
                {device.runs.map((d) => {
                  const loaded = runs.some((r) => r.key === d.runId);
                  return (
                    <li key={d.runId}>
                      <span>
                        {d.experimentId} v{d.experimentVersion}
                        <small>{new Date(d.createdAt).toLocaleString(lang === 'sv' ? 'sv-SE' : 'en-GB')} · {t('trials', { n: d.trials })} · {sourceLabel(d.source, lang)}</small>
                      </span>
                      <Button size="sm" variant="quiet" onClick={() => loadFromDevice(d.runId)} disabled={loaded}>{loaded ? t('loaded') : t('load')}</Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {!device.loading && !device.persistent && <p className="cmp-muted">{t('notPersistent')}</p>}
          </Disclosure>
          {problems.length > 0 && <ul className="cmp-problems" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        </section>

        <div className="cmp-main">
          {!a || !b ? (
            <EmptyState icon={<FlaskConical />} title={t('chooseTwo')} />
          ) : a.key === b.key ? (
            <EmptyState title={t('pickDifferent')} />
          ) : !result ? (
            <p className="cmp-muted" aria-busy="true">{t('analysing')}</p>
          ) : (
            <>
              {!result.compat.canCompare && (
                <section className="cmp-refusal" role="alert" aria-labelledby="cmp-refused">
                  <Ban size={20} aria-hidden="true" />
                  <div>
                    <h2 id="cmp-refused" className="cmp-h2">{t('notCompared')}</h2>
                    <ul>{result.compat.refusals.map((r) => <li key={r}>{r}</li>)}</ul>
                  </div>
                </section>
              )}

              <Checks checks={result.compat.checks} levelText={levelText} title={t('checks')} passed={(n) => t('checksPassed', { n })} />

              {result.compat.canCompare && result.rows && (
                <>
                  <section aria-labelledby="cmp-summary" className="cmp-summary">
                    <h2 id="cmp-summary" className="cmp-h2">{t('difference')}</h2>
                    <p className="cmp-verdict">{result.verdict}</p>
                    <ul className="cmp-rows">
                      {result.rows.map((r) => (
                        <li key={r.key} className={cx(r.key === cond && 'is-current')}>
                          <Tag tone={r.verdict === 'within' ? 'ok' : r.verdict === 'outside' ? 'warn' : 'neutral'}>{verdictText(r.verdict)}</Tag>
                          <span>{r.sentence}</span>
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section aria-labelledby="cmp-dist">
                    <div className="cmp-row">
                      <h2 id="cmp-dist" className="cmp-h2">{t('perTrial', { q: result.quantity! })}</h2>
                      {result.rows.length > 1 && (result.rows.length <= 4 ? (
                        <Segmented size="sm" label={t('condition')} value={cond} onChange={setCond} className="cmp-condswitch"
                          options={result.rows.map((r) => ({ value: r.key, label: r.label }))} />
                      ) : (
                        <label className="cmp-inline">
                          <span className="sr-only">{t('condition')}</span>
                          <select value={cond} onChange={(e) => setCond(e.target.value)}>
                            {result.rows.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                          </select>
                        </label>
                      ))}
                    </div>
                    <div className="cmp-split">
                      <div className="cmp-panels">
                        {result.rows.map((r) => (
                          <figure key={r.key} className={cx('cmp-panel', r.key === cond && 'is-current')}>
                            <figcaption className="cmp-panel__label">{r.label}</figcaption>
                            <ConditionPanel row={r} values={result.values!} unit={result.unit!} quantity={result.quantity!} lang={lang}
                              labels={{ nameA, nameB, excluded: t('legend.excluded'), trial: trialWord }} selected={selected} onSelect={select} />
                          </figure>
                        ))}
                      </div>
                      <div className="cmp-detail" aria-live="polite">
                        {!selValue || !selTrial || !selRun ? <p className="cmp-muted">{t('selectPoint')}</p> : (
                          <>
                            <h3 className="cmp-h3">{selected!.run === 'a' ? nameA : nameB} · {trialWord(selValue.index)}</h3>
                            <dl>
                              <dt>{t('run')}</dt><dd>{selRun.label}</dd>
                              <dt>{t('state')}</dt><dd>{t(`state.${selTrial.state}` as const)}{selTrial.exclusionReason ? `: ${selTrial.exclusionReason}` : ''}</dd>
                              <dt>{result.quantity}</dt>
                              <dd className="cmp-num">{selValue.value !== undefined ? `${formatNumber(selValue.value, 4, lang)}${selValue.uncertainty !== undefined ? ` ± ${formatNumber(selValue.uncertainty, 2, lang)}` : ''} ${result.unit}` : '–'}</dd>
                              <dt>{t('inStats')}</dt><dd>{selValue.included ? t('yes') : t('no')}{selValue.reason ? `. ${selValue.reason}` : ''}</dd>
                              {Object.keys(selValue.flags).length > 0 && <><dt>{t('flags')}</dt>
                                <dd>{Object.entries(selValue.flags).map(([f, n]) => `${f} × ${n}`).join(', ')}</dd></>}
                              <dt>{t('firstEvent')}</dt><dd className="cmp-num">{selValue.firstEventT !== undefined ? `${formatNumber(selValue.firstEventT - (selTrial.samples[0]?.t ?? 0), 3, lang)} s` : t('noneDetected')}</dd>
                            </dl>
                          </>
                        )}
                      </div>
                    </div>
                    <p className="cmp-legend">
                      <span><svg width="12" height="12" aria-hidden="true"><Marker run="a" x={6} y={6} /></svg>{nameA}</span>
                      <span><svg width="12" height="12" aria-hidden="true"><Marker run="b" x={6} y={6} /></svg>{nameB}</span>
                      <span><svg width="26" height="12" aria-hidden="true"><line className="cmp-legend-mean" x1="0" x2="26" y1="6" y2="6" /></svg>{t('legend.mean')}</span>
                      <span><svg width="12" height="12" aria-hidden="true"><Marker run="a" x={6} y={6} hollow /></svg>{t('legend.excluded')}</span>
                      <span><b aria-hidden="true">!</b>{t('legend.flags')}</span>
                      <span>{t('legend.scale')}</span>
                    </p>
                  </section>

                  {channel && (
                    <section aria-labelledby="cmp-traces">
                      <div className="cmp-row">
                        <h2 id="cmp-traces" className="cmp-h2">{t('traces')} <span className="cmp-cond">{result.rows.find((r) => r.key === cond)?.label}</span></h2>
                        <Segmented size="sm" label={t('origin')} value={align} onChange={setAlign}
                          options={[{ value: 'first-event', label: t('origin.event') }, { value: 'trial-start', label: t('origin.start') }]} />
                      </div>
                      <p className="cmp-method">{align === 'first-event' ? t('method.event') : t('method.start')}</p>
                      <TracePlot traces={traces} channel={channel} method={align} lang={lang} selected={selected} onSelect={select}
                        labels={{ nameA, nameB, time: t('timeAxis'), lineA: t('legend.lineA'), lineB: t('legend.lineB'), evidence: rehearsal ? sourceLabel('synthetic-fixture', lang) : sourceLabel(a.source, lang), trial: trialWord }} />
                      <p className="cmp-legend">
                        <span><svg width="26" height="12" aria-hidden="true"><line className="cmp-trace__line cmp-trace--a-line" x1="0" x2="26" y1="6" y2="6" /></svg>{nameA}</span>
                        <span><svg width="26" height="12" aria-hidden="true"><line className="cmp-trace__line cmp-trace--b-line" x1="0" x2="26" y1="6" y2="6" /></svg>{nameB}</span>
                        <span>{t('gaps')}</span>
                        {fallbackCount(traces, align) > 0 && <span>{t('noEvent', { n: fallbackCount(traces, align) })}</span>}
                      </p>
                    </section>
                  )}

                  <section aria-labelledby="cmp-inv">
                    <h2 id="cmp-inv" className="cmp-h2">{t('investigate')}</h2>
                    <ul className="cmp-inv">
                      {result.investigations!.map((i) => <li key={i.text}>{i.text}</li>)}
                    </ul>
                  </section>

                  <Disclosure className="cmp-how" summary={t('how')}>
                    <p>{t('how.rule', { k: COVERAGE_K })}</p>
                    <p>{t('how.se')}</p>
                    <p><strong>{t('how.heuristic')}</strong></p>
                    <div className="cmp-tablewrap">
                      <table className="cmp-table">
                        <caption className="sr-only">{t('how.table')}</caption>
                        <thead>
                          <tr>
                            <th scope="col">{t('condition')}</th>
                            <th scope="col">{nameA} {t('how.n')}</th><th scope="col">{t('how.mean')}</th><th scope="col">{t('how.se2')}</th>
                            <th scope="col">{nameB} {t('how.n')}</th><th scope="col">{t('how.mean')}</th><th scope="col">{t('how.se2')}</th>
                            <th scope="col">B − A</th><th scope="col">±{COVERAGE_K}·SE</th><th scope="col"><span className="sr-only">{t('difference')}</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.rows.map((r) => {
                            const f = (x?: number, s = 4) => (x === undefined ? '–' : formatNumber(x, s, lang));
                            return (
                              <tr key={r.key}>
                                <th scope="row">{r.label}</th>
                                <td>{r.a.n}</td><td>{f(r.a.mean)}</td><td>{f(r.a.se, 2)}</td>
                                <td>{r.b.n}</td><td>{f(r.b.mean)}</td><td>{f(r.b.se, 2)}</td>
                                <td>{f(r.difference, 2)}</td><td>{r.combined !== undefined ? f(COVERAGE_K * r.combined, 2) : '–'}</td>
                                <td>{verdictText(r.verdict)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <p className="cmp-muted">{result.unit}</p>
                  </Disclosure>

                  <section aria-labelledby="cmp-record" className="cmp-record">
                    <h2 id="cmp-record" className="cmp-h2">{t('record')}</h2>
                    <p className="cmp-muted">{t('recordBody')}</p>
                    <div className="cmp-row">
                      <label className="cmp-check-toggle">
                        <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                        {t('approve')}
                      </label>
                      <Button variant="primary" icon={<Download />} onClick={exportRecord}>{t('export')}</Button>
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

/** Problems first; passed checks fold into one line that opens on request. */
function Checks({ checks, levelText, title, passed }: { checks: CompatCheck[]; levelText: (l: CheckLevel) => string; title: string; passed: (n: number) => string }) {
  const open = checks.filter((c) => c.level !== 'ok' && c.level !== 'refuse');
  const ok = checks.filter((c) => c.level === 'ok');
  const item = (c: CompatCheck) => (
    <li key={c.id} className={`cmp-check cmp-check--${c.level}`}>
      <span className="cmp-check__icon" aria-hidden="true">{LEVEL_ICON[c.level]}</span>
      <div>
        <strong><span className="sr-only">{levelText(c.level)}: </span>{c.label}</strong>
        {c.detail.map((d) => <p key={d}>{d}</p>)}
      </div>
    </li>
  );
  return (
    <section aria-labelledby="cmp-compat">
      <h2 id="cmp-compat" className="cmp-h2">{title}</h2>
      {open.length > 0 && <ul className="cmp-checks">{open.map(item)}</ul>}
      {ok.length > 0 && (
        <Disclosure className="cmp-passed" summary={passed(ok.length)}>
          <ul className="cmp-checks">{ok.map(item)}</ul>
        </Disclosure>
      )}
    </section>
  );
}
