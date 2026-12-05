/**
 * Edits as patches. For a change request the model writes a short list of JSON Patch operations (RFC 6902
 * add, replace and remove) against the lab it was shown, instead of the whole lab again. The server applies
 * them in order to a copy, validates the result and streams each step, so a small change shows in seconds.
 */

export type PatchOp = { op: 'add' | 'replace' | 'remove'; path: string; value?: unknown };

/** What the model replied in edit mode. */
export type PatchReply = { kind: 'ops'; ops: PatchOp[] } | { kind: 'rewrite' } | { kind: 'lab'; lab: Record<string, unknown> } | { kind: 'invalid' };

export const MAX_PATCH_OPS = 60;
const MAX_DEPTH = 8;
const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Read one operation, or undefined when it is malformed. "set" is accepted as replace. */
export function readOp(v: unknown): PatchOp | undefined {
  if (!isObj(v) || typeof v.path !== 'string') return undefined;
  const op = v.op === 'set' ? 'replace' : v.op;
  if (op === 'remove') return { op, path: v.path };
  if ((op === 'add' || op === 'replace') && 'value' in v) return { op, path: v.path, value: v.value };
  return undefined;
}

/** The operations in a (possibly partial) reply, in order, stopping at the first malformed one. */
export function readOps(value: unknown): PatchOp[] | undefined {
  if (!isObj(value) || !Array.isArray(value.ops)) return undefined;
  const ops: PatchOp[] = [];
  for (const raw of value.ops.slice(0, MAX_PATCH_OPS)) {
    const op = readOp(raw);
    if (!op) break;
    ops.push(op);
  }
  return ops;
}

/** Classify the model's complete edit-mode reply. A whole lab is accepted too, in case the model wrote one. */
export function readPatchReply(value: unknown): PatchReply {
  if (!isObj(value)) return { kind: 'invalid' };
  if (value.rewrite === true) return { kind: 'rewrite' };
  if (Array.isArray(value.ops)) {
    const ops = readOps(value);
    return ops && ops.length === Math.min(value.ops.length, MAX_PATCH_OPS) ? { kind: 'ops', ops } : { kind: 'invalid' };
  }
  if (isObj(value.scene) && typeof value.title === 'string') return { kind: 'lab', lab: value };
  return { kind: 'invalid' };
}

function parsePointer(path: string): string[] {
  if (path === '') return [];
  if (!path.startsWith('/')) throw new Error(`path "${path}" must start with /`);
  const tokens = path
    .slice(1)
    .split('/')
    .map((t) => t.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (tokens.length > MAX_DEPTH) throw new Error(`path "${path}" is too deep`);
  for (const t of tokens) if (FORBIDDEN.has(t)) throw new Error(`path "${path}" is not allowed`);
  return tokens;
}

function arrayIndex(token: string, length: number, allowEnd: boolean, path: string): number {
  if (allowEnd && token === '-') return length;
  if (!/^(0|[1-9]\d*)$/.test(token)) throw new Error(`"${token}" in "${path}" is not a list index`);
  const i = Number(token);
  if (i > length || (!allowEnd && i === length)) throw new Error(`index ${i} in "${path}" is past the end of the list (${length} items)`);
  return i;
}

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/** Apply one operation in place to `root` (an object). Returns the new root (only a root replace changes it). */
function applyOne(root: unknown, op: PatchOp): unknown {
  const tokens = parsePointer(op.path);
  if (tokens.length === 0) {
    if (op.op === 'remove' || !isObj(op.value)) throw new Error('the whole lab can only be replaced by an object');
    return clone(op.value);
  }
  let parent: unknown = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i]!;
    if (Array.isArray(parent)) parent = parent[arrayIndex(t, parent.length, false, op.path)];
    else if (isObj(parent) && Object.prototype.hasOwnProperty.call(parent, t)) parent = parent[t];
    else throw new Error(`"${op.path}" does not exist in the lab`);
  }
  const last = tokens[tokens.length - 1]!;
  const value = clone(op.value);
  if (Array.isArray(parent)) {
    if (op.op === 'add') parent.splice(arrayIndex(last, parent.length, true, op.path), 0, value);
    else if (op.op === 'replace') parent[arrayIndex(last, parent.length, false, op.path)] = value;
    else parent.splice(arrayIndex(last, parent.length, false, op.path), 1);
  } else if (isObj(parent)) {
    // Lenient where it is harmless: replace creates a missing key, remove of a missing key does nothing.
    if (op.op === 'remove') delete parent[last];
    else parent[last] = value;
  } else {
    throw new Error(`"${op.path}" does not exist in the lab`);
  }
  return root;
}

export type PatchResult = { ok: true; doc: Obj } | { ok: false; error: string; doc: Obj };

/**
 * Apply `ops` in order to a copy of `doc`. Stops at the first operation that cannot be applied and reports it,
 * returning the document as it was before that operation.
 */
export function applyPatch(doc: Obj, ops: PatchOp[]): PatchResult {
  let cur: unknown = clone(doc);
  for (let i = 0; i < ops.length; i++) {
    const before = clone(cur) as Obj;
    try {
      cur = applyOne(cur, ops[i]!);
    } catch (err) {
      return { ok: false, error: `ops[${i}]: ${err instanceof Error ? err.message : 'cannot be applied'}`, doc: before };
    }
  }
  return { ok: true, doc: cur as Obj };
}
