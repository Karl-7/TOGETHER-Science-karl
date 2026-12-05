// Typed, defensive access to sibling modules. They are loaded dynamically and looked up by name, so a
// module that fails to load or lacks an export degrades to "unavailable" instead of breaking Studio.
import type {
  CompileReport,
  CompilerDiagnostic,
  ExperimentManifest,
  ModuleDescriptor,
  StationProfile,
} from '@together/protocol';

import * as stateNs from '../state';
import { MODULE_REGISTRY } from '../../../../packages/authoring/src/registry';

type MaybePromise<T> = T | Promise<T>;

interface CompilerApi {
  parseManifest(input: unknown): { manifest?: ExperimentManifest; diagnostics: CompilerDiagnostic[] };
  compile(m: ExperimentManifest, ctx: { station?: StationProfile; registry: ModuleDescriptor[] }): MaybePromise<CompileReport>;
  hashManifest(m: ExperimentManifest): MaybePromise<string>;
  checkExpressionDimensions(expr: string, symbolUnits: Record<string, string>): { unit?: string; issues: { message: string }[] };
}

interface LibraryApi {
  forkManifest(m: ExperimentManifest, author: string): MaybePromise<ExperimentManifest>;
  diffManifests(a: ExperimentManifest, b: ExperimentManifest): unknown;
  packExperiment(files: Record<string, string | Uint8Array>): MaybePromise<{ archive: Uint8Array; hash: string }>;
  unpackExperiment(bytes: Uint8Array): MaybePromise<{ manifest?: ExperimentManifest; diagnostics?: CompilerDiagnostic[] }>;
}

export interface OperatorInfo {
  id: string;
  label: string;
  description?: string;
  inputs: string[];
  /** zod-like params schema, if the operator declares one. */
  params?: unknown;
}

interface UnitsApi {
  parseUnit(u: string): { dim: Record<string, number>; scale: number; offset: number };
  sameDimension(a: string, b: string): boolean;
  kindDimension(kind: string): Record<string, number>;
  dimensionOf(u: string): Record<string, number>;
}

function pick<T>(ns: unknown, names: (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  const rec = ns as Record<string, unknown>;
  for (const n of names) {
    if (typeof rec[n as string] === 'function') (out as Record<string, unknown>)[n as string] = rec[n as string];
  }
  return out;
}

export const compiler: Partial<CompilerApi> = {};
export const library: Partial<LibraryApi> = {};
export const units: Partial<UnitsApi> = {};
let operatorsNs: unknown = {};
let sceneNs: unknown = {};

const settle = <T>(p: Promise<T>) => p.catch((e: unknown) => {
  console.warn('Studio: a module could not be loaded', e);
  return {};
});

/** Resolves once every sibling module has loaded or failed; Studio re-checks the draft then. */
export const siblingsReady: Promise<void> = Promise.all([
  settle(import('@together/compiler')).then((ns) => Object.assign(compiler, pick<CompilerApi>(ns, ['parseManifest', 'compile', 'hashManifest', 'checkExpressionDimensions']))),
  settle(import('@together/library')).then((ns) => Object.assign(library, pick<LibraryApi>(ns, ['forkManifest', 'diffManifests', 'packExperiment', 'unpackExperiment']))),
  settle(import('@together/units')).then((ns) => Object.assign(units, pick<UnitsApi>(ns, ['parseUnit', 'sameDimension', 'kindDimension', 'dimensionOf']))),
  settle(import('@together/operators')).then((ns) => void (operatorsNs = ns)),
  settle(import('@together/scene')).then((ns) => void (sceneNs = ns)),
]).then(() => undefined);

/** Normalizes whatever shape OPERATORS has into a list the node editor can render. */
export function listOperators(): OperatorInfo[] {
  const raw = (operatorsNs as Record<string, unknown>).OPERATORS;
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw as Record<string, Record<string, unknown>>).map(([id, def]) => {
    const inputsRaw = def.inputs;
    let inputs: string[] = [];
    if (Array.isArray(inputsRaw)) inputs = inputsRaw.map((i) => (typeof i === 'string' ? i : String((i as { name?: string }).name ?? ''))).filter(Boolean);
    else if (inputsRaw && typeof inputsRaw === 'object') inputs = Object.keys(inputsRaw);
    return {
      id,
      label: typeof def.label === 'string' ? def.label : id.replace(/_/g, ' '),
      description: typeof def.description === 'string' ? def.description : undefined,
      inputs: inputs.length ? inputs : ['signal'],
      params: def.params ?? def.paramsSchema,
    };
  });
}

/** Module descriptors: the same generated registry the server-side compile uses (registry/modules). */
export const REGISTRY: ModuleDescriptor[] = MODULE_REGISTRY;

/** Optional exports of the shared stores, looked up by name (e.g. a library installer). */
export function findStateExport<T>(name: string): T | undefined {
  return (stateNs as Record<string, unknown>)[name] as T | undefined;
}

/** Scene template ids from the scene package, or the agreed set while it is not loaded. */
export function sceneTemplateIds(): string[] {
  const raw = (sceneNs as Record<string, unknown>).SCENE_TEMPLATES;
  if (Array.isArray(raw)) return raw.map((t) => (typeof t === 'string' ? t : String((t as { id?: string }).id))).filter(Boolean);
  if (raw && typeof raw === 'object') return Object.keys(raw);
  return ['tof-lattice', 'pendulum', 'linear-track', 'sensor-bench'];
}

export interface SceneTargetInfo {
  id: string;
  label: string;
  unit: string;
  allowedEvidence?: string[];
}

/** Bindable targets of a scene template, when the scene package is loaded. */
export function sceneTargets(scene: string): SceneTargetInfo[] {
  const get = (sceneNs as { getTemplate?: (id: string) => { targets?: unknown[] } | undefined }).getTemplate;
  try {
    const list = get?.(scene)?.targets ?? [];
    return list.flatMap((x) => {
      const t = x as Partial<SceneTargetInfo>;
      return typeof t.id === 'string' ? [{ id: t.id, label: String(t.label ?? t.id), unit: String(t.unit ?? ''), allowedEvidence: t.allowedEvidence }] : [];
    });
  } catch {
    return [];
  }
}

export interface ChannelChoice {
  id: string;
  label: string;
  kind: string;
  unit: string;
  shape: string;
  rateHz?: number;
  evidence: string;
  module: string;
}

/** Channels the connected station has; without a station, the channels in the registry. */
export function availableChannels(station: StationProfile | undefined, registry: ModuleDescriptor[]): { from: 'station' | 'registry'; channels: ChannelChoice[] } {
  if (station) {
    return { from: 'station', channels: station.channels.map((c) => ({ id: c.id, label: c.label, kind: c.quantity.kind, unit: c.quantity.unit, shape: c.shape, rateHz: c.rateHz, evidence: c.evidence, module: station.label })) };
  }
  const seen = new Set<string>();
  const channels: ChannelChoice[] = [];
  for (const m of registry)
    for (const c of m.channels) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      channels.push({ id: c.id, label: c.label, kind: c.quantity.kind, unit: c.quantity.unit, shape: c.shape, rateHz: c.rateHz, evidence: c.evidence, module: m.name });
    }
  return { from: 'registry', channels };
}
