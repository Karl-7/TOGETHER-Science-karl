// Reads the `headers` rules in vercel.json and works out which headers Vercel sends for a path.
// Used by the local production smoke check (to serve `vite preview` with the same headers) and by the
// deploy check (to compare a live response with what the config promises).
//
// Vercel `source` patterns follow path-to-regexp: literal text, plus raw regular-expression groups
// such as `(.*)` or `((?!api/).*)`. Only that subset is supported here; anything else throws, so a new
// rule that this file cannot read is noticed instead of silently ignored.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERCEL_JSON = join(dirname(fileURLToPath(import.meta.url)), '..', 'vercel.json');

/** Reads vercel.json (or the given path). */
export function loadVercelConfig(file = VERCEL_JSON) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Turns a Vercel `source` pattern into an anchored RegExp. */
export function sourceToRegExp(source) {
  if (typeof source !== 'string' || !source.startsWith('/')) throw new Error(`Unsupported source pattern: ${source}`);
  if (/[:*+?]/.test(source.replace(/\((?:[^()]|\([^()]*\))*\)/g, ''))) {
    throw new Error(`Unsupported source pattern (named or modified segments): ${source}`);
  }
  let out = '';
  for (let i = 0; i < source.length; ) {
    if (source[i] === '(') {
      let depth = 0;
      let j = i;
      for (; j < source.length; j++) {
        if (source[j] === '\\') { j++; continue; }
        if (source[j] === '(') depth++;
        if (source[j] === ')' && --depth === 0) break;
      }
      if (depth !== 0) throw new Error(`Unbalanced group in source pattern: ${source}`);
      out += source.slice(i, j + 1);
      i = j + 1;
    } else {
      out += source[i].replace(/[.^$|[\]{}\\/]/g, '\\$&');
      i++;
    }
  }
  // path-to-regexp is non-strict by default: an optional trailing slash still matches.
  return new RegExp(`^${out}\\/?$`, 'i');
}

/**
 * Headers for a request path, in rule order. Returns a Map of lower-case header name to
 * `{ value, sources: [rule sources that set it] }`, so callers can see overlapping rules.
 */
export function headersForPath(path, config = loadVercelConfig()) {
  const out = new Map();
  for (const rule of config.headers ?? []) {
    if (!sourceToRegExp(rule.source).test(path)) continue;
    for (const { key, value } of rule.headers) {
      const k = key.toLowerCase();
      const prev = out.get(k);
      out.set(k, { key, value, sources: [...(prev?.sources ?? []), rule.source] });
    }
  }
  return out;
}

/** Splits a Content-Security-Policy value into a Map of directive name to its source list. */
export function parseCsp(value) {
  const map = new Map();
  for (const part of String(value ?? '').split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) map.set(name.toLowerCase(), sources);
  }
  return map;
}

/**
 * Checks the security and cache headers one response should carry, given its path.
 * `get(name)` returns a header value or null (a fetch Headers object works). Returns failure strings.
 */
export function checkResponseHeaders(path, get, { expectCache } = {}) {
  const problems = [];
  const csp = get('content-security-policy');
  if (!csp) problems.push('no Content-Security-Policy');
  else {
    const d = parseCsp(csp);
    const want = (name, test, why) => { if (!test(d.get(name))) problems.push(`CSP ${name}: ${why}`); };
    want('default-src', (s) => s?.includes("'self'"), "expected 'self'");
    want('script-src', (s) => s && !s.includes("'unsafe-inline'") && !s.includes("'unsafe-eval'"), 'must not allow inline or eval scripts');
    want('connect-src', (s) => s?.includes('ws://127.0.0.1:8787'), 'must allow the local bridge ws://127.0.0.1:8787');
    want('object-src', (s) => s?.includes("'none'"), "expected 'none'");
    want('frame-ancestors', (s) => s?.includes("'none'"), "expected 'none'");
    if (/:8766\b/.test(csp)) problems.push('CSP must not mention port 8766');
    if (d.has('upgrade-insecure-requests')) problems.push('CSP upgrade-insecure-requests would turn the bridge ws:// into wss:// and break it');
  }
  const eq = (name, expected) => {
    const v = get(name);
    if ((v ?? '').toLowerCase() !== expected.toLowerCase()) problems.push(`${name}: expected "${expected}", got ${v === null || v === undefined ? 'none' : `"${v}"`}`);
  };
  eq('x-content-type-options', 'nosniff');
  eq('referrer-policy', 'strict-origin-when-cross-origin');
  eq('cross-origin-opener-policy', 'same-origin');
  const pp = get('permissions-policy') ?? '';
  if (!/(^|,)\s*serial=\(self\)/.test(pp)) problems.push(`permissions-policy: expected serial=(self), got "${pp}"`);
  if (expectCache) {
    const cc = (get('cache-control') ?? '').toLowerCase();
    const ok = expectCache === 'immutable' ? /immutable/.test(cc) && /max-age=31536000/.test(cc) : /no-cache|max-age=0/.test(cc) && !/immutable/.test(cc);
    if (!ok) problems.push(`cache-control for ${path}: expected ${expectCache}, got "${cc || 'none'}"`);
  }
  return problems;
}
