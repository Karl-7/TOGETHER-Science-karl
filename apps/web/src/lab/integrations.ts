// One place where the Lab reaches into sibling modules. Each lookup is by name and degrades gracefully, so
// the Lab keeps working while those modules are still being written.
import * as runtimeNs from '@together/runtime';
import * as compilerNs from '@together/compiler';
import * as sceneNs from '@together/scene';
import * as unitsNs from '@together/units';
import { parse as parseYaml } from 'yaml';
import type { CompileReport, ExperimentManifest, Sample, StationProfile } from '@together/protocol';
import { ExperimentManifest as ManifestSchema } from '@together/protocol';
import { evalExpression, simpleConvert } from './analysis';

type Bag = Record<string, unknown>;
type Fn = (...a: unknown[]) => unknown;
export const runtime = () => runtimeNs as unknown as Bag;
const compiler = () => compilerNs as unknown as Bag;
const scene = () => sceneNs as unknown as Bag;
const units = () => unitsNs as unknown as Bag;
const fn = (bag: Bag, name: string) => (typeof bag[name] === 'function' ? (bag[name] as Fn) : undefined);

// --- Manifests ------------------------------------------------------------------------------------

const YAML_FILES = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' });

export interface LoadedExperiment { manifest?: ExperimentManifest; problems: string[]; origin: string }

function parse(input: unknown, origin: string): LoadedExperiment {
  const parseManifest = fn(compiler(), 'parseManifest');
  if (parseManifest) {
    const r = parseManifest(input) as { manifest?: ExperimentManifest; diagnostics?: { severity: string; message: string }[] };
    const problems = (r.diagnostics ?? []).filter((d) => d.severity === 'error').map((d) => d.message);
    return { manifest: r.manifest, problems, origin };
  }
  const obj = typeof input === 'string' ? parseYaml(input) : input;
  const r = ManifestSchema.safeParse(obj);
  return r.success ? { manifest: r.data, problems: [], origin } : { problems: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`), origin };
}

export async function loadExperiment(id: string): Promise<LoadedExperiment> {
  try {
    const res = await fetch(`/library/${id}.json`, { cache: 'no-store' });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const body = (await res.json()) as Bag;
      return parse(body.manifest ?? body, 'library');
    }
  } catch { /* fall through to the source folder */ }
  const key = Object.keys(YAML_FILES).find((k) => k.endsWith(`/experiments/${id}/experiment.yaml`));
  if (key) return parse((await YAML_FILES[key]!()) as string, 'source');
  return { problems: [`No experiment called “${id}” was found.`], origin: 'none' };
}

/** A Studio draft saved in this browser: localStorage["together.draft.<id>"] = {manifest, savedAt}. */
export function loadDraft(id: string): LoadedExperiment {
  let raw: string | null = null;
  try { raw = localStorage.getItem(`together.draft.${id}`); } catch { /* storage unavailable */ }
  if (!raw) return { problems: [`No draft of “${id}” is saved in this browser.`], origin: 'draft' };
  try {
    const rec = JSON.parse(raw) as { manifest?: unknown };
    return rec.manifest ? parse(rec.manifest, 'draft') : { problems: ['The saved draft is empty.'], origin: 'draft' };
  } catch { return { problems: ['The saved draft could not be read.'], origin: 'draft' }; }
}

export function knownExperimentIds(): string[] {
  return Object.keys(YAML_FILES).map((k) => k.split('/').at(-2)!).filter((id) => !id.startsWith('_'));
}

// --- Compile report ------------------------------------------------------------------------------

export function compileFor(manifest: ExperimentManifest, station: StationProfile | null): CompileReport {
  const compile = fn(compiler(), 'compile');
  if (compile) {
    try {
      const registry = (runtime().REGISTRY ?? compiler().REGISTRY ?? {}) as unknown;
      return compile(manifest, { station: station ?? undefined, registry }) as CompileReport;
    } catch { /* fall back to the local check below */ }
  }
  const resolved: Record<string, string> = {};
  const diagnostics: CompileReport['diagnostics'] = [];
  manifest.apparatus.requires.forEach((req, i) => {
    const hit = req.accepts.find((a) => station?.channels.some((c) => c.id === a));
    if (hit) resolved[req.id] = hit;
    else if (station) diagnostics.push({ severity: 'error', code: 'CAPABILITY_MISSING', path: `/apparatus/requires/${i}`, message: `This station has no ${req.accepts.join(' or ')} channel (${req.why})`, remedies: [] });
    const ch = station?.channels.find((c) => c.id === hit);
    if (ch?.calibrationRequired) diagnostics.push({ severity: 'warning', code: 'CALIBRATION_REQUIRED', path: `/apparatus/requires/${i}`, message: `${ch.label} needs calibration`, remedies: [] });
  });
  return {
    manifestHash: 'local', stationConfigurationHash: station?.configurationHash, readiness: !station ? 'rehearsal-only' : diagnostics.some((d) => d.severity === 'error') ? 'missing-module' : 'ready',
    diagnostics, traces: [], resolvedChannels: resolved, plan: manifest.analysis.map((n) => n.id), compiledAt: new Date().toISOString(), compilerVersion: 'lab-local',
  };
}

// --- Analysis ------------------------------------------------------------------------------------

export function runtimeAnalysis(): Fn | undefined { return fn(runtime(), 'executeAnalysis'); }

// --- Models and units ----------------------------------------------------------------------------

export function convert(v: number, from: string, to: string): number | undefined {
  const c = fn(units(), 'convert');
  if (c) { try { return c(v, from, to) as number; } catch { return undefined; } }
  return simpleConvert(v, from, to);
}

export function evaluate(expr: string, symbols: Record<string, number>): number | undefined {
  const e = fn(compiler(), 'evaluateExpression');
  try {
    const r = e ? e(expr, symbols) : evalExpression(expr, symbols);
    const v = typeof r === 'number' ? r : (r as { value?: number })?.value;
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  } catch { return undefined; }
}

// --- Scene ---------------------------------------------------------------------------------------

export function sceneTemplate(id: string): unknown {
  const templates = scene().SCENE_TEMPLATES as Record<string, unknown> | unknown[] | undefined;
  if (!templates) return id;
  if (Array.isArray(templates)) return templates.find((t) => (t as Bag).id === id) ?? id;
  return templates[id] ?? id;
}

export function resolveSceneState(template: unknown, bindings: unknown, values: Record<string, unknown>, t?: number): unknown {
  const r = fn(scene(), 'resolveFrame');
  if (!r) return null;
  try { return r(template, bindings, values, t); } catch { return null; }
}

export function latestNumeric(samples: Sample[]): number | undefined {
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i]!;
    if (typeof s.value === 'number' && s.quality.every((q) => q === 'ok')) return s.value;
  }
  return undefined;
}
