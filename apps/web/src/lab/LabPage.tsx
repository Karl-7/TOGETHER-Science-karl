// The Lab: the live phenomenon on the main stage, a slim rail for question -> prediction -> conditions ->
// record -> result, and Compare / Notebook views. Space records or stops; R starts a new trial.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { CompileReport, ExperimentManifest, Sample, Variable } from '@together/protocol';
import { SourceIndicator } from '../design';
import { useStation as useSharedStation } from '../state';
import { RehearsalAdapter, type ConnectChoice } from './adapters';
import { ComparePanel } from './ComparePanel';
import { compileFor, convert, knownExperimentIds, latestNumeric, loadExperiment, type LoadedExperiment } from './integrations';
import { NotebookPanel } from './NotebookPanel';
import type { LabTrial, Note, Prediction } from './notebook';
import { analyseTrial, channelFor, eventTimes, modelAt, primaryVariable } from './runAnalysis';
import { SceneStage, type SceneInputs } from './SceneStage';
import { StationPanel } from './StationPanel';
import { TracePlot, type Trace } from './TracePlot';
import { monotonic, sampleTraces } from './traces';
import { useStation } from './useStation';
import './lab.css';

const DEFAULT_EXPERIMENT = 'mechanics.pendulum-period';
type View = 'live' | 'compare' | 'notebook';

function useReducedMotion() {
  const q = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const [v, setV] = useState(q?.matches ?? false);
  useEffect(() => {
    if (!q) return;
    const on = () => setV(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, [q]);
  return v;
}

const store = {
  get(k: string) { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};

export default function LabPage() {
  const { experimentId } = useParams();
  const id = experimentId ?? DEFAULT_EXPERIMENT;
  const [loaded, setLoaded] = useState<LoadedExperiment | null>(null);
  useEffect(() => { let live = true; setLoaded(null); void loadExperiment(id).then((r) => live && setLoaded(r)); return () => { live = false; }; }, [id]);

  if (!loaded) return <main className="lab lab-loading" aria-busy="true"><p>Loading experiment…</p></main>;
  if (!loaded.manifest) {
    const others = knownExperimentIds();
    return (
      <main className="lab lab-missing">
        <h1>Experiment unavailable</h1>
        <ul>{loaded.problems.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul>
        {others.length > 0 && <p>Open one of: {others.map((o, i) => <span key={o}>{i ? ', ' : ''}<a href={`/lab/${o}`}>{o}</a></span>)}</p>}
      </main>
    );
  }
  return <Lab key={loaded.manifest.id} manifest={loaded.manifest} />;
}

function Lab({ manifest }: { manifest: ExperimentManifest }) {
  const station = useStation();
  const shared = useSharedStation();
  const reducedMotion = useReducedMotion();
  const report: CompileReport | null = useMemo(() => compileFor(manifest, station.profile), [manifest, station.profile]);
  const primary = primaryVariable(manifest);
  const channel = primary ? channelFor(manifest, report, `var:${primary.id}`) : undefined;
  const conditionVars = manifest.acquisition.trials.conditions.map((c) => manifest.variables.find((v) => v.id === c.variable)).filter((v): v is Variable => !!v);
  const manualVars = manifest.variables.filter((v) => v.source.kind === 'manual' && !conditionVars.includes(v));
  const prompt = manifest.learner.prediction;

  const [trials, setTrials] = useState<LabTrial[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<View>('live');
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [predDraft, setPredDraft] = useState('');
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [recording, setRecording] = useState<{ id: string; startedAt: string; perf: number } | null>(null);
  const [stationOpen, setStationOpen] = useState(true);
  const [noteRange, setNoteRange] = useState<[number, number] | null>(null);
  const [noteText, setNoteText] = useState('');
  const [cursorT, setCursorT] = useState<number | null>(null);
  const explanationKey = `lab:${manifest.id}:explanation`;
  const [explanation, setExplanation] = useState(() => store.get(explanationKey));
  const [rolesOn, setRolesOn] = useState(false);
  const [names, setNames] = useState('');
  const recordBtn = useRef<HTMLButtonElement>(null);

  // Connect automatically only when a real instrument has been found; otherwise the student chooses.
  const autoTried = useRef(false);
  useEffect(() => { const stop = shared.start?.(); return () => stop?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (autoTried.current || station.choice) return;
    const link = shared.link as string;
    if (link === 'bridge' || link === 'feed') { autoTried.current = true; void station.connect(link as ConnectChoice); }
    else if (link === 'offline') autoTried.current = true;
  }, [shared.link, station]);
  useEffect(() => { if (station.choice && station.rateHz > 0) setStationOpen(false); }, [station.choice, station.rateHz > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const numeric = (vid: string) => { const n = Number(inputs[vid]); return inputs[vid]?.trim() && Number.isFinite(n) ? n : undefined; };
  const lengthVar = conditionVars.find((v) => v.quantity === 'length');
  useEffect(() => {
    const a = station.adapter.current;
    if (a instanceof RehearsalAdapter && lengthVar) { const L = numeric(lengthVar.id); const m = L !== undefined ? convert(L, lengthVar.unit, 'm') : undefined; if (m) a.setCondition(m); }
  }); // runs each render; setCondition ignores unchanged values

  const selected = trials.find((t) => t.id === selectedId) ?? null;
  const missingConditions = conditionVars.filter((v) => numeric(v.id) === undefined);
  const connected = station.choice !== null && station.state !== 'disconnected';
  const blockers = [
    !connected && 'connect a station',
    prompt && !prediction && 'commit a prediction',
    missingConditions.length > 0 && `enter ${missingConditions.map((v) => v.label.split('(')[0]!.trim().toLowerCase()).join(', ')}`,
  ].filter(Boolean) as string[];
  const roleList = manifest.learner.roles;
  const people = names.split(',').map((n) => n.trim()).filter(Boolean);
  const nextIndex = trials.length + 1;
  const assignment = (index: number) => (rolesOn && people.length ? Object.fromEntries(roleList.map((r, j) => [r, people[(j + index - 1) % people.length]!])) : undefined);

  const start = useCallback(() => {
    if (recording || blockers.length) return;
    const tid = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `trial-${Date.now()}`;
    station.capture.current = [];
    station.mark(true, tid);
    setSelectedId(null);
    setNoteRange(null);
    setView('live');
    setRecording({ id: tid, startedAt: new Date().toISOString(), perf: performance.now() });
  }, [recording, blockers.length, station]);

  const stop = useCallback((state: LabTrial['state'] = 'completed') => {
    if (!recording) return;
    const samples = (station.capture.current ?? []).filter((s) => !channel || s.channelId === channel);
    station.capture.current = null;
    station.mark(false);
    const conditions = Object.fromEntries(conditionVars.flatMap((v) => (numeric(v.id) !== undefined ? [[v.id, numeric(v.id)!]] : [])));
    const manual = Object.fromEntries([...conditionVars, ...manualVars].flatMap((v) => {
      const n = numeric(v.id);
      return n !== undefined && v.source.kind === 'manual' ? [[v.id, { value: n, unit: v.unit, instrument: v.source.instrument }]] : [];
    }));
    const base: LabTrial = {
      id: recording.id, index: trials.length + 1, conditions, manual, prediction: prediction ?? undefined, startedAt: recording.startedAt,
      endedAt: new Date().toISOString(), state: samples.length ? state : 'interrupted', source: station.source ?? 'synthetic-fixture',
      station: station.profile ? { label: station.profile.label, transport: station.profile.transport, configurationHash: station.profile.configurationHash } : null,
      t0: samples[0]?.t ?? 0, samples, derived: {}, results: [], notes: [], analysisBy: 'lab', roles: assignment(trials.length + 1),
    };
    const trial = { ...base, ...analyseTrial(manifest, report, base) };
    setTrials((ts) => [...ts, trial]);
    setSelectedId(trial.id);
    setRecording(null);
    requestAnimationFrame(() => recordBtn.current?.focus());
  }, [recording, station, channel, conditionVars, manualVars, trials.length, prediction, manifest, report]); // eslint-disable-line react-hooks/exhaustive-deps

  const newTrial = useCallback(() => {
    if (recording) return;
    setSelectedId(null);
    setNoteRange(null);
    setView('live');
    setInputs((cur) => {
      const keep = { ...cur };
      for (const v of conditionVars) delete keep[v.id];
      for (const v of manualVars) if (v.quantity === 'time') delete keep[v.id];
      return keep;
    });
    requestAnimationFrame(() => document.getElementById(conditionVars[0] ? `lab-in-${conditionVars[0].id}` : 'lab-record')?.focus());
  }, [recording, conditionVars, manualVars]);

  // Auto-stop at the experiment's duration.
  const elapsed = recording ? (performance.now() - recording.perf) / 1000 : 0;
  useEffect(() => { if (recording && elapsed >= manifest.acquisition.durationS) stop(); }, [recording, elapsed, manifest.acquisition.durationS, stop]);
  // A lost connection during a recording ends it as interrupted; samples so far are kept.
  useEffect(() => { if (recording && station.state === 'disconnected') stop('interrupted'); }, [recording, station.state, stop]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"], summary, button, a')) return;
      if (e.code === 'Space') { e.preventDefault(); if (recording) stop(); else start(); }
      else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); newTrial(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [recording, start, stop, newTrial]);

  useEffect(() => { store.set(explanationKey, explanation); }, [explanationKey, explanation]);

  // ---- What the stage shows -------------------------------------------------------------------
  const unit = primary?.unit ?? '';
  const live = (station.capture.current ?? station.samples.current).filter((s) => !channel || s.channelId === channel);
  const latestT = live.at(-1)?.t ?? 0;
  const windowed = recording ? live : live.filter((s) => s.t >= latestT - 20);
  const showing: { samples: Sample[]; t0: number; label: string; source: LabTrial['source'] | null } = selected && !recording
    ? { samples: selected.samples, t0: selected.t0, label: `Trial ${selected.index}`, source: selected.source }
    : { samples: windowed, t0: recording ? (windowed[0]?.t ?? 0) : latestT, label: recording ? 'Recording' : 'Live', source: station.source };

  const plotTraces: Trace[] = useMemo(() => {
    const ts = sampleTraces(showing.samples, showing.t0, primary?.quantity === 'length' ? 'Distance' : primary?.label.split('(')[0]?.trim() ?? 'Reading').map(monotonic);
    if (selected && !recording) {
      const overlay = manifest.visualization.plots.find((p) => p.kind === 'timeseries')?.overlays.find((o) => o.startsWith('node:'))?.slice(5);
      const node = manifest.analysis.find((n) => n.id === overlay);
      const ev = overlay ? eventTimes(selected.derived[overlay]) : undefined;
      if (node && ev?.times.length) {
        const level = ev.level ?? Number(node.params.level ?? 0);
        const rel = ev.times.map((t) => (t >= selected.t0 ? t - selected.t0 : t));
        ts.push({ label: node.label ?? 'Detected events', evidence: 'derived', x: rel, y: rel.map(() => level), line: false, points: true });
      }
    }
    return ts;
  }, [showing.samples, showing.t0, selected, recording, manifest, primary]); // eslint-disable-line react-hooks/exhaustive-deps

  const sceneInputs: SceneInputs = useMemo(() => {
    const series: SceneInputs['series'] = {};
    const values: SceneInputs['values'] = {};
    const reviewing = selected && !recording;
    const atT = reviewing && cursorT !== null ? selected.t0 + cursorT : undefined;
    for (const b of manifest.visualization.bindings) {
      if (channelFor(manifest, report, b.source)) {
        const src = reviewing ? selected.samples : live.filter((s) => s.t >= latestT - 10);
        series[b.source] = { unit: src[0]?.unit ?? b.unit, samples: atT === undefined ? src : src.filter((s) => s.t <= atT) };
      } else if (b.source.startsWith('var:')) {
        const vid = b.source.slice(4);
        const v = reviewing ? selected.conditions[vid] ?? selected.manual[vid]?.value : numeric(vid);
        values[b.source] = { unit: manifest.variables.find((x) => x.id === vid)?.unit ?? b.unit, value: v ?? null };
      } else if (b.source.startsWith('node:')) {
        const nid = b.source.slice(5);
        const t = reviewing ? selected : trials.at(-1);
        const r = t?.results.find((x) => x.nodeId === nid);
        const L = lengthVar ? (reviewing ? selected.conditions[lengthVar.id] : numeric(lengthVar.id)) : undefined;
        const model = manifest.analysis.find((n) => n.id === nid)?.op === 'model_eval' && L !== undefined ? modelAt(manifest, L) : undefined;
        values[b.source] = { unit: r?.unit ?? b.unit, value: model ?? (r?.ok ? r.value ?? null : null) };
      }
    }
    return { series, values, t: atT };
  }, [station.version, selected, recording, cursorT, inputs, trials]); // eslint-disable-line react-hooks/exhaustive-deps

  const addNote = () => {
    if (!selected || !noteText.trim()) return;
    const note: Note = { id: `n-${Date.now()}`, text: noteText.trim(), author: assignment(selected.index)?.observer ?? 'group', createdAt: new Date().toISOString(), ...(noteRange ? { t0: noteRange[0], t1: noteRange[1] } : {}) };
    setTrials((ts) => ts.map((t) => (t.id === selected.id ? { ...t, notes: [...t.notes, note] } : t)));
    setNoteText('');
    setNoteRange(null);
  };
  const setTrialManual = (trialId: string, v: Variable, raw: string) => {
    const n = Number(raw);
    if (v.source.kind !== 'manual') return;
    const instrument = v.source.instrument;
    setTrials((ts) => ts.map((t) => {
      if (t.id !== trialId) return t;
      const manual = { ...t.manual };
      if (raw.trim() && Number.isFinite(n)) manual[v.id] = { value: n, unit: v.unit, instrument }; else delete manual[v.id];
      return { ...t, manual };
    }));
  };

  const sourceNow = showing.source;
  const latest = latestNumeric(showing.samples);
  const remaining = Math.max(0, manifest.acquisition.durationS - elapsed);
  const lastResult = recording ? null : selected;

  return (
    <div className="lab" data-recording={!!recording}>
      <header className="lab-top">
        <div className="lab-title">
          <h1>{manifest.title}</h1>
        </div>
        <div className="lab-source">
          {sourceNow
            ? <SourceIndicator source={sourceNow} detail={showing.label === 'Live' ? undefined : showing.label} />
            : <span className="lab-nosource" role="status">No data source</span>}
        </div>
      </header>

      <div className="lab-body">
        <main className="lab-stage" aria-label="Experiment stage">
          <div className="lab-views" role="tablist" aria-label="View">
            {(['live', 'compare', 'notebook'] as View[]).map((v) => (
              <button key={v} role="tab" type="button" aria-selected={view === v} className="lab-tab" onClick={() => setView(v)}>
                {v === 'live' ? (selected && !recording ? `Trial ${selected.index}` : 'Live') : v === 'compare' ? `Compare${trials.length ? ` (${trials.length})` : ''}` : 'Notebook'}
              </button>
            ))}
            {selected && !recording && view === 'live' && <button type="button" className="lab-link" onClick={() => setSelectedId(null)}>Back to live</button>}
          </div>

          {view === 'live' && (
            <>
              <SceneStage manifest={manifest} inputs={sceneInputs} latest={latest} unit={unit} reducedMotion={reducedMotion} />
              <TracePlot
                title={recording ? 'Live recording' : selected ? `Trial ${selected.index} recording` : 'Live readings, last 20 seconds'}
                traces={plotTraces}
                xLabel={selected || recording ? 'Time (s)' : 'Time from now (s)'}
                yLabel={`${primary?.quantity === 'length' ? 'Distance' : primary?.label ?? 'Value'} (${unit})`}
                live={!selected}
                onCursor={selected && !recording ? setCursorT : undefined}
                onSelect={selected && !recording ? (a, b) => setNoteRange([Math.max(0, a), b]) : undefined}
              />
              {selected && !recording && <p className="lab-hint">Drag on the graph to note a time range.</p>}
            </>
          )}
          {view === 'compare' && <ComparePanel manifest={manifest} report={report} trials={trials} />}
          {view === 'notebook' && (
            <NotebookPanel manifest={manifest} trials={trials} station={station.profile} explanation={explanation}
              onDeleteNote={(tid, nid) => setTrials((ts) => ts.map((t) => (t.id === tid ? { ...t, notes: t.notes.filter((n) => n.id !== nid) } : t)))} />
          )}
        </main>

        <aside className="lab-rail" aria-label="Investigation steps">
          <StationPanel manifest={manifest} report={report} station={station} open={stationOpen} onToggle={setStationOpen} />

          <section className="lab-card" aria-labelledby="lab-q">
            <h2 id="lab-q" className="lab-h">Question</h2>
            <p className="lab-question">{manifest.learning.question}</p>
          </section>

          {prompt && (
            <section className="lab-card" aria-labelledby="lab-p">
              <h2 id="lab-p" className="lab-h">Prediction</h2>
              <p className="lab-prompt">{prompt.prompt}</p>
              {prediction ? (
                <div className="lab-committed">
                  <p><strong>{prediction.value}{prediction.unit ? ` ${prediction.unit}` : ''}</strong></p>
                  <button type="button" className="lab-link" disabled={!!recording} onClick={() => { setPredDraft(prediction.value); setPrediction(null); }}>Change</button>
                </div>
              ) : (
                <form onSubmit={(e) => { e.preventDefault(); if (predDraft.trim()) setPrediction({ kind: prompt.kind, value: predDraft.trim(), unit: prompt.unit, committedAt: new Date().toISOString() }); }}>
                  {prompt.kind === 'choice' && prompt.choices ? (
                    <fieldset className="lab-radios">
                      <legend className="sr-only">{prompt.prompt}</legend>
                      {prompt.choices.map((c) => (
                        <label key={c}><input type="radio" name="prediction" value={c} checked={predDraft === c} onChange={() => setPredDraft(c)} /> {c}</label>
                      ))}
                    </fieldset>
                  ) : prompt.kind === 'value' ? (
                    <label className="lab-field"><span className="sr-only">Predicted value</span>
                      <input type="number" step="any" inputMode="decimal" value={predDraft} onChange={(e) => setPredDraft(e.target.value)} /> <span>{prompt.unit}</span>
                    </label>
                  ) : (
                    <textarea className="lab-textarea" rows={2} aria-label="Your prediction" value={predDraft} onChange={(e) => setPredDraft(e.target.value)} />
                  )}
                  <button type="submit" className="lab-btn" disabled={!predDraft.trim()}>Commit prediction</button>
                </form>
              )}
            </section>
          )}

          <section className="lab-card" aria-labelledby="lab-c">
            <h2 id="lab-c" className="lab-h">Trial {recording || !selected ? nextIndex : selected.index}</h2>
            {[...conditionVars, ...manualVars.filter((v) => v.quantity !== 'time')].map((v) => (
              <label key={v.id} className="lab-field" htmlFor={`lab-in-${v.id}`}>
                <span className="lab-field-label">{v.label}{conditionVars.includes(v) ? '' : ' (optional)'}</span>
                <span className="lab-field-row">
                  <input id={`lab-in-${v.id}`} type="number" step={v.source.kind === 'manual' ? v.source.resolution ?? 'any' : 'any'} inputMode="decimal"
                    disabled={!!recording} value={inputs[v.id] ?? ''} onChange={(e) => setInputs((c) => ({ ...c, [v.id]: e.target.value }))}
                    aria-describedby={`lab-hint-${v.id}`} />
                  <span className="lab-unit">{v.unit}</span>
                </span>
                {v.source.kind === 'manual' && conditionVars.includes(v) && (
                  <small id={`lab-hint-${v.id}`} className="lab-field-hint">
                    {v.source.instrument === 'ruler' ? 'Measure with a ruler' : `Measure with: ${v.source.instrument}`}
                    {conditionVars.includes(v) && manifest.acquisition.trials.conditions.find((c) => c.variable === v.id)?.values?.length
                      ? `. Try ${manifest.acquisition.trials.conditions.find((c) => c.variable === v.id)!.values!.join(', ')} ${v.unit}` : ''}
                  </small>
                )}
              </label>
            ))}
            {rolesOn && people.length > 0 && (
              <p className="lab-roles-now">{Object.entries(assignment(nextIndex) ?? {}).map(([r, p]) => `${r}: ${p}`).join(' · ')}</p>
            )}
          </section>

          <section className="lab-card lab-record" aria-labelledby="lab-r">
            <h2 id="lab-r" className="sr-only">Record</h2>
            <button id="lab-record" ref={recordBtn} type="button" className="lab-record-btn" data-on={!!recording}
              disabled={!recording && blockers.length > 0} onClick={() => (recording ? stop() : start())}
              aria-describedby="lab-record-why">
              {recording ? `Stop · ${remaining.toFixed(0)} s left` : 'Record'}
            </button>
            <p id="lab-record-why" className="lab-record-why" aria-live="polite">
              {recording ? `${(station.capture.current?.length ?? 0)} readings` : blockers.length ? `First ${blockers.join(', then ')}.` : ''}
            </p>
            <p className="lab-keys"><kbd>Space</kbd> record/stop · <kbd>R</kbd> new trial</p>
          </section>

          {lastResult && (
            <section className="lab-card" aria-labelledby="lab-res" aria-live="polite">
              <h2 id="lab-res" className="lab-h">Trial {lastResult.index} result</h2>
              {lastResult.state === 'interrupted' && <p className="lab-warn">This recording was interrupted.</p>}
              <ul className="lab-results">
                {(lastResult.results.some((r) => r.ok) ? lastResult.results.filter((r) => r.ok) : lastResult.results.slice(0, 1)).slice(0, 3).map((r) => (
                  <li key={r.nodeId} data-ok={r.ok}>{r.text}</li>
                ))}
                {lastResult.results.length === 0 && <li data-ok="false">No result could be calculated from this recording.</li>}
              </ul>
              {lastResult.model && <p className="lab-model">Theory {lastResult.model.value.toFixed(2)} {lastResult.model.unit}. {lastResult.model.verdict}</p>}
              {manualVars.filter((v) => v.quantity === 'time').map((v) => (
                <label key={v.id} className="lab-field">
                  <span className="lab-field-label">{v.label}</span>
                  <span className="lab-field-row">
                    <input type="number" step="any" inputMode="decimal" defaultValue={lastResult.manual[v.id]?.value ?? ''} onBlur={(e) => setTrialManual(lastResult.id, v, e.target.value)} />
                    <span className="lab-unit">{v.unit}</span>
                  </span>
                </label>
              ))}
              <div className="lab-note">
                <label htmlFor="lab-note-in" className="lab-field-label">
                  Note{noteRange ? ` for ${noteRange[0].toFixed(1)}–${noteRange[1].toFixed(1)} s` : ''}
                </label>
                <div className="lab-field-row">
                  <input id="lab-note-in" type="text" value={noteText} onChange={(e) => setNoteText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addNote(); }} />
                  <button type="button" className="lab-btn" disabled={!noteText.trim()} onClick={addNote}>Add</button>
                </div>
              </div>
              <button type="button" className="lab-btn lab-btn-primary" onClick={newTrial}>New trial</button>
            </section>
          )}

          {trials.length > 0 && (
            <section className="lab-card" aria-labelledby="lab-e">
              <h2 id="lab-e" className="lab-h">Explanation</h2>
              <textarea className="lab-textarea" rows={4} aria-labelledby="lab-e" placeholder="What do your results show, and why?" value={explanation} onChange={(e) => setExplanation(e.target.value)} />
            </section>
          )}

          <details className="lab-card lab-roles">
            <summary>Roles</summary>
            <label className="lab-check"><input type="checkbox" checked={rolesOn} onChange={(e) => setRolesOn(e.target.checked)} /> Rotate roles each trial</label>
            {rolesOn && (
              <label className="lab-field">
                <span className="lab-field-label">Names, separated by commas</span>
                <input type="text" value={names} onChange={(e) => setNames(e.target.value)} />
                <small className="lab-field-hint">{roleList.join(', ')}</small>
              </label>
            )}
          </details>
        </aside>
      </div>
    </div>
  );
}
