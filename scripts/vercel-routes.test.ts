// Routing rules in vercel.json, checked the way Vercel applies them: redirects first, then files that
// exist in the build output, then rewrites. Vercel compiles each `source` with path-to-regexp in strict,
// case-sensitive mode, so `/library` does not match `/library/` and a trailing slash is never implied.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

interface Rule { source: string; destination: string; permanent?: boolean }
interface VercelConfig { redirects?: Rule[]; rewrites?: Rule[] }

const config = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'vercel.json'), 'utf8')) as VercelConfig;

/** Literal text plus raw regular-expression groups: the only source syntax vercel.json uses here. */
function vercelRegExp(source: string): RegExp {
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
      out += source.slice(i, j + 1);
      i = j + 1;
    } else {
      if (/[:*+?]/.test(source[i]!)) throw new Error(`Unsupported source pattern: ${source}`);
      out += source[i]!.replace(/[.^$|[\]{}\\/]/g, '\\$&');
      i++;
    }
  }
  return new RegExp(`^${out}$`);
}

/** Files the build writes to /library/ (scripts/build-library.mjs) and the app fetches. */
const FILES = new Set([
  '/index.html',
  '/library/index.json',
  '/library/mechanics.pendulum-period-0.1.1.json',
  '/library/mechanics.pendulum-period-0.1.1.tgpkg',
]);

function route(path: string): string {
  for (const r of config.redirects ?? []) if (vercelRegExp(r.source).test(path)) return `redirect ${r.destination}${r.permanent ? ' (permanent)' : ''}`;
  if (FILES.has(path)) return 'file';
  for (const r of config.rewrites ?? []) if (vercelRegExp(r.source).test(path)) return `rewrite ${r.destination}`;
  return 'not found';
}

describe('vercel.json routing', () => {
  it('sends the retired /library page and its old subpages home', () => {
    for (const path of ['/library', '/library/', '/library/old-page', '/library/mechanics.pendulum-period', '/library/a/b']) {
      expect(route(path), path).toBe('redirect /');
    }
  });

  it('keeps the library data files reachable, and a missing one stays a 404 instead of the app shell', () => {
    for (const path of FILES) if (path.startsWith('/library/')) expect(route(path), path).toBe('file');
    expect(route('/library/missing-1.0.0.json')).toBe('not found');
    expect(route('/library/missing-1.0.0.tgpkg')).toBe('not found');
  });

  it('serves the app shell for every current page', () => {
    for (const path of ['/', '/community', '/create', '/play/magnets', '/course/forces', '/lab/pendulum', '/nope', '/studio']) {
      expect(route(path), path).toBe('rewrite /index.html');
    }
  });

  it('leaves the API to its functions', () => {
    expect(route('/api/create-lab')).toBe('not found');
  });
});
