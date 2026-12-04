// Loading experiment manifests and building the labelled rehearsal values shown on the Equations page.
import { ExperimentManifest, type ModelSpec } from '@together/protocol';
import { parseManifest } from '@together/compiler';
import { prettyUnit } from '@together/units';
import type { Evidence, SymbolValue, SymbolValues } from './model';

const SOURCES = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

async function fetchJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return undefined;
    return await res.json();
  } catch {
    return undefined;
  }
}

function sourcePath(id: string): string | undefined {
  return Object.keys(SOURCES).find((p) => p.endsWith(`/${id}/experiment.yaml`));
}

/** Built library first (/library/<id>-<version>.json via the index), then the experiment source in the repo. */
export async function loadManifest(id: string): Promise<ExperimentManifest | undefined> {
  const index = await fetchJson('/library/index.json');
  const list = Array.isArray(index) ? index : (index as { entries?: unknown[] } | undefined)?.entries;
  const entry = Array.isArray(list) ? (list as Array<{ id?: string; version?: string }>).find((e) => e?.id === id) : undefined;
  if (entry?.version) {
    const raw = await fetchJson(`/library/${id}-${entry.version}.json`);
    const m = ExperimentManifest.safeParse((raw as { manifest?: unknown } | undefined)?.manifest ?? raw);
    if (m.success) return m.data;
  }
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

/** "var:length" -> "Manual ruler entry: Pendulum length L ..." etc. */
export function describeRef(m: ExperimentManifest, ref: string | undefined): string {
  if (!ref) return 'Model constant';
  const [kind, id] = ref.split(':') as [string, string];
  if (kind === 'var') {
    const v = m.variables.find((x) => x.id === id);
    if (!v) return ref;
    const s = v.source;
    if (s.kind === 'channel') return `Channel ${s.capability}`;
    if (s.kind === 'manual') return `Manual ${s.instrument} entry${s.resolution ? ` (resolution ${s.resolution} ${prettyUnit(v.unit)})` : ''}`;
    if (s.kind === 'derived') return describeRef(m, `node:${s.node}`);
    if (s.kind === 'model') return `Model ${s.model}`;
    return `Trial condition: ${v.label}`;
  }
  if (kind === 'node') {
    const n = m.analysis.find((x) => x.id === id);
    return n ? `Analysis: ${n.label ?? n.id} (${n.op})` : ref;
  }
  if (kind === 'model') return `Model ${id}`;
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

export const REHEARSAL_LABEL = 'Rehearsal';

/** Values for a model: the rehearsal set where one exists, model constants otherwise. Missing inputs stay missing. */
export function rehearsalValues(m: ExperimentManifest, model: ModelSpec): SymbolValues {
  const set = REHEARSAL[`${m.id}/${model.id}`] ?? {};
  const out: SymbolValues = {};
  for (const [name, s] of Object.entries(model.symbols)) {
    const r = set[name];
    if (r) out[name] = toValue(m, r, r.ref ?? s.from);
    else if (s.value !== undefined) out[name] = { value: s.value, unit: s.unit, evidence: 'predicted', source: 'Model constant' };
  }
  const outR = set[model.output.symbol];
  if (outR) out[model.output.symbol] = toValue(m, outR, outR.ref);
  return out;
}

function toValue(m: ExperimentManifest, r: RehearsalValue, ref: string | undefined): SymbolValue {
  const where = r.note ?? describeRef(m, ref);
  return { value: r.value, unit: r.unit, evidence: r.evidence, source: `${REHEARSAL_LABEL} · ${where}` };
}
