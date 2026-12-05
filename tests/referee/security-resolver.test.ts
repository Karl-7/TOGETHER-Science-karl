/**
 * Referee: references and library indexes from outside (route params, share links, a tampered index.json)
 * must never point the app at another site, another folder, or another experiment's files.
 */
import { describe, expect, it } from 'vitest';
import { builtFilePath, createManifestResolver, parseManifestRef, refProblem, type Fetcher } from '../../apps/web/src/library/data/manifests';
import { libraryPath } from '../../apps/web/src/offline/packages';
import { HERO, read } from './helpers';

const ORIGIN = 'https://app.example';

describe('experiment references from the URL', () => {
  const hostile = [
    '../../etc/passwd', '..%2F..%2Fsecret', '%2e%2e%2fsecret', 'https://evil.example/x', '//evil.example/x', 'javascript:alert(1)',
    'mechanics.pendulum-period/../../x', 'mechanics.pendulum-period%00', '__proto__', 'constructor', 'mechanics.__proto__', 'a'.repeat(300) + '.x',
    'Mechanics.Pendulum', 'mechanics.pendulum period', 'mechanics.pendulum\\..\\x',
  ];
  it.each(hostile)('route id %j is refused before any fetch', async (id) => {
    const ref = parseManifestRef(encodeURIComponent(id));
    expect(refProblem(ref), id).not.toBeNull();
    const seen: string[] = [];
    const fetcher: Fetcher = async (url) => { seen.push(url); return new Response('{}', { headers: { 'content-type': 'application/json' } }); };
    const r = createManifestResolver({ fetch: fetcher, listInstalled: async () => [], listStudioInstalled: () => [], loadDraft: () => undefined, sources: {} });
    const out = await r.resolve(ref);
    expect(out.ok).toBe(false);
    expect(seen).toEqual([]);
  });

  it('hostile version, source and hash parameters are refused', () => {
    for (const q of ['v=../../1.0.0', 'v=1.0.0/../../x', 'from=https://evil.example', 'from=__proto__', 'h=../../x', 'h=zz']) {
      expect(refProblem(parseManifestRef(HERO, q)), q).not.toBeNull();
    }
  });
});

describe('a tampered library index cannot redirect fetches', () => {
  const entry = (href: string) => ({ id: HERO, version: '0.2.0', href });
  const evil = [
    'https://evil.example/library/mechanics.pendulum-period-0.2.0.tgpkg',
    '//evil.example/library/mechanics.pendulum-period-0.2.0.tgpkg',
    'library/../secret/mechanics.pendulum-period-0.2.0.tgpkg',
    'library/other.experiment-0.2.0.tgpkg',
    '/library/mechanics.pendulum-period-0.2.0.tgpkg?x=https://evil.example',
    'library/mechanics.pendulum-period-0.2.0.tgpkg#../../x',
    'library%2F..%2Fsecret.tgpkg',
    'javascript:alert(1)',
    '',
  ];
  it.each(evil)('builtFilePath refuses href %j', (href) => {
    expect(builtFilePath(entry(href), 'json')).toBeUndefined();
    expect(builtFilePath(entry(href), 'tgpkg')).toBeUndefined();
  });

  it('accepts the entry\'s own file only (control)', () => {
    expect(builtFilePath(entry('library/mechanics.pendulum-period-0.2.0.tgpkg'), 'json')).toBe('/library/mechanics.pendulum-period-0.2.0.json');
  });

  it('the resolver only ever fetches same-origin /library/ paths, whatever the index says', async () => {
    const seen: string[] = [];
    const index = {
      entries: evil.map((href, i) => ({ ...entry(href), version: `0.2.${i}` })),
    };
    const fetcher: Fetcher = async (url) => {
      seen.push(url);
      if (url.endsWith('index.json')) return new Response(JSON.stringify(index), { headers: { 'content-type': 'application/json' } });
      return new Response('nope', { status: 404 });
    };
    const r = createManifestResolver({ fetch: fetcher, listInstalled: async () => [], listStudioInstalled: () => [], loadDraft: () => undefined, sources: {} });
    await r.resolve({ id: HERO });
    for (const url of seen) expect(url, url).toMatch(/^\/library\/[A-Za-z0-9._-]+\.(json)$/);
  });

  it('an index served as HTML (SPA fallback) or with prototype keys is treated as no library, not trusted', async () => {
    const html: Fetcher = async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
    const r1 = createManifestResolver({ fetch: html, listInstalled: async () => [], listStudioInstalled: () => [], loadDraft: () => undefined, sources: {} });
    expect((await r1.loadIndex()).status).toBe('empty');
    const proto: Fetcher = async () => new Response('{"entries":[],"__proto__":{"polluted":true}}', { headers: { 'content-type': 'application/json' } });
    const r2 = createManifestResolver({ fetch: proto, listInstalled: async () => [], listStudioInstalled: () => [], loadDraft: () => undefined, sources: {} });
    expect((await r2.loadIndex()).status).not.toBe('ready');
    expect(({} as any).polluted).toBeUndefined();
  });

  it('a manifest file larger than the limit is refused even when content-length lies', async () => {
    const yaml = read(`experiments/${HERO}/experiment.yaml`);
    expect(yaml.length).toBeGreaterThan(100);
    const index = { entries: [{ ...entry('library/mechanics.pendulum-period-0.2.0.tgpkg') }] };
    const huge = JSON.stringify({ manifest: { pad: 'x'.repeat(2 * 1024 * 1024) } });
    const fetcher: Fetcher = async (url) => url.endsWith('index.json')
      ? new Response(JSON.stringify(index), { headers: { 'content-type': 'application/json' } })
      : new Response(huge, { headers: { 'content-type': 'application/json', 'content-length': '10' } });
    const r = createManifestResolver({ fetch: fetcher, listInstalled: async () => [], listStudioInstalled: () => [], loadDraft: () => undefined, sources: {} });
    const out = await r.resolve({ id: HERO, from: 'builtin' });
    expect(out.ok).toBe(false);
  });
});

describe('offline copies stay inside this library', () => {
  it.each([
    'https://evil.example/library/x.tgpkg', '//evil.example/library/x.tgpkg', '/library/../api/author', '/libraryx/x.tgpkg',
    'javascript:alert(1)', 'data:application/zip;base64,AAAA', '/api/library/x.tgpkg',
  ])('libraryPath refuses %j', (href) => {
    const p = libraryPath(href, ORIGIN);
    if (p !== undefined) expect(p.startsWith('/library/') && !p.includes('..'), `${href} -> ${p}`).toBe(true);
    if (/evil|javascript|data:|\/api\/|libraryx/.test(href)) expect(p).toBeUndefined();
  });

  it('accepts its own library paths (control)', () => {
    expect(libraryPath('library/x-1.0.0.tgpkg', ORIGIN)).toBe('/library/x-1.0.0.tgpkg');
  });
});
