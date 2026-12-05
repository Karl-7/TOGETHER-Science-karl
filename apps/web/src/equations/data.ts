// Loading experiment manifests and building the labelled rehearsal values shown on the Equations page.
import type { ExperimentManifest, ModelSpec } from '@together/protocol';
import { resolveManifest, type ManifestRef } from '../library/data/manifests';
import { parseManifest } from '@together/compiler';
import { prettyUnit } from '@together/units';
import type { Evidence, SymbolValue, SymbolValues } from './model';

const SOURCES = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

function sourcePath(id: string): string | undefined {
  return Object.keys(SOURCES).find((p) => p.endsWith(`/${id}/experiment.yaml`));
}

/** Through the app's one resolver (built, installed, forked and draft packages), else the experiment source in the repo. */
export async function loadManifest(ref: ManifestRef | string): Promise<ExperimentManifest | undefined> {
  const r = typeof ref === 'string' ? { id: ref } : ref;
  try {
    const got = await resolveManifest(r);
    if (got.ok) return got.manifest;
    if (got.error.code === 'hash-mismatch' || got.error.code === 'version-not-found') return undefined;
  } catch {
    /* fall through to the repo source */
  }
  const id = r.id;
  const path = sourcePath(id);
  if (!path) return undefined;
  const { manifest } = parseManifest(await SOURCES[path]!());
  return manifest;
}

/** Experiments in the repo that declare at least one model, for the picker. */
export async function listModelExperiments(): Promise<Array<{ id: string; title: string }>> {
  const out: Array<{ id: string; title: string }> = [];
  await Promise.all(
    Object.entries(SOURCES).map(async ([path, load]) => {
      if (path.includes('/_template/')) return;
      try {
        const { manifest } = parseManifest(await load());
        if (manifest && manifest.models.length) out.push({ id: manifest.id, title: manifest.title });
      } catch {
        /* unreadable source: skip */
      }
    }),
  );
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

type Lang = 'en' | 'sv';
const REF_TEXT = {
  en: { constant: 'Model constant', channel: 'Sensor channel', manual: (i: string) => `Entered by hand (${i})`, resolution: 'resolution', model: 'Model', condition: 'Trial condition', analysis: 'Analysis', rehearsal: 'Rehearsal' },
  sv: { constant: 'Modellkonstant', channel: 'Sensorkanal', manual: (i: string) => `Inmatat för hand (${i})`, resolution: 'upplösning', model: 'Modell', condition: 'Försöksvillkor', analysis: 'Analys', rehearsal: 'Övning' },
};

/** "var:length" -> "Entered by hand (ruler), resolution 0.001 m" etc.: where a symbol's number comes from. */
export function describeRef(m: ExperimentManifest, ref: string | undefined, lang: Lang = 'en'): string {
  const T = REF_TEXT[lang];
  if (!ref) return T.constant;
  const [kind, id] = ref.split(':') as [string, string];
  if (kind === 'var') {
    const v = m.variables.find((x) => x.id === id);
    if (!v) return ref;
    const s = v.source;
    if (s.kind === 'channel') return `${T.channel} ${s.capability}`;
    if (s.kind === 'manual') return `${T.manual(s.instrument)}${s.resolution ? `, ${T.resolution} ${lang === 'sv' ? String(s.resolution).replace('.', ',') : s.resolution} ${prettyUnit(v.unit)}` : ''}`;
    if (s.kind === 'derived') return describeRef(m, `node:${s.node}`, lang);
    if (s.kind === 'model') return `${T.model} ${s.model}`;
    return `${T.condition}: ${v.label}`;
  }
  if (kind === 'node') {
    const n = m.analysis.find((x) => x.id === id);
    return n ? `${T.analysis}: ${n.label ?? n.id}` : ref;
  }
  if (kind === 'model') return `${T.model} ${id}`;
  return ref;
}

// ---- Rehearsal set ----------------------------------------------------------------------------
// Typical classroom numbers for each hero model, for showing the page without an instrument. They are
// labelled "Rehearsal" everywhere they appear and are never presented as a live measurement.

interface RehearsalValue { value: number; unit: string; evidence: Evidence; ref?: string; note?: string }
type RehearsalSet = Record<string, RehearsalValue>;

const REHEARSAL: Record<string, RehearsalSet> = {
  'mechanics.pendulum-period/small_angle': {
    L: { value: 0.4, unit: 'm', evidence: 'measured' },
    T: { value: 1.274, unit: 's', evidence: 'derived', ref: 'node:period' },
  },
  'mechanics.hidden-length/length_from_period': {
    T: { value: 1.274, unit: 's', evidence: 'derived' },
    L: { value: 0.4, unit: 'm', evidence: 'measured', note: 'Ruler after the reveal' },
  },
  'computing.sampling-and-aliasing/pass_frequency': {
    L: { value: 0.4, unit: 'm', evidence: 'measured' },
  },
  'mechanics.tilt-angle/rise_from_angle': {
    s: { value: 1, unit: 'm', evidence: 'measured' },
    theta: { value: 14.6, unit: 'deg', evidence: 'measured' },
    h: { value: 0.255, unit: 'm', evidence: 'measured', ref: 'var:rise' },
  },
};

/** Values for a model: the rehearsal set where one exists, model constants otherwise. Missing inputs stay missing. */
export function rehearsalValues(m: ExperimentManifest, model: ModelSpec, lang: Lang = 'en'): SymbolValues {
  const set = REHEARSAL[`${m.id}/${model.id}`] ?? {};
  const out: SymbolValues = {};
  for (const [name, s] of Object.entries(model.symbols)) {
    const r = set[name];
    if (r) out[name] = toValue(m, r, r.ref ?? s.from, lang);
    else if (s.value !== undefined) out[name] = { value: s.value, unit: s.unit, evidence: 'predicted', source: REF_TEXT[lang].constant };
  }
  const outR = set[model.output.symbol];
  if (outR) out[model.output.symbol] = toValue(m, outR, outR.ref, lang);
  return out;
}

function toValue(m: ExperimentManifest, r: RehearsalValue, ref: string | undefined, lang: Lang): SymbolValue {
  const where = r.note ?? describeRef(m, ref, lang);
  return { value: r.value, unit: r.unit, evidence: r.evidence, source: `${REF_TEXT[lang].rehearsal} · ${where}` };
}
