// The Lab. Choose an experiment, pick an honest source, predict, record beside the running scene,
// investigate the relationship, conclude and save. The scene dominates; the source line persists.
// Phones (<= 700 px) get their own composition: scene on top, a compact source line, a view switch
// (Experiment / Graph / Result), optional values in a sheet and one task action at the bottom.
// Keyboard: Space records or stops; R starts a new trial.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { CompileReport, ExperimentManifest, Sample, Variable } from '@together/protocol';
import type { SceneExtras } from '../scene/types';
import { Button, EvidenceTag, Sheet, TabPanel, Tabs, useCompact, useReducedMotion, useReportSource } from '../design';
import { useLocale } from '../i18n';
import { loadBuiltInIndex, parseManifestRef, useManifest } from '../library/data/manifests';
import { useStation as useSharedStation } from '../state';
import { periodFromEvents, validPoints } from './analysis';
import type { ConnectChoice, ConnectOptions } from './adapters';
import { Conclude } from './Conclude';
import { DemoRunner, type DemoControls } from './DemoRunner';
import { compileFor, convert, latestNumeric } from './integrations';
import { Investigate, isRepeatabilityLesson } from './Investigate';
import type { LabTrial, Note, Prediction } from './notebook';
import { Announcer, SourceLine, useLabT, type T } from './parts';
import { saveInvestigation, type SavedRef } from './persist';
import { analyseTrial, channelFor, comparisonSpec, eventTimes, liveEvents, modelAt, primaryVariable } from './runAnalysis';
import { SceneStage, type SceneInputs } from './SceneStage';
import { emptySession, hasProgress, lastExperiment, readSession, writeSession, clearSession, newSessionId } from './session';
import { isFresh } from './source';
import { SourcePicker } from './SourcePicker';
import { PredictStep, TrialFields, TrialList } from './Steps';
import { TracePlot, type Trace } from './TracePlot';
import { monotonic, sampleTraces } from './traces';
import { useStation } from './useStation';
import './lab.css';

type View = 'experiment' | 'graph' | 'result';
const FIRST_EXPERIMENTS = ['engineering.repeatability-vs-distance', 'mechanics.pendulum-period'];

export default function LabPage() {
  const { experimentId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const t = useLabT();
  // /lab with no experiment: go back to the last one, or choose.
  const last = experimentId ? null : lastExperiment();
  useEffect(() => { if (!experimentId && last) navigate(`/lab/${last}`, { replace: true }); }, [experimentId, last, navigate]);
  const ref = useMemo(() => (experimentId ? parseManifestRef(experimentId, location.search) : undefined), [experimentId, location.search]);
  const st = useManifest(ref);
  const demo = new URLSearchParams(location.search).get('demo') === '1';

  if (!experimentId) return last ? null : <Chooser />;
  if (!st || st.status === 'loading') return <main className="lab lab-loading" aria-busy="true"><p>{t('loading')}…</p></main>;
  if (st.status === 'error') {
    return (
      <main className="lab lab-missing">
        <h1>{t('missing.title')}</h1>
        <p>{st.error.message}</p>
        {st.error.problems?.length ? <ul>{st.error.problems.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul> : null}
        <p><Link to="/lab" onClick={() => { try { localStorage.removeItem('together.lab.last'); } catch { /* storage unavailable */ } }}>{t('missing.open')}</Link></p>
      </main>
    );
  }
  const rehearsalOnly = st.rehearsalOnly || st.origin === 'draft' || demo;
  return <Lab key={`${st.identity.key}:${st.origin}:${demo}`} manifest={st.manifest} manifestHash={st.identity.manifestHash} draft={st.origin === 'draft'} demo={demo} rehearsalOnly={rehearsalOnly} />;
}

/** First visit to /lab: the experiments, with the realistic first experiments on top. */
function Chooser() {
  const t = useLabT();
  const [entries, setEntries] = useState<{ id: string; title: string; summary: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    void loadBuiltInIndex().then((ix) => {
      if (!live) return;
      const rows = ix.entries.map((e) => ({ id: e.id, title: e.title, summary: e.summary }));
      rows.sort((a, b) => rank(a.id) - rank(b.id));
      setEntries(rows);
    });
    return () => { live = false; };
  }, []);
  const rank = (id: string) => { const i = FIRST_EXPERIMENTS.indexOf(id); return i < 0 ? 99 : i; };
  return (
    <main className="lab lab-chooser">
      <h1>{t('choose.title')}</h1>
      {!entries ? <p aria-busy="true">{t('loading')}…</p> : (
        <ul className="lab-chooser-list">
          {entries.map((e) => (
            <li key={e.id}>
              <Link to={`/lab/${e.id}`} className="lab-chooser-row">
                <span className="lab-chooser-title">{e.title}</span>
                {rank(e.id) === 0 && <span className="lab-chooser-tag">{t('choose.first')}</span>}
                <span className="lab-chooser-summary">{e.summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function reanalyse(manifest: ExperimentManifest, report: CompileReport | null, tr: LabTrial): LabTrial {
  return { ...tr, ...analyseTrial(manifest, report, tr) };
}

function Lab({ manifest, manifestHash, draft, demo, rehearsalOnly }: { manifest: ExperimentManifest; manifestHash: string; draft: boolean; demo: boolean; rehearsalOnly: boolean }) {
  const t = useLabT();
  const { formatNumber } = useLocale();
  const compact = useCompact();
  const station = useStation();
  const shared = useSharedStation();
  const reducedMotion = useReducedMotion();
  const report: CompileReport | null = useMemo(() => {
    const r = compileFor(manifest, station.profile);
    return r ? { ...r, manifestHash: manifestHash || r.manifestHash } : r;
  }, [manifest, station.profile, manifestHash]);
  const primary = primaryVariable(manifest);
  const channel = primary ? channelFor(manifest, report, `var:${primary.id}`) : undefined;
  const conditionVars = useMemo(() => manifest.acquisition.trials.conditions.map((c) => manifest.variables.find((v) => v.id === c.variable)).filter((v): v is Variable => !!v), [manifest]);
  const manualVars = useMemo(() => manifest.variables.filter((v) => v.source.kind === 'manual' && !conditionVars.includes(v)), [manifest, conditionVars]);
  const optionalVars = manualVars.filter((v) => v.quantity !== 'time');
  const prompt = manifest.learner.prediction;
  const repeat = isRepeatabilityLesson(manifest);

  // ---- Session (resume) -------------------------------------------------------------------------
  const restored = useMemo(() => (draft || demo ? null : readSession(manifest.id, manifest.version)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [sessionId, setSessionId] = useState(() => restored?.sessionId ?? newSessionId());
  const [trials, setTrials] = useState<LabTrial[]>(() => (restored?.trials ?? []).map((tr) => reanalyse(manifest, null, tr)));
  const [prediction, setPrediction] = useState<Prediction | null>(restored?.prediction ?? null);
  const [skipped, setSkipped] = useState(false);
  const [inputs, setInputs] = useState<Record<string, string>>(restored?.inputs ?? {});
  const [explanation, setExplanation] = useState(restored?.explanation ?? '');
  const [saved, setSaved] = useState<SavedRef[]>(restored?.saved ?? []);
  const [resumed, setResumed] = useState(hasProgress(restored));
  useEffect(() => {
    if (draft || demo) return;
    writeSession({ ...emptySession(manifest.id, manifest.version), sessionId, prediction, inputs, explanation, trials, saved });
  }, [sessionId, prediction, inputs, explanation, trials, saved, draft, demo, manifest.id, manifest.version]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<View>('experiment');
  const [recording, setRecording] = useState<{ id: string; startedAt: string; perf: number } | null>(null);
  const [noteRange, setNoteRange] = useState<[number, number] | null>(null);
  const [noteText, setNoteText] = useState('');
  const [cursorT, setCursorT] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [urgent, setUrgent] = useState('');
  const [sheet, setSheet] = useState<null | 'source' | 'values'>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const recordBtn = useRef<HTMLButtonElement>(null);

  // ---- Connection ----------------------------------------------------------------------------------
  const numeric = (vid: string) => { const n = Number(inputs[vid]); return inputs[vid]?.trim() && Number.isFinite(n) ? n : undefined; };
  const lengthVar = conditionVars.find((v) => v.quantity === 'length');
  const lengthM = (() => { if (!lengthVar) return undefined; const L = numeric(lengthVar.id); return L !== undefined ? convert(L, lengthVar.unit, 'm') : undefined; })();
  const pendulum = manifest.visualization.scene === 'pendulum';
  const connectTo = useCallback((choice: ConnectChoice, extra?: Partial<ConnectOptions>) => {
    setSheet(null);
    setSourceOpen(false);
    return station.connect(choice, {
      lengthM: lengthM ?? 0.4, pendulum, manifest,
      ...(repeat && lengthM !== undefined ? { staticTargetMm: lengthM * 1000 } : repeat ? { staticTargetMm: 300 } : {}),
      ...extra,
    });
  }, [station, lengthM, pendulum, manifest, repeat]);

  const autoTried = useRef(false);
  useEffect(() => { if (rehearsalOnly) return; const stop = shared.start?.(); return () => stop?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (autoTried.current || station.choice) return;
    if (rehearsalOnly) { autoTried.current = true; void connectTo('rehearsal'); return; }
    // Offer the instrument when the bridge answers; the line still says "waiting" until samples arrive.
    const link = shared.link as string;
    if (link === 'bridge') { autoTried.current = true; void connectTo('bridge'); }
    else if (link !== 'probing') autoTried.current = true;
  }, [shared.link, station.choice]); // eslint-disable-line react-hooks/exhaustive-deps

  // Synthetic stations take the condition at construction: rebuild them when it changes (never mid-recording).
  const builtFor = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (station.choice !== 'rehearsal' && station.choice !== 'sandbox') { builtFor.current = undefined; return; }
    if (builtFor.current === undefined) { builtFor.current = lengthM ?? 0.4; return; }
    if (recording || lengthM === undefined || lengthM <= 0 || Math.abs(lengthM - builtFor.current) < 1e-9) return;
    const id = setTimeout(() => { builtFor.current = lengthM; void connectTo(station.choice!); }, 450);
    return () => clearTimeout(id);
  }, [lengthM, station.choice]); // eslint-disable-line react-hooks/exhaustive-deps

  const sv = station.view;
  const fresh = isFresh(sv);
  useReportSource(fresh ? station.source : null);

  // ---- Recording -------------------------------------------------------------------------------------
  const selected = trials.find((x) => x.id === selectedId) ?? null;
  const reviewing = !!selected && !recording;
  const missingConditions = conditionVars.filter((v) => numeric(v.id) === undefined);
  const needsPrediction = !!prompt && !prediction && !skipped;
  const blocker: null | { key: 'source' | 'waiting' | 'stale' | 'predict' | 'enter'; text: string } =
    sv.status === 'none' || sv.status === 'failed' ? { key: 'source', text: t('record.why.source') }
      : sv.status === 'connecting' || sv.status === 'waiting' ? { key: 'waiting', text: t('record.why.waiting') }
        : !fresh ? { key: 'stale', text: t('record.why.stale') }
          : needsPrediction ? { key: 'predict', text: t('record.why.predict') }
            : missingConditions.length ? { key: 'enter', text: t('record.why.enter', { what: missingConditions.map((v) => shortLabel(v)).join(', ') }) }
              : null;

  const roleList = manifest.learner.roles;
  const start = useCallback(() => {
    if (recording || blocker) return;
    const tid = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `trial-${Date.now()}`;
    station.capture.current = [];
    station.mark(true, tid);
    setSelectedId(null);
    setNoteRange(null);
    setView('experiment');
    setResumed(false);
    setRecording({ id: tid, startedAt: new Date().toISOString(), perf: performance.now() });
    setUrgent(t('record.started'));
  }, [recording, blocker, station, t]);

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
      endedAt: new Date().toISOString(), state: samples.length ? state : 'interrupted', source: samples[0]?.source ?? station.source ?? 'synthetic-fixture',
      station: station.profile ? { label: station.profile.label, transport: station.profile.transport, configurationHash: station.profile.configurationHash } : null,
      t0: samples[0]?.t ?? 0, samples, derived: {}, results: [], notes: [], analysisBy: 'lab', roles: undefined,
    };
    const trial = reanalyse(manifest, report, base);
    setTrials((ts) => [...ts, trial]);
    setSelectedId(trial.id);
    setRecording(null);
    setUrgent(state === 'interrupted' ? t('record.interrupted') : t('record.stopped', { n: samples.length }));
    requestAnimationFrame(() => recordBtn.current?.focus());
  }, [recording, station, channel, conditionVars, manualVars, trials.length, prediction, manifest, report, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const newTrial = useCallback(() => {
    if (recording) return;
    setSelectedId(null);
    setNoteRange(null);
    setView('experiment');
    setInputs((cur) => {
      const keep = { ...cur };
      // A repeatability lesson repeats each distance: keep the ruler distance for the next trial.
      if (!repeat) for (const v of conditionVars) delete keep[v.id];
      for (const v of manualVars) if (v.quantity === 'time') delete keep[v.id];
      return keep;
    });
    requestAnimationFrame(() => document.getElementById(conditionVars[0] && !repeat ? `lab-in-${conditionVars[0].id}` : 'lab-record')?.focus());
  }, [recording, conditionVars, manualVars, repeat]);

  const elapsed = recording ? (performance.now() - recording.perf) / 1000 : 0;
  useEffect(() => { if (recording && elapsed >= manifest.acquisition.durationS) stop(); }, [recording, elapsed, manifest.acquisition.durationS, stop]);
  // A lost source ends a recording as interrupted (readings kept); a finished capture ends it normally.
  useEffect(() => {
    if (!recording) return;
    if (sv.status === 'lost' || sv.status === 'failed') stop('interrupted');
    else if (sv.status === 'ended') stop('completed');
  }, [recording, sv.status, stop]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"], summary, button, a, [role="tab"], dialog')) return;
      if (e.code === 'Space') { e.preventDefault(); if (recording) stop(); else start(); }
      else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); newTrial(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [recording, start, stop, newTrial]);

  // ---- What the stage shows ----------------------------------------------------------------------
  const unit = primary?.unit ?? '';
  const live = (station.capture.current ?? station.samples.current).filter((s) => !channel || s.channelId === channel);
  const latestT = live.at(-1)?.t ?? 0;
  const windowed = recording ? live : live.filter((s) => s.t >= latestT - 20);
  const showing: { samples: Sample[]; t0: number } = reviewing ? { samples: selected!.samples, t0: selected!.t0 } : { samples: windowed, t0: recording ? (windowed[0]?.t ?? 0) : latestT };
  const traceLabel = primary?.quantity === 'length' ? 'Distance' : primary?.label.split('(')[0]?.trim() ?? 'Reading';

  const plotTraces: Trace[] = useMemo(() => {
    const ts = sampleTraces(showing.samples, showing.t0, traceLabel).map(monotonic);
    if (reviewing) {
      const overlay = manifest.visualization.plots.find((p) => p.kind === 'timeseries')?.overlays.find((o) => o.startsWith('node:'))?.slice(5);
      const node = manifest.analysis.find((n) => n.id === overlay);
      const ev = overlay ? eventTimes(selected!.derived[overlay]) : undefined;
      if (node && ev?.times.length) {
        const level = ev.level ?? Number(node.params.level ?? 0);
        const rel = ev.times.map((x) => (x >= selected!.t0 ? x - selected!.t0 : x));
        ts.push({ label: node.label ?? 'Detected events', evidence: 'derived', x: rel, y: rel.map(() => level), line: false, points: true });
      }
    }
    return ts;
  }, [showing.samples, showing.t0, reviewing, selected, manifest, traceLabel, station.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const sceneInputs: SceneInputs = useMemo(() => {
    const series: SceneInputs['series'] = {};
    const values: SceneInputs['values'] = {};
    const atT = reviewing && cursorT !== null ? selected!.t0 + cursorT : undefined;
    for (const b of manifest.visualization.bindings) {
      if (channelFor(manifest, report, b.source)) {
        const src = reviewing ? selected!.samples : live.filter((s) => s.t >= latestT - 10);
        series[b.source] = { unit: src[0]?.unit ?? b.unit, samples: atT === undefined ? src : src.filter((s) => s.t <= atT) };
      } else if (b.source.startsWith('var:')) {
        const vid = b.source.slice(4);
        const v = reviewing ? selected!.conditions[vid] ?? selected!.manual[vid]?.value : numeric(vid);
        values[b.source] = { unit: manifest.variables.find((x) => x.id === vid)?.unit ?? b.unit, value: v ?? null };
      } else if (b.source.startsWith('node:')) {
        const nid = b.source.slice(5);
        const tr = reviewing ? selected : trials.at(-1);
        const r = tr?.results.find((x) => x.nodeId === nid);
        const L = lengthVar ? (reviewing ? selected!.conditions[lengthVar.id] : numeric(lengthVar.id)) : undefined;
        const model = manifest.analysis.find((n) => n.id === nid)?.op === 'model_eval' && L !== undefined ? modelAt(manifest, L) : undefined;
        values[b.source] = { unit: r?.unit ?? b.unit, value: model ?? (r?.ok ? r.value ?? null : null) };
      }
    }
    return { series, values, t: atT };
  }, [station.version, selected, recording, cursorT, inputs, trials]); // eslint-disable-line react-hooks/exhaustive-deps

  // Analysis results the scene draws beside the frame; renderers never compute these themselves.
  const sceneExtras: SceneExtras = useMemo(() => {
    const Lraw = lengthVar ? (reviewing ? selected!.conditions[lengthVar.id] : numeric(lengthVar.id)) : undefined;
    const predictedPeriodS = Lraw !== undefined ? modelAt(manifest, Lraw) ?? null : null;
    const passNode = manifest.analysis.find((n) => n.op === 'threshold_events');
    let passes: number[] = [];
    let measuredPeriodS: number | null = null;
    if (reviewing) {
      passes = passNode ? eventTimes(selected!.derived[passNode.id])?.times ?? [] : [];
      const r = selected!.results.find((x) => x.nodeId === comparisonSpec(manifest).yNode);
      measuredPeriodS = r?.ok ? r.value ?? null : null;
    } else {
      const ev = liveEvents(manifest, live.filter((x) => x.t >= latestT - 10));
      passes = ev?.times ?? [];
      if (ev) { const p = periodFromEvents(ev.times, ev.perCycle, 2); measuredPeriodS = p.ok ? p.value ?? null : null; }
    }
    const src = reviewing ? selected!.samples : live;
    const tEnd = reviewing ? (cursorT !== null ? selected!.t0 + cursorT : src.at(-1)?.t ?? 0) : latestT;
    const recent = validPoints(src.filter((x) => x.t <= tEnd && x.t >= tEnd - 2));
    const k = convert(1, unit, 'm');
    return {
      passes, passesEvidence: 'derived', measuredPeriodS, predictedPeriodS,
      modelT0: passes[0] ?? (reviewing ? selected!.t0 : undefined),
      trailM: k === undefined ? undefined : recent.v.map((v) => v * k), trailEvidence: 'measured',
    };
  }, [station.version, selected, recording, cursorT, inputs]); // eslint-disable-line react-hooks/exhaustive-deps

  // The repeatability bench keeps earlier distances visible as ghost cards (measured readings, ruler references).
  const refVar = repeat ? conditionVars.find((v) => v.quantity === 'length' && v.source.kind === 'manual') : undefined;
  const comparison = useMemo(() => (refVar ? trials.filter((x) => x.state !== 'recording' && x.conditions[refVar.id] !== undefined && (!reviewing || x.id !== selected!.id)).slice(-4).map((x) => ({
    id: x.id, label: t('result.trial', { n: x.index }), referenceMm: convert(x.conditions[refVar.id]!, refVar.unit, 'mm') ?? x.conditions[refVar.id]!,
    readingsMm: x.samples.flatMap((smp) => (typeof smp.value === 'number' && smp.quality.every((q) => q === 'ok') ? [convert(smp.value, smp.unit, 'mm') ?? smp.value] : [])),
  })) : undefined), [trials, refVar, reviewing, selected, t]);
  const sceneExtrasAll: SceneExtras = useMemo(() => (comparison?.length ? { ...sceneExtras, comparison } : sceneExtras), [sceneExtras, comparison]);
  const freshness = reviewing ? { state: 'replay' as const }
    : sv.status === 'receiving' ? { state: 'live' as const, ageS: sv.ageS ?? undefined }
      : sv.status === 'stale' || sv.status === 'ended' ? { state: 'paused' as const, ageS: sv.ageS ?? undefined }
        : sv.status === 'lost' ? { state: 'disconnected' as const, ageS: sv.ageS ?? undefined }
          : { state: 'idle' as const };
  const latest = latestNumeric(showing.samples);
  const remaining = Math.max(0, manifest.acquisition.durationS - elapsed);
  // Before any sample arrives the scene is a drawing of the apparatus, not data: it says so.
  const sceneSource = reviewing ? selected!.source : station.source ?? 'theoretical';
  const sceneEmpty = !reviewing && showing.samples.length === 0;

  const addNote = () => {
    if (!selected || !noteText.trim()) return;
    const note: Note = { id: `n-${Date.now()}`, text: noteText.trim(), author: 'group', createdAt: new Date().toISOString(), ...(noteRange ? { t0: noteRange[0], t1: noteRange[1] } : {}) };
    setTrials((ts) => ts.map((x) => (x.id === selected.id ? { ...x, notes: [...x.notes, note] } : x)));
    setNoteText('');
    setNoteRange(null);
  };
  const deleteNote = (tid: string, nid: string) => setTrials((ts) => ts.map((x) => (x.id === tid ? { ...x, notes: x.notes.filter((n) => n.id !== nid) } : x)));

  const save = async () => {
    setSaving(true);
    setSaveError('');
    const savedIds = new Set(saved.flatMap((s) => s.trialIds));
    const unsaved = trials.filter((x) => x.state !== 'recording' && !savedIds.has(x.id));
    try {
      const refs = await saveInvestigation({ sessionId: `${sessionId}-${saved.length + 1}`, manifest, report, trials: unsaved, explanation });
      setSaved((s) => [...s, ...refs]);
      setUrgent(t('conclude.saved'));
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally { setSaving(false); }
  };
  const startOver = () => {
    const savedIds = new Set(saved.flatMap((s) => s.trialIds));
    const losing = trials.some((x) => !savedIds.has(x.id));
    if (losing && !window.confirm(t('resume.confirm'))) return;
    clearSession(manifest.id);
    setTrials([]); setPrediction(null); setSkipped(false); setExplanation(''); setSaved([]); setSelectedId(null);
    setInputs({}); setSessionId(newSessionId()); setResumed(false); setView('experiment');
  };

  // ---- Shared pieces ------------------------------------------------------------------------------
  const condText = (tr: LabTrial) => conditionVars.map((v) => { const sym = symbolFor(v); return tr.conditions[v.id] !== undefined ? `${sym ? `${sym} = ` : ''}${formatNumber(tr.conditions[v.id]!)} ${v.unit}` : ''; }).filter(Boolean).join(', ');
  const resultText = (tr: LabTrial) => {
    if (repeat) {
      const r = tr.results.find((x) => x.ok);
      return r?.value !== undefined ? `${formatNumber(r.value, { maximumFractionDigits: 1 })} ${r.unit ?? ''}` : tr.state === 'interrupted' ? 'interrupted' : '–';
    }
    const r = tr.results.find((x) => x.nodeId === comparisonSpec(manifest).yNode) ?? tr.results.find((x) => x.ok);
    return r?.ok && r.value !== undefined ? `${formatNumber(r.value, { maximumSignificantDigits: 3 })} ${r.unit ?? ''}` : tr.state === 'interrupted' ? 'interrupted' : '–';
  };
  const lastTrial = trials.at(-1) ?? null;
  const resultTrial = reviewing ? selected : null;

  const recordButton = (
    <RecordButton t={t} innerRef={recordBtn} recording={!!recording} remaining={remaining} readings={station.capture.current?.length ?? 0}
      blocker={blocker?.text} onRecord={start} onStop={() => stop()} compact={compact} />
  );

  // With no source the picker itself is on screen (desktop rail) or one tap away (phone action), so the line
  // offers no second "choose" link; once connected it offers Change.
  const sourceAction = sv.status === 'none' || sv.status === 'failed' ? undefined
    : !rehearsalOnly && !recording ? <button type="button" className="lab-linkbtn" onClick={() => (compact ? setSheet('source') : setSourceOpen((o) => !o))} aria-expanded={compact ? undefined : sourceOpen}>{t('source.change')}</button> : undefined;

  const sourceLine = (
    <SourceLine view={sv} rateHz={station.rateHz} value={reviewing ? undefined : latest} unit={unit} compact={compact} action={reviewing ? undefined : sourceAction}
      review={reviewing ? { source: selected!.source, label: '' } : undefined} />
  );

  const picker = (prefix: string) => <SourcePicker manifest={manifest} report={report} station={station} onConnect={(c, extra) => void connectTo(c, extra)} only={rehearsalOnly ? ['rehearsal', 'sandbox'] : undefined} idPrefix={prefix} />;

  const predictStep = prompt ? (
    <section className="lab-step" aria-labelledby="lab-step-predict" data-done={!needsPrediction || undefined}>
      <h2 id="lab-step-predict" className="lab-step-h">{t('step.predict')}</h2>
      <PredictStep prompt={prompt} prediction={prediction} skipped={skipped} locked={trials.length > 0 || !!recording} compact={compact}
        onCommit={(p) => { setPrediction(p); setSkipped(false); }} onChange={() => { setPrediction(null); setSkipped(false); }} onSkip={() => setSkipped(true)} />
    </section>
  ) : null;

  const trialStep = (
    <section className="lab-step" aria-labelledby="lab-step-trial">
      <h2 id="lab-step-trial" className="lab-step-h">{t('step.trial', { n: trials.length + (recording ? 0 : 1) || 1 })}</h2>
      <TrialFields manifest={manifest} vars={conditionVars} inputs={inputs} setInput={(id, v) => setInputs((c) => ({ ...c, [id]: v }))} disabled={!!recording} />
      {compact && optionalVars.length > 0 && (
        <button type="button" className="lab-linkbtn" onClick={() => setSheet('values')}>{t('trial.moreValues')}</button>
      )}
      {!compact && optionalVars.length > 0 && (
        <details className="lab-more">
          <summary>{t('trial.moreValues')}</summary>
          <TrialFields manifest={manifest} vars={optionalVars} inputs={inputs} setInput={(id, v) => setInputs((c) => ({ ...c, [id]: v }))} disabled={!!recording} optional />
        </details>
      )}
      {manifest.apparatus.setup.length > 0 && (
        <details className="lab-more">
          <summary>{t('trial.setup')}</summary>
          <ol className="lab-setup">
            {manifest.apparatus.setup.map((s) => <li key={s.id}>{s.text}{s.check ? <span className="lab-muted"> {s.check}</span> : null}</li>)}
          </ol>
          {!draft && <Link className="lab-linkbtn" to={`/setup/${manifest.id}`}>{t('trial.printSetup')}</Link>}
        </details>
      )}
    </section>
  );

  const resultCard = resultTrial ? (
    <section className="lab-step lab-result" aria-labelledby="lab-res-h">
      <h2 id="lab-res-h" className="lab-step-h">{t('result.trial', { n: resultTrial.index })} <span className="lab-muted">{condText(resultTrial)}</span></h2>
      {resultTrial.state === 'interrupted' && <p className="lab-warn">{t('record.interrupted')}</p>}
      <div className="lab-result-evidence"><EvidenceTag kind="derived" /></div>
      <ul className="lab-results">
        {(resultTrial.results.some((r) => r.ok) ? resultTrial.results.filter((r) => r.ok) : resultTrial.results.slice(0, 1)).slice(0, 3).map((r) => (
          <li key={r.nodeId} data-ok={r.ok} className="tnum">{r.text}</li>
        ))}
        {resultTrial.results.length === 0 && <li data-ok="false">{t('result.none')}</li>}
      </ul>
      {resultTrial.model && <p className="lab-model tnum">{t('result.theory', { value: `${formatNumber(resultTrial.model.value, { maximumFractionDigits: 3 })} ${resultTrial.model.unit}` })} {resultTrial.model.verdict}</p>}
      <div className="lab-note">
        <label htmlFor="lab-note-in" className="lab-field-label">
          {noteRange ? t('result.noteFor', { a: formatNumber(noteRange[0], { maximumFractionDigits: 1 }), b: formatNumber(noteRange[1], { maximumFractionDigits: 1 }) }) : t('result.note')}
        </label>
        <div className="lab-field-row">
          <input id="lab-note-in" type="text" value={noteText} onChange={(e) => setNoteText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addNote(); }} />
          <button type="button" className="lab-btn" disabled={!noteText.trim()} onClick={addNote}>{t('result.addNote')}</button>
        </div>
      </div>
      {!compact && view !== 'result' && (
        <div className="lab-result-actions-row">
          <Button variant="primary" onClick={newTrial}>{t('result.new')}</Button>
          <Button variant="secondary" onClick={() => setView('result')}>{t('result.finish')}</Button>
        </div>
      )}
    </section>
  ) : null;

  const trialsStep = trials.length > 0 ? (
    <section className="lab-step" aria-labelledby="lab-step-trials">
      <h2 id="lab-step-trials" className="lab-step-h">{t('step.results')}</h2>
      <TrialList trials={trials} selectedId={reviewing ? selectedId : null} onSelect={(id) => { setSelectedId(id); setView('experiment'); }} condition={condText} resultOf={resultText} />
    </section>
  ) : null;

  const sceneSummary = sceneDescription(t, sv, latest, unit, sceneExtras, reviewing ? selected!.index : null, formatNumber);
  const scene = (
    <SceneBlock compact={compact}
      dock={!compact ? recordButton : undefined}>
      <SceneStage manifest={manifest} inputs={sceneInputs} extras={sceneExtrasAll} source={sceneSource} latest={latest} unit={unit} reducedMotion={reducedMotion} chrome
        freshness={freshness} highlight={highlight} label={t('scene.label', { title: manifest.title })} summary={sceneSummary} empty={sceneEmpty} />
    </SceneBlock>
  );

  const livePlot = (
    <TracePlot
      title={recording ? t('graph.recording') : reviewing ? t('graph.trial', { n: selected!.index }) : t('graph.live')}
      traces={plotTraces}
      xLabel={reviewing || recording ? t('graph.time') : t('graph.timeFromNow')}
      yLabel={`${traceLabel} (${unit})`}
      live={!reviewing}
      height={compact ? 180 : 170}
      onCursor={reviewing ? setCursorT : undefined}
      onSelect={reviewing ? (a, b) => setNoteRange([Math.max(0, a), b]) : undefined}
    />
  );

  const investigate = (
    <Investigate manifest={manifest} report={report} trials={trials} focus={selected ?? lastTrial} locked={!!recording} onSelectSymbol={setHighlight}
      onPick={(x) => { if (lengthVar) { setInputs((c) => ({ ...c, [lengthVar.id]: String(x) })); setView('experiment'); setSelectedId(null); } }}>
      {compact && !reviewing ? livePlot : null}
    </Investigate>
  );

  const conclude = (
    <Conclude manifest={manifest} trials={trials} prediction={prediction} explanation={explanation} setExplanation={setExplanation}
      saved={saved} saving={saving} saveError={saveError} onSave={() => void save()} onStartOver={startOver} station={station.profile} onDeleteNote={deleteNote} />
  );

  const demoControls: DemoControls = {
    ready: () => station.choice !== null && isFresh(station.view),
    predict: () => {
      if (!prompt) return;
      const pick = prompt.choices?.find((c) => c.includes('1.4')) ?? prompt.choices?.[0] ?? '';
      setPrediction({ kind: prompt.kind, value: pick, unit: prompt.unit, committedAt: new Date().toISOString() });
    },
    setLength: (m) => { if (lengthVar) setInputs((c) => ({ ...c, [lengthVar.id]: String(convert(m, 'm', lengthVar.unit) ?? m) })); },
    record: () => start(),
    stop: () => stop(),
    newTrial: () => newTrial(),
    showCompare: () => setView('graph'),
  };

  const tabs = [
    { value: 'experiment' as const, label: t('view.experiment') },
    { value: 'graph' as const, label: `${t('view.graph')}${trials.length ? ` (${trials.length})` : ''}` },
    { value: 'result' as const, label: t('view.result') },
  ];
  const tabsEl = <Tabs id="lab-view" label={t('view.label')} tabs={tabs} value={view} onChange={setView} stretch={compact} size={compact ? 'md' : 'sm'} />;
  const reviewBar = reviewing ? (
    <div className="lab-reviewbar">
      <span>{t('result.reviewing', { n: selected!.index })}</span>
      <button type="button" className="lab-linkbtn" onClick={() => setSelectedId(null)}>{t('result.backLive')}</button>
    </div>
  ) : null;

  const banners = (
    <>
      {draft && <p className="lab-banner">{t('draft')}</p>}
      {demo && <DemoRunner controls={demoControls} />}
      {resumed && !recording && (
        <p className="lab-banner lab-banner-quiet">
          {t('resume.resumed')} <button type="button" className="lab-linkbtn" onClick={startOver}>{t('resume.startOver')}</button>
          <button type="button" className="lab-linkbtn" aria-label={t('dismiss')} onClick={() => setResumed(false)}>×</button>
        </p>
      )}
    </>
  );

  const announcer = (
    <Announcer
      urgent={urgent || (sv.status === 'lost' ? t('status.disconnected') : '')}
      routine={recording ? `${t('record.readings', { n: station.capture.current?.length ?? 0 })}, ${t('record.left', { s: Math.round(remaining) })}` : ''}
    />
  );

  // ---- Phone composition --------------------------------------------------------------------------
  if (compact) {
    const action = mobileAction();
    return (
      <div className="lab lab-m" data-recording={!!recording || undefined}>
        <header className="lab-m-head">
          <h1 className="lab-m-title">{manifest.title}</h1>
        </header>
        {banners}
        <div className="lab-m-scene">{scene}</div>
        {sv.status !== 'none' && <div className="lab-m-status">{sourceLine}</div>}
        <div className="lab-m-tabs">{tabsEl}</div>
        <TabPanel tabs="lab-view" value="experiment" active={view === 'experiment'} className="lab-m-panel">
          {reviewBar}
          {resultCard}
          {predictStep}
          {trialStep}
          {trialsStep}
        </TabPanel>
        <TabPanel tabs="lab-view" value="graph" active={view === 'graph'} className="lab-m-panel">
          {reviewBar}
          {investigate}
        </TabPanel>
        <TabPanel tabs="lab-view" value="result" active={view === 'result'} className="lab-m-panel">{conclude}</TabPanel>
        {action && (
          <div className="lab-m-action">
            {action.secondary}
            {action.primary}
          </div>
        )}
        <Sheet open={sheet === 'source'} onClose={() => setSheet(null)} title={t('source.choose')}>{picker('src-sheet')}</Sheet>
        <Sheet open={sheet === 'values'} onClose={() => setSheet(null)} title={t('trial.moreValues')}>
          <TrialFields manifest={manifest} vars={optionalVars} inputs={inputs} setInput={(id, v) => setInputs((c) => ({ ...c, [id]: v }))} disabled={!!recording} optional />
        </Sheet>
        {announcer}
      </div>
    );
  }

  function mobileAction(): { primary: JSX.Element; secondary?: JSX.Element } | null {
    if (recording) return { primary: recordButton };
    if (view === 'result') return null;
    if (reviewing && selected?.id === lastTrial?.id) {
      return {
        primary: <Button variant="primary" onClick={newTrial}>{t('result.new')}</Button>,
        secondary: <Button variant="secondary" onClick={() => setView('result')}>{t('result.finish')}</Button>,
      };
    }
    if (blocker?.key === 'source') return { primary: <Button variant="primary" onClick={() => setSheet('source')}>{t('source.choose')}</Button> };
    if (blocker?.key === 'predict' || blocker?.key === 'enter') {
      return {
        primary: <Button variant="primary" onClick={() => {
          setView('experiment');
          requestAnimationFrame(() => {
            const el = blocker.key === 'predict' ? document.querySelector<HTMLElement>('.lab-choice, .lab-predict input, .lab-predict textarea') : document.getElementById(`lab-in-${missingConditions[0]?.id}`);
            el?.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
            el?.focus({ preventScroll: true });
          });
        }}>{blocker.key === 'predict' ? t('predict.commit') : t('record.why.enter', { what: shortLabel(missingConditions[0]!) })}</Button>,
      };
    }
    return { primary: recordButton };
  }

  // ---- Desktop and tablet composition -----------------------------------------------------------
  return (
    <div className="lab lab-d" data-recording={!!recording || undefined}>
      <header className="lab-head">
        <div className="lab-head-text">
          <h1>{manifest.title}</h1>
          <p className="lab-head-q">{manifest.learning.question}</p>
        </div>
        {sv.status !== 'none' && <div className="lab-head-source">{sourceLine}</div>}
      </header>
      {banners}
      <div className="lab-body">
        <main className="lab-stage" aria-label={manifest.title}>
          <div className="lab-stage-bar">{tabsEl}{view !== 'result' && reviewBar}</div>
          <TabPanel tabs="lab-view" value="experiment" active={view === 'experiment'} className="lab-panel-exp">
            {scene}
            {livePlot}
            {reviewing && <p className="lab-hint">{t('result.dragHint')}</p>}
          </TabPanel>
          <TabPanel tabs="lab-view" value="graph" active={view === 'graph'} className="lab-panel">{investigate}</TabPanel>
          <TabPanel tabs="lab-view" value="result" active={view === 'result'} className="lab-panel">{conclude}</TabPanel>
        </main>
        <aside className="lab-rail" aria-label={t('steps')}>
          {(sourceOpen || sv.status === 'none' || sv.status === 'failed') && (
            <section className="lab-step" aria-labelledby="lab-step-source">
              <h2 id="lab-step-source" className="lab-step-h">{t('step.source')}</h2>
              {picker('src')}
            </section>
          )}
          {resultCard}
          {predictStep}
          {trialStep}
          {trialsStep}
        </aside>
      </div>
      {announcer}
    </div>
  );
}

function shortLabel(v: Variable) {
  return v.label.split('(')[0]!.trim().toLowerCase();
}
/** A one-letter symbol named in the label ("Pendulum length L (...)"), else none: the value and unit speak for themselves. */
function symbolFor(v: Variable): string {
  const m = /(?:^|\s)([A-Za-z])\s*(?:\(|$)/.exec(v.label);
  return m?.[1] ?? '';
}

function RecordButton({ t, innerRef, recording, remaining, readings, blocker, onRecord, onStop, compact }: {
  t: T; innerRef: React.RefObject<HTMLButtonElement>; recording: boolean; remaining: number; readings: number; blocker?: string;
  onRecord(): void; onStop(): void; compact: boolean;
}) {
  return (
    <div className="lab-record" data-on={recording || undefined}>
      <button id="lab-record" ref={innerRef} type="button" className="lab-record-btn" data-on={recording || undefined}
        aria-disabled={!recording && !!blocker} aria-describedby="lab-record-why" aria-keyshortcuts="Space"
        onClick={() => (recording ? onStop() : blocker ? undefined : onRecord())}>
        <span className="lab-record-dot" aria-hidden="true" />
        {recording ? t('record.stop') : t('record.record')}
        {recording && <span className="lab-record-time tnum">{t('record.left', { s: Math.ceil(remaining) })}</span>}
      </button>
      <p id="lab-record-why" className="lab-record-why tnum">
        {recording ? t('record.readings', { n: readings }) : blocker ?? ''}
      </p>
    </div>
  );
}

function SceneBlock({ children, dock, compact }: { children: React.ReactNode; dock?: React.ReactNode; compact: boolean }) {
  return (
    <div className="lab-sceneblock" data-compact={compact || undefined}>
      <div className="lab-scene-area">{children}</div>
      {dock && <div className="lab-scene-dock">{dock}</div>}
    </div>
  );
}

/** A text alternative of the scene: what is shown, the latest reading with its source and age, analysis. */
function sceneDescription(t: T, sv: ReturnType<typeof useStation>['view'], latest: number | undefined, unit: string, extras: SceneExtras, reviewingIndex: number | null, fmt: (n: number, o?: Intl.NumberFormatOptions) => string): string {
  const parts: string[] = [];
  if (reviewingIndex !== null) parts.push(t('result.reviewing', { n: reviewingIndex }) + '.');
  else if (sv.status === 'none') parts.push(t('status.none') + '.');
  else if (latest !== undefined) parts.push(`${fmt(latest)} ${unit}${sv.status === 'receiving' ? '' : sv.ageS !== null ? `, ${t('readout.old', { age: `${Math.round(sv.ageS)} s` })}` : ''}.`);
  if (extras.passes?.length) parts.push(`Passes ${extras.passes.length}.`);
  if (extras.measuredPeriodS) parts.push(`Measured period ${fmt(extras.measuredPeriodS, { maximumFractionDigits: 3 })} s (derived).`);
  if (extras.predictedPeriodS) parts.push(`Theory ${fmt(extras.predictedPeriodS, { maximumFractionDigits: 3 })} s (predicted).`);
  return parts.join(' ');
}

