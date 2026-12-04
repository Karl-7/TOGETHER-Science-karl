/**
 * Semantic manifest diff. Changes are grouped by what they mean for a classroom: rewording is
 * "content"; anything that changes what is measured, how it is analysed or what hardware is
 * needed invalidates compatibility claims (hardware-tested badges, readiness on a station).
 */
import type { ExperimentManifest } from '@together/protocol';
import type { BumpLevel } from './lineage.js';

export type ChangeScope = 'content' | 'protocol' | 'analysis' | 'visual' | 'apparatus';
export const COMPATIBILITY_SCOPES: readonly ChangeScope[] = ['protocol', 'analysis', 'apparatus'];

export interface SemanticChange {
  /** Pointer-like path; items of id-keyed lists are addressed by id, e.g. "/analysis/smooth/params/window". */
  path: string;
  op: 'added' | 'removed' | 'changed' | 'reordered';
  scope: ChangeScope;
  before?: unknown;
  after?: unknown;
  summary: string;
}

export interface ManifestDiff {
  changes: SemanticChange[];
  scopes: ChangeScope[];
  /** True when a protocol, analysis or apparatus change means earlier compatibility evidence no longer applies. */
  invalidatesCompatibility: boolean;
  /** Smallest version bump that honestly describes the change, or null if nothing changed. */
  suggestedBump: BumpLevel | null;
}

const SCOPE_ORDER: ChangeScope[] = ['protocol', 'analysis', 'apparatus', 'visual', 'content'];
/** Lists where order carries meaning (setup steps are done in order; plots are shown in order). The analysis graph is not one. */
const ORDERED_LISTS = new Set(['apparatus/setup', 'visualization/plots']);

/** Which scope a change at `segs` belongs to; null for identity and evidence fields that are not authored content. */
export function classifyChange(segs: readonly string[]): ChangeScope | null {
  const [top, a, b, c] = segs;
  switch (top) {
    case 'id': case 'version': case 'schema': case 'provenance': case 'status':
      return null;
    case 'acquisition':
      return 'protocol';
    case 'visualization':
      return 'visual';
    case 'variables':
      return b === 'label' || b === 'description' ? 'content' : 'protocol';
    case 'analysis':
      return b === 'label' ? 'content' : 'analysis';
    case 'models':
      return b === 'label' || b === 'assumptions' || b === 'validity' ? 'content' : 'analysis';
    case 'apparatus':
      if (a === 'setup') return c === 'text' ? 'content' : 'protocol';
      return 'apparatus';
    default:
      return 'content';
  }
}

type Json = unknown;
const isObject = (x: Json): x is Record<string, Json> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isEmpty = (x: Json): boolean =>
  x === undefined || (Array.isArray(x) && x.length === 0) || (isObject(x) && Object.keys(x).length === 0);

function deepEqual(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (isEmpty(a) && isEmpty(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (isObject(a) && isObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (!deepEqual(a[k], b[k])) return false;
    return true;
  }
  return false;
}

/** Lists whose items carry unique string ids are compared item by item. */
function idKeyed(list: Json[]): list is Record<string, Json>[] {
  const ids = new Set<string>();
  for (const item of list) {
    if (!isObject(item) || typeof item.id !== 'string' || ids.has(item.id)) return false;
    ids.add(item.id);
  }
  return true;
}

const short = (v: Json): string => {
  const s = JSON.stringify(v) ?? 'nothing';
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
};

export function diffManifests(a: ExperimentManifest, b: ExperimentManifest): ManifestDiff {
  const changes: SemanticChange[] = [];

  const push = (segs: string[], op: SemanticChange['op'], before: Json, after: Json) => {
    const scope = classifyChange(segs);
    if (!scope) return;
    const path = '/' + segs.join('/');
    const summary =
      op === 'added' ? `Added ${path}` :
      op === 'removed' ? `Removed ${path}` :
      op === 'reordered' ? `Reordered ${path}` :
      `Changed ${path}: ${short(before)} -> ${short(after)}`;
    changes.push({ path, op, scope, ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}), summary });
  };

  const walk = (x: Json, y: Json, segs: string[]) => {
    if (deepEqual(x, y)) return;
    if (isEmpty(x)) return push(segs, 'added', undefined, y);
    if (isEmpty(y)) return push(segs, 'removed', x, undefined);
    if (isObject(x) && isObject(y)) {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], [...segs, k]);
      return;
    }
    if (Array.isArray(x) && Array.isArray(y) && idKeyed(x) && idKeyed(y)) {
      const xm = new Map(x.map((item) => [item.id as string, item]));
      const ym = new Map(y.map((item) => [item.id as string, item]));
      for (const [id, item] of xm) if (!ym.has(id)) push([...segs, id], 'removed', item, undefined);
      for (const [id, item] of ym) if (!xm.has(id)) push([...segs, id], 'added', undefined, item);
      for (const [id, item] of xm) if (ym.has(id)) walk(item, ym.get(id), [...segs, id]);
      const xOrder = x.map((i) => i.id as string).filter((id) => ym.has(id));
      const yOrder = y.map((i) => i.id as string).filter((id) => xm.has(id));
      if (ORDERED_LISTS.has(segs.join('/')) && xOrder.join('\0') !== yOrder.join('\0')) push(segs, 'reordered', xOrder, yOrder);
      return;
    }
    push(segs, 'changed', x, y);
  };

  walk(a, b, []);
  const scopes = SCOPE_ORDER.filter((s) => changes.some((c) => c.scope === s));
  const invalidatesCompatibility = scopes.some((s) => COMPATIBILITY_SCOPES.includes(s));
  const suggestedBump: BumpLevel | null =
    invalidatesCompatibility ? 'major' : scopes.includes('visual') ? 'minor' : scopes.length ? 'patch' : null;
  return { changes, scopes, invalidatesCompatibility, suggestedBump };
}
