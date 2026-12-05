import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { ExperimentManifest } from '@together/protocol';
import { hashManifest } from '@together/compiler';
import { toLibraryEntry } from '@together/library';
import { builtFilePath, createManifestResolver, labHref, manifestHref, parseManifestRef, refForRun, refProblem, type Fetcher } from './manifests';
import type { InstalledPackage } from './catalog';

const yamlText = readFileSync(fileURLToPath(new URL('../../../../../experiments/mechanics.pendulum-period/experiment.yaml', import.meta.url)), 'utf8');
const base = ExperimentManifest.parse(parseYaml(yamlText));
const ID = base.id;

const withVersion = (v: string, patch: (m: ExperimentManifest) => void = () => {}) => {
  const m = structuredClone(base);
  m.version = v;
  patch(m);
  return m;
};

const entryFor = (m: ExperimentManifest, href = `library/${m.id}-${m.version}.tgpkg`) => toLibraryEntry({ manifest: m, packageHash: `pkg-${m.version}`, href });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A static host: path -> body (or a function, to change answers between calls). */
function host(files: Record<string, unknown | (() => unknown)>) {
  const calls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    calls.push(url);
    if (!(url in files)) return new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } });
    const v = files[url];
    return json(typeof v === 'function' ? (v as () => unknown)() : v);
  };
  return { fetcher, calls };
}

function resolver(files: Record<string, unknown>, extra: { installed?: InstalledPackage[]; drafts?: Record<string, unknown>; sources?: Record<string, string> } = {}) {
  const h = host(files);
  const r = createManifestResolver({
    fetch: h.fetcher,
    listInstalled: async () => extra.installed ?? [],
    listStudioInstalled: () => [],
    loadDraft: (id) => extra.drafts?.[id],
    sources: Object.fromEntries(Object.entries(extra.sources ?? {}).map(([k, v]) => [k, async () => v])),
  });
  return { ...r, calls: h.calls };
}

const installed = (m: ExperimentManifest, source: InstalledPackage['source'] = 'file'): InstalledPackage => ({
  key: `${m.id}@${m.version}`, manifest: m, bytes: new Uint8Array(), installedAt: '2026-12-05T00:00:00Z', fileName: 'x.tgpkg', source, packageHash: `inst-${m.version}`,
});

describe('references', () => {
  it('parses route params, legacy draft flag and id@version', () => {
    expect(parseManifestRef(ID, '?v=1.2.0&from=installed')).toEqual({ id: ID, version: '1.2.0', from: 'installed' });
    expect(parseManifestRef(ID, '?draft=1')).toEqual({ id: ID, from: 'draft' });
    expect(parseManifestRef(`${ID}@0.3.0`, '')).toEqual({ id: ID, version: '0.3.0' });
    expect(parseManifestRef(encodeURIComponent(ID), undefined)).toEqual({ id: ID });
  });
  it('rejects traversal, urls and malformed pins', () => {
    for (const id of ['../secret', 'a/b.c', 'https://evil.example/x', '..', 'nodot', '__proto__.x/..']) expect(refProblem({ id })).not.toBeNull();
    expect(refProblem({ id: ID, version: '1.0' })).not.toBeNull();
    expect(refProblem({ id: ID, hash: 'zz' })).not.toBeNull();
    expect(refProblem({ id: ID, from: 'remote' as never })).not.toBeNull();
    expect(refProblem({ id: ID, version: '1.0.0' })).toBeNull();
  });
  it('builds pinned hrefs that round-trip', () => {
    const href = labHref({ id: ID, version: '0.2.0', from: 'installed' });
    expect(href).toBe(`/lab/${ID}?v=0.2.0&from=installed`);
    const [path, qs] = href.split('?');
    expect(parseManifestRef(path!.split('/').pop(), qs)).toEqual({ id: ID, version: '0.2.0', from: 'installed' });
    expect(labHref({ id: ID, from: 'draft' })).toBe(`/lab/${ID}?draft=1`);
    expect(manifestHref('/setup/', { id: ID })).toBe(`/setup/${ID}`);
  });
  it('only accepts index hrefs naming the entry itself, same-origin under /library/', () => {
    const e = { id: ID, version: '0.1.0' };
    expect(builtFilePath({ ...e, href: `library/${ID}-0.1.0.tgpkg` }, 'json')).toBe(`/library/${ID}-0.1.0.json`);
    expect(builtFilePath({ ...e, href: `/library/${ID}-0.1.0.tgpkg` }, 'tgpkg')).toBe(`/library/${ID}-0.1.0.tgpkg`);
    for (const href of [`https://evil.example/library/${ID}-0.1.0.tgpkg`, `//evil.example/library/${ID}-0.1.0.tgpkg`, `library/../${ID}-0.1.0.tgpkg`, `library/other.exp-0.1.0.tgpkg`, `library/${ID}-0.1.0.json`, `library/sub/${ID}-0.1.0.tgpkg`]) {
      expect(builtFilePath({ ...e, href }, 'json'), href).toBeUndefined();
    }
  });
});

describe('built library', () => {
  const v1 = withVersion('0.1.0');
  const v2 = withVersion('0.2.0', (m) => (m.title = 'Newer'));
  const files = {
    '/library/index.json': [entryFor(v1), entryFor(v2)],
    [`/library/${ID}-0.1.0.json`]: v1,
    [`/library/${ID}-0.2.0.json`]: v2,
  };

  it('resolves via the index to the versioned file (not /library/<id>.json)', async () => {
    const r = resolver(files);
    const out = await r.resolve({ id: ID });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.identity).toEqual({ id: ID, version: '0.2.0', manifestHash: hashManifest(v2), packageHash: 'pkg-0.2.0', key: `${ID}@0.2.0` });
    expect(out.origin).toBe('builtin');
    expect(out.pinned).toBe(false);
    expect(out.packageUrl).toBe(`/library/${ID}-0.2.0.tgpkg`);
    expect(out.versions).toEqual(['0.2.0', '0.1.0']);
    expect(r.calls).toContain(`/library/${ID}-0.2.0.json`);
    expect(r.calls).not.toContain(`/library/${ID}.json`);
  });

  it('honours a version pin', async () => {
    const out = await resolver(files).resolve({ id: ID, version: '0.1.0' });
    expect(out.ok && out.identity.version).toBe('0.1.0');
    expect(out.ok && out.pinned).toBe(true);
  });

  it('version not found lists what exists', async () => {
    const out = await resolver(files).resolve({ id: ID, version: '9.9.9' });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.error.code).toBe('version-not-found');
    expect(out.error.available).toEqual(['0.2.0', '0.1.0']);
  });

  it('missing id is a typed error', async () => {
    const out = await resolver(files).resolve({ id: 'optics.nothing-here' });
    expect(!out.ok && out.error.code).toBe('missing');
  });

  it('invalid ref never fetches', async () => {
    const r = resolver(files);
    const out = await r.resolve({ id: '../../etc/passwd' });
    expect(!out.ok && out.error.code).toBe('invalid-ref');
    expect(r.calls).toEqual([]);
  });

  it('a missing manifest file is invalid, not a silent fallback', async () => {
    const out = await resolver({ '/library/index.json': [entryFor(v1)] }).resolve({ id: ID });
    expect(!out.ok && out.error.code).toBe('invalid');
  });

  it('a schema-invalid manifest file is invalid with problems', async () => {
    const out = await resolver({ '/library/index.json': [entryFor(v1)], [`/library/${ID}-0.1.0.json`]: { ...v1, family: 'astrology' } }).resolve({ id: ID });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.error.code).toBe('invalid');
    expect(out.error.problems?.length).toBeGreaterThan(0);
  });

  it('a manifest file holding another version is refused (stale index/package mix)', async () => {
    const out = await resolver({ '/library/index.json': [entryFor(v2)], [`/library/${ID}-0.2.0.json`]: v1 }).resolve({ id: ID });
    expect(!out.ok && out.error.code).toBe('invalid');
  });

  it('content that does not match the indexed manifest hash is refused', async () => {
    const tampered = withVersion('0.1.0', (m) => (m.acquisition.durationS += 1));
    const out = await resolver({ '/library/index.json': [entryFor(v1)], [`/library/${ID}-0.1.0.json`]: tampered }).resolve({ id: ID });
    expect(!out.ok && out.error.code).toBe('hash-mismatch');
  });

  it('a stale cached manifest is refetched once and then accepted', async () => {
    let served = 0;
    const h = host({ '/library/index.json': [entryFor(v1)], [`/library/${ID}-0.1.0.json`]: () => (served++ === 0 ? withVersion('0.1.0', (m) => (m.title = 'old build')) : v1) });
    const r = createManifestResolver({ fetch: h.fetcher, listInstalled: async () => [], listStudioInstalled: () => [], loadDraft: () => undefined, sources: {} });
    const out = await r.resolve({ id: ID });
    expect(out.ok).toBe(true);
    expect(served).toBe(2);
  });

  it('an expected hash from a saved run must match', async () => {
    const r = resolver(files);
    const good = await r.resolve(refForRun({ experiment: { id: ID, version: '0.1.0', manifestHash: hashManifest(v1) } }));
    expect(good.ok).toBe(true);
    const bad = await r.resolve(refForRun({ experiment: { id: ID, version: '0.1.0', manifestHash: hashManifest(v2) } }));
    expect(!bad.ok && bad.error.code).toBe('hash-mismatch');
  });

  it('prototype keys in fetched JSON are refused', async () => {
    const out = await resolver({ '/library/index.json': [entryFor(v1)], [`/library/${ID}-0.1.0.json`]: JSON.parse(`{"__proto__":{"x":1},${JSON.stringify(v1).slice(1)}`) }).resolve({ id: ID });
    expect(!out.ok && out.error.code).toBe('invalid');
  });

  it('a network failure without the package installed is index-unavailable', async () => {
    const r = createManifestResolver({ fetch: async () => { throw new TypeError('Failed to fetch'); }, listInstalled: async () => [], listStudioInstalled: () => [], loadDraft: () => undefined, sources: {} });
    const out = await r.resolve({ id: ID });
    expect(!out.ok && out.error.code).toBe('index-unavailable');
  });
});

describe('workspace, drafts and sources', () => {
  const v1 = withVersion('0.1.0');
  const files = { '/library/index.json': [entryFor(v1)], [`/library/${ID}-0.1.0.json`]: v1 };

  it('opens an installed newer version, and a pinned built-in one', async () => {
    const v3 = withVersion('0.3.0');
    const r = resolver(files, { installed: [installed(v3, 'version')] });
    const latest = await r.resolve({ id: ID });
    expect(latest.ok && [latest.origin, latest.identity.version, latest.identity.packageHash]).toEqual(['installed', '0.3.0', 'inst-0.3.0']);
    const pinned = await r.resolve({ id: ID, version: '0.1.0' });
    expect(pinned.ok && pinned.origin).toBe('builtin');
  });

  it('falls back to the workspace copy of the same version when the built-in file cannot be fetched (offline)', async () => {
    const r = resolver({ '/library/index.json': [entryFor(v1)] }, { installed: [installed(v1, 'catalog')] });
    const out = await r.resolve({ id: ID });
    expect(out.ok && [out.origin, out.identity.version, out.identity.manifestHash]).toEqual(['installed', '0.1.0', hashManifest(v1)]);
  });

  it('opens a fork from the workspace even while offline', async () => {
    const fork = withVersion('0.1.0', (m) => {
      m.id = `${ID}-ms-ek`;
      m.provenance.parent = { id: ID, version: '0.1.0', hash: hashManifest(v1) };
    });
    const r = createManifestResolver({ fetch: async () => { throw new TypeError('offline'); }, listInstalled: async () => [installed(fork, 'fork')], listStudioInstalled: () => [], loadDraft: () => undefined, sources: {} });
    const out = await r.resolve({ id: fork.id, from: 'installed' });
    expect(out.ok && [out.origin, out.rehearsalOnly]).toEqual(['fork', false]);
  });

  it('opens a Studio draft as rehearsal only', async () => {
    const out = await resolver(files, { drafts: { [ID]: { manifest: withVersion('0.1.1') } } }).resolve({ id: ID, from: 'draft' });
    expect(out.ok && [out.origin, out.rehearsalOnly, out.identity.version]).toEqual(['draft', true, '0.1.1']);
    const none = await resolver(files).resolve({ id: ID, from: 'draft' });
    expect(!none.ok && none.error.code).toBe('missing');
  });

  it('uses repo sources only when no library is built', async () => {
    const sources = { [ID]: yamlText };
    const built = await resolver(files, { sources }).resolve({ id: ID });
    expect(built.ok && built.origin).toBe('builtin');
    const unbuilt = await resolver({}, { sources }).resolve({ id: ID });
    expect(unbuilt.ok && [unbuilt.origin, unbuilt.rehearsalOnly]).toEqual(['source', true]);
  });
});
