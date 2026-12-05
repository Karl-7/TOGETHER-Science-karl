/**
 * JSON from outside the app (imported run files, fetched catalog files, shared packages) is parsed
 * here: a size limit before parsing, a depth limit, and no prototype-related keys anywhere, so a file
 * cannot smuggle `__proto__` or `constructor` into objects that later get spread or merged.
 */

export const PROTOTYPE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export interface SafeJsonOptions {
  /** Largest accepted input in bytes (UTF-8). Default 8 MiB. */
  maxBytes?: number;
  /** Deepest accepted nesting. Default 64. */
  maxDepth?: number;
}

export type SafeJsonResult =
  | { ok: true; value: unknown }
  | { ok: false; code: 'TOO_LARGE' | 'NOT_JSON' | 'PROTOTYPE_KEY' | 'TOO_DEEP'; reason: string };

const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_DEPTH = 64;

function byteLength(text: string, limit: number): number {
  // Every UTF-16 unit is at most 3 UTF-8 bytes; only count exactly when that bound is over the limit.
  return text.length * 3 <= limit ? text.length : new TextEncoder().encode(text).length;
}

/** Where a forbidden key or excessive nesting occurs, or null when the value is clean. */
export function findUnsafeKey(value: unknown, maxDepth = DEFAULT_MAX_DEPTH): { path: string; tooDeep: boolean } | null {
  const stack: { v: unknown; path: string; depth: number }[] = [{ v: value, path: '', depth: 0 }];
  while (stack.length) {
    const { v, path, depth } = stack.pop()!;
    if (v === null || typeof v !== 'object') continue;
    if (depth > maxDepth) return { path: path || '/', tooDeep: true };
    if (Array.isArray(v)) {
      v.forEach((x, i) => stack.push({ v: x, path: `${path}/${i}`, depth: depth + 1 }));
      continue;
    }
    for (const key of Object.keys(v)) {
      if (PROTOTYPE_KEYS.has(key)) return { path: `${path}/${key}`, tooDeep: false };
      stack.push({ v: (v as Record<string, unknown>)[key], path: `${path}/${key}`, depth: depth + 1 });
    }
  }
  return null;
}

/** Parses untrusted JSON text or bytes. Never throws. */
export function parseJsonSafely(input: string | Uint8Array, options: SafeJsonOptions = {}): SafeJsonResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const size = typeof input === 'string' ? byteLength(input, maxBytes) : input.length;
  if (size > maxBytes) return { ok: false, code: 'TOO_LARGE', reason: `The file is larger than the ${Math.round(maxBytes / 1024)} KiB limit.` };
  let text: string;
  try {
    text = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    return { ok: false, code: 'NOT_JSON', reason: 'The file is not UTF-8 text.' };
  }
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, code: 'NOT_JSON', reason: 'The file is not valid JSON.' };
  }
  const unsafe = findUnsafeKey(value, options.maxDepth ?? DEFAULT_MAX_DEPTH);
  if (unsafe?.tooDeep) return { ok: false, code: 'TOO_DEEP', reason: `The file is nested too deeply (at ${unsafe.path}).` };
  if (unsafe) return { ok: false, code: 'PROTOTYPE_KEY', reason: `The file uses a reserved key at ${unsafe.path}.` };
  return { ok: true, value };
}
