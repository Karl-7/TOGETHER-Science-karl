// Pure draft helpers: the blank experiment, the eight authoring blocks and which part of the
// manifest each one owns, remedy patches and version bumps. No React here, so it is unit-tested.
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
// Blocks
// ------------------------------------------------------------------------------------------------

export type BlockId = 'question' | 'changes' | 'measure' | 'fixed' | 'collect' | 'interpret' | 'show' | 'repeat';

export const BLOCKS: { id: BlockId; title: string; hint: string }[] = [
  { id: 'question', title: 'Question', hint: '' },
  { id: 'changes', title: 'What changes', hint: '' },
  { id: 'measure', title: 'What we measure', hint: '' },
  { id: 'fixed', title: 'What stays fixed', hint: 'Controlled variables, apparatus, safety' },
  { id: 'collect', title: 'How we collect', hint: 'Recording time, sample rate' },
  { id: 'interpret', title: 'How we interpret', hint: 'Analysis steps, model' },
  { id: 'show', title: 'What we show', hint: 'Scene, plots, learner prompts' },
  { id: 'repeat', title: 'How we repeat', hint: 'Trial conditions, repeats' },
];

const ROLE_BLOCK: Record<Variable['role'], BlockId> = {
  independent: 'changes',
  dependent: 'measure',
  observed: 'measure',
  controlled: 'fixed',
};

export function blockOfRole(role: Variable['role']): BlockId {
  return ROLE_BLOCK[role];
}

/** The part of the manifest a block owns, as a plain object (used to compare and to accept). */
export function blockSlice(m: Manifest, block: BlockId): unknown {
  const vars = (b: BlockId) => m.variables.filter((v) => ROLE_BLOCK[v.role] === b);
  switch (block) {
    case 'question':
      return { title: m.title, summary: m.summary, family: m.family, learning: m.learning, prediction: m.learner.prediction };
    case 'changes':
      return { variables: vars('changes') };
    case 'measure':
      return { variables: vars('measure'), requires: m.apparatus.requires };
    case 'fixed':
      return { variables: vars('fixed'), objects: m.apparatus.objects, setup: m.apparatus.setup, safety: m.safety };
    case 'collect':
      return { durationS: m.acquisition.durationS, minRateHz: m.acquisition.minRateHz, missingData: m.acquisition.missingData };
    case 'interpret':
      return { analysis: m.analysis, models: m.models };
    case 'show':
      return { visualization: m.visualization, prompts: m.learner.prompts, hints: m.learner.hints, conclusion: m.learner.conclusion };
    case 'repeat':
      return { trials: m.acquisition.trials };
  }
}

export function changedBlocks(a: Manifest, b: Manifest): BlockId[] {
  return BLOCKS.map((x) => x.id).filter((id) => JSON.stringify(blockSlice(a, id)) !== JSON.stringify(blockSlice(b, id)));
}

/** Copies one block from `from` into `into`; everything else in `into` is kept. */
export function acceptBlock(into: Manifest, from: Manifest, block: BlockId): Manifest {
  const m = structuredClone(into);
  const src = structuredClone(from);
  const swapVars = (b: BlockId) => {
    m.variables = [...m.variables.filter((v) => ROLE_BLOCK[v.role] !== b), ...src.variables.filter((v) => ROLE_BLOCK[v.role] === b)];
  };
  switch (block) {
    case 'question':
      Object.assign(m, { title: src.title, summary: src.summary, family: src.family, learning: src.learning });
      m.learner.prediction = src.learner.prediction;
      break;
    case 'changes':
      swapVars('changes');
      break;
    case 'measure':
      swapVars('measure');
      m.apparatus.requires = src.apparatus.requires;
      break;
    case 'fixed':
      swapVars('fixed');
      m.apparatus.objects = src.apparatus.objects;
      m.apparatus.setup = src.apparatus.setup;
      m.safety = src.safety;
      break;
    case 'collect':
      m.acquisition = { ...m.acquisition, durationS: src.acquisition.durationS, minRateHz: src.acquisition.minRateHz, missingData: src.acquisition.missingData };
      break;
    case 'interpret':
      m.analysis = src.analysis;
      m.models = src.models;
      break;
    case 'show':
      m.visualization = src.visualization;
      m.learner = { ...m.learner, prompts: src.learner.prompts, hints: src.learner.hints, conclusion: src.learner.conclusion };
      break;
    case 'repeat':
      m.acquisition = { ...m.acquisition, trials: src.acquisition.trials };
      break;
  }
  return m;
}

/** Maps a manifest JSON pointer (e.g. "/variables/2/unit") to the block that edits it. */
export function blockOfPath(m: Manifest, path: string): BlockId | undefined {
  const parts = path.split('/').filter(Boolean);
  const [head, a, b] = parts;
  if (!head) return undefined;
  if (head === 'variables') {
    const v = a !== undefined ? m.variables[Number(a)] : undefined;
    return v ? ROLE_BLOCK[v.role] : 'measure';
  }
  if (head === 'apparatus') return a === 'requires' ? 'measure' : 'fixed';
  if (head === 'acquisition') return a === 'trials' ? 'repeat' : 'collect';
  if (head === 'analysis' || head === 'models') return 'interpret';
  if (head === 'visualization') return 'show';
  if (head === 'learner') return a === 'prediction' ? 'question' : 'show';
  if (head === 'safety') return 'fixed';
  if (['title', 'summary', 'family', 'learning', 'id'].includes(head)) return 'question';
  void b;
  return undefined;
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

function decodePointer(path: string): string[] {
  return path.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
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
      const next = (node as Record<string, unknown>)[k];
      if (next === undefined || next === null) {
        if (op.op === 'remove') throw new Error(`Nothing at ${op.path}`);
        (node as Record<string, unknown>)[k] = {};
      }
      node = (node as Record<string, unknown>)[k];
    }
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
