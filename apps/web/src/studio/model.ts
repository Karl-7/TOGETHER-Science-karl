// Pure draft helpers: the blank experiment, the six authoring sections and which part of the
// manifest each one owns, where a diagnostic is shown, remedy patches and version bumps. No React here, so it is unit-tested.
import type { ExperimentManifest, QuantityKind, Remedy, Variable } from '@together/protocol';

export type Manifest = ExperimentManifest;

export function blankManifest(author = 'Teacher'): Manifest {
  const stamp = Date.now().toString(36);
  return {
    schema: 'together.experiment/0.1',
    id: `draft.untitled-${stamp}`,
    version: '0.1.0',
    title: 'Untitled experiment',
    summary: '',
    family: 'kinematics',
    learning: { question: '', objective: '', mode: 'guided', prerequisites: [], curriculum: [], misconceptions: [] },
    apparatus: { objects: [], requires: [], setup: [] },
    variables: [],
    acquisition: { trials: { conditions: [], repeats: 1 }, durationS: 10, missingData: 'flag' },
    analysis: [],
    models: [],
    visualization: { scene: 'sensor-bench', bindings: [], plots: [] },
    learner: { prompts: [], roles: ['operator', 'predictor', 'observer', 'analyst', 'explainer'], hints: [] },
    safety: { scope: '', supervision: 'teacher-present', stopConditions: [] },
    provenance: { authors: [author], license: 'CC-BY-4.0', createdWith: 'studio', changelog: [] },
    status: { validation: 'draft', hardwareTested: [], reviewedBy: [] },
  };
}

// ------------------------------------------------------------------------------------------------
// Sections, grouped by teaching intent. Each owns a slice of the manifest.
// ------------------------------------------------------------------------------------------------

export type SectionId = 'question' | 'apparatus' | 'procedure' | 'measurement' | 'analysis' | 'visualization';

export const SECTIONS: SectionId[] = ['question', 'apparatus', 'procedure', 'measurement', 'analysis', 'visualization'];

const ROLE_SECTION: Record<Variable['role'], SectionId> = {
  independent: 'procedure',
  controlled: 'procedure',
  dependent: 'measurement',
  observed: 'measurement',
};

export function sectionOfRole(role: Variable['role']): SectionId {
  return ROLE_SECTION[role];
}

/** The part of the manifest a section owns, as a plain object (used to compare and to accept). */
export function sectionSlice(m: Manifest, section: SectionId): unknown {
  const vars = (s: SectionId) => m.variables.filter((v) => ROLE_SECTION[v.role] === s);
  switch (section) {
    case 'question':
      return { title: m.title, summary: m.summary, family: m.family, learning: m.learning, learner: m.learner };
    case 'apparatus':
      return { apparatus: m.apparatus, safety: m.safety };
    case 'procedure':
      return { variables: vars('procedure'), trials: m.acquisition.trials, durationS: m.acquisition.durationS };
    case 'measurement':
      return { variables: vars('measurement'), minRateHz: m.acquisition.minRateHz, missingData: m.acquisition.missingData };
    case 'analysis':
      return { analysis: m.analysis, models: m.models };
    case 'visualization':
      return { visualization: m.visualization };
  }
}

export function changedSections(a: Manifest, b: Manifest): SectionId[] {
  return SECTIONS.filter((id) => JSON.stringify(sectionSlice(a, id)) !== JSON.stringify(sectionSlice(b, id)));
}

/** Copies one section from `from` into `into`; everything else in `into` is kept. */
export function acceptSection(into: Manifest, from: Manifest, section: SectionId): Manifest {
  const m = structuredClone(into);
  const src = structuredClone(from);
  const swapVars = (s: SectionId) => {
    m.variables = [...m.variables.filter((v) => ROLE_SECTION[v.role] !== s), ...src.variables.filter((v) => ROLE_SECTION[v.role] === s)];
  };
  switch (section) {
    case 'question':
      Object.assign(m, { title: src.title, summary: src.summary, family: src.family, learning: src.learning, learner: src.learner });
      break;
    case 'apparatus':
      m.apparatus = src.apparatus;
      m.safety = src.safety;
      break;
    case 'procedure':
      swapVars('procedure');
      m.acquisition = { ...m.acquisition, trials: src.acquisition.trials, durationS: src.acquisition.durationS };
      break;
    case 'measurement':
      swapVars('measurement');
      m.acquisition = { ...m.acquisition, minRateHz: src.acquisition.minRateHz, missingData: src.acquisition.missingData };
      break;
    case 'analysis':
      m.analysis = src.analysis;
      m.models = src.models;
      break;
    case 'visualization':
      m.visualization = src.visualization;
      break;
  }
  return m;
}

/** Maps a manifest JSON pointer (e.g. "/variables/2/unit") to the section that edits it. */
export function sectionOfPath(m: Manifest, path: string): SectionId | undefined {
  const [head, a] = path.split('/').filter(Boolean);
  if (!head) return undefined;
  if (head === 'variables') {
    const v = a !== undefined && /^\d+$/.test(a) ? m.variables[Number(a)] : undefined;
    return v ? ROLE_SECTION[v.role] : 'measurement';
  }
  if (head === 'apparatus' || head === 'safety') return 'apparatus';
  if (head === 'acquisition') return a === 'trials' || a === 'durationS' ? 'procedure' : 'measurement';
  if (head === 'analysis' || head === 'models') return 'analysis';
  if (head === 'visualization') return 'visualization';
  if (['title', 'summary', 'family', 'learning', 'learner', 'id'].includes(head)) return 'question';
  return undefined;
}

/**
 * Where a diagnostic is shown: the rendered field whose path matches exactly, else the deepest rendered
 * ancestor (a row or a parent field), else the first rendered descendant. Undefined: show it at the section top.
 */
export function placePath(diagPath: string, rendered: readonly string[]): string | undefined {
  if (rendered.includes(diagPath)) return diagPath;
  let best: string | undefined;
  for (const p of rendered) if (diagPath.startsWith(p + '/') && (!best || p.length > best.length)) best = p;
  if (best) return best;
  return diagPath ? rendered.find((p) => p.startsWith(diagPath + '/')) : undefined;
}

// ------------------------------------------------------------------------------------------------
// Units offered per quantity kind (the picker never offers a unit of another kind).
// ------------------------------------------------------------------------------------------------

export const UNIT_CHOICES: Record<QuantityKind, string[]> = {
  length: ['mm', 'cm', 'm'],
  time: ['s', 'ms', 'min'],
  frequency: ['Hz', 'kHz'],
  speed: ['m/s', 'cm/s', 'mm/s', 'km/h'],
  acceleration: ['m/s^2'],
  angle: ['deg', 'rad'],
  'angular-rate': ['deg/s', 'rad/s'],
  temperature: ['degC', 'K', 'degF'],
  'temperature-difference': ['K'],
  'relative-humidity': ['%RH'],
  concentration: ['ppm'],
  'acceleration-g': ['g'],
  'signal-level': ['1', 'dB'],
  count: ['1'],
  dimensionless: ['1'],
  mass: ['g', 'kg'],
  other: ['1'],
};

// ------------------------------------------------------------------------------------------------
// Remedies and versions
// ------------------------------------------------------------------------------------------------

type PatchOp = NonNullable<Remedy['patch']>[number];

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function decodePointer(path: string): string[] {
  if (!path.startsWith('/')) throw new Error(`Not a manifest path: ${path}`);
  const keys = path.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  for (const k of keys) if (FORBIDDEN_KEYS.has(k)) throw new Error(`Refused path ${path}`);
  return keys;
}

/** Applies a remedy patch (add / replace / remove, JSON-pointer paths) to a copy of the manifest. */
export function applyPatch<T>(doc: T, patch: PatchOp[]): T {
  const root = structuredClone(doc) as unknown as Record<string, unknown>;
  for (const op of patch) {
    const keys = decodePointer(op.path);
    const last = keys.pop();
    if (last === undefined) throw new Error('Cannot patch the whole experiment');
    let node: unknown = root;
    for (const k of keys) {
      const own = Object.prototype.hasOwnProperty.call(node, k);
      const next = own ? (node as Record<string, unknown>)[k] : undefined;
      if (next === undefined || next === null) {
        if (op.op === 'remove') throw new Error(`Nothing at ${op.path}`);
        (node as Record<string, unknown>)[k] = {};
      }
      node = (node as Record<string, unknown>)[k];
    }
    if (node === null || typeof node !== 'object') throw new Error(`Cannot patch inside a value at ${op.path}`);
    if (Array.isArray(node)) {
      const idx = last === '-' ? node.length : Number(last);
      if (!Number.isInteger(idx) || idx < 0 || idx > node.length) throw new Error(`Bad index in ${op.path}`);
      if (op.op === 'add') node.splice(idx, 0, structuredClone(op.value));
      else if (op.op === 'replace') node[idx] = structuredClone(op.value);
      else node.splice(idx, 1);
    } else {
      const obj = node as Record<string, unknown>;
      if (op.op === 'remove') delete obj[last];
      else obj[last] = structuredClone(op.value);
    }
  }
  return root as unknown as T;
}

export type Bump = 'patch' | 'minor' | 'major';

export function bumpVersion(v: string, bump: Bump): string {
  const [ma = 0, mi = 0, pa = 0] = v.split('.').map((n) => Number(n) || 0);
  if (bump === 'major') return `${ma + 1}.0.0`;
  if (bump === 'minor') return `${ma}.${mi + 1}.0`;
  return `${ma}.${mi}.${pa + 1}`;
}

/** Turns a title into the id tail used for new drafts, e.g. "Ramp speed" -> "ramp-speed". */
export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'untitled';
}
