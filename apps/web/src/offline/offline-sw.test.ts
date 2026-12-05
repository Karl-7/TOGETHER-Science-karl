import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { checkOfflineReadiness, type ReadinessEnv } from './readiness';
import type { ResolvedManifest } from '../library/data/manifests';

/** Minimal Cache Storage keyed by pathname. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const key = (u: string | Request) => new URL(typeof u === 'string' ? u : u.url, 'http://localhost').pathname;
  const api = {
    stores,
    async keys() {
      return [...stores.keys()];
    },
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name)!;
      return {
        async match(u: string | Request) {
          return m.get(key(u))?.clone();
        },
        async put(u: string | Request, r: Response) {
          m.set(key(u), r);
        },
      } as unknown as Cache;
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };
  return api;
}

const ok = (body: string, type = 'application/json') => Object.assign(new Response(body, { status: 200, headers: { 'content-type': type } }), {}) as Response;
// Response.type is 'default' in Node; the worker only caches same-origin 'basic' responses.
const basic = (r: Response) => Object.defineProperty(r, 'type', { value: 'basic' });

function loadWorker(net: (url: string) => Promise<Response>) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const caches = fakeCaches();
  const self = { location: { href: 'http://localhost/sw.js?v=index-abc12345', origin: 'http://localhost' }, addEventListener: (t: string, h: (e: unknown) => void) => (handlers[t] = h) };
  const ctx = vm.createContext({ self, URL, Set, RegExp, caches, fetch: (r: { url: string } | string) => net(typeof r === 'string' ? r : r.url), Promise });
  vm.runInContext(readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8'), ctx);
  const request = (path: string, init: { cache?: string; headers?: Record<string, string> } = {}) => {
    let answer: Promise<Response> | undefined;
    const headers = new Headers(init.headers ?? {});
    handlers.fetch!({ request: { method: 'GET', url: `http://localhost${path}`, mode: 'cors', cache: init.cache ?? 'default', headers }, respondWith: (p: Promise<Response>) => (answer = p), waitUntil: () => {} });
    return answer;
  };
  return { request, caches };
}

describe('service worker library caching', () => {
  it('index.json is network-first: a new deploy is seen at once; the stored copy is used only offline', async () => {
    let online = true;
    let version = 'A';
    const w = loadWorker(async () => {
      if (!online) throw new TypeError('offline');
      return basic(ok(`["${version}"]`));
    });
    expect(await (await w.request('/library/index.json'))!.text()).toBe('["A"]');
    version = 'B';
    expect(await (await w.request('/library/index.json'))!.text()).toBe('["B"]');
    online = false;
    expect(await (await w.request('/library/index.json'))!.text()).toBe('["B"]');
  });

  it('versioned package files are cache-first, but a fresh copy is fetched when the page asks for one', async () => {
    let body = 'one';
    let calls = 0;
    const w = loadWorker(async () => {
      calls++;
      return basic(ok(body));
    });
    const path = '/library/mechanics.pendulum-period-0.1.0.json';
    expect(await (await w.request(path))!.text()).toBe('one');
    body = 'two';
    expect(await (await w.request(path))!.text()).toBe('one');
    expect(calls).toBe(1);
    expect(await (await w.request(path, { cache: 'reload' }))!.text()).toBe('two');
    expect(await (await w.request(path))!.text()).toBe('two');
  });

  it('never stores the single-page fallback (text/html) as a package', async () => {
    const w = loadWorker(async () => basic(ok('<!doctype html>', 'text/html')));
    await w.request('/library/missing.exp-1.0.0.json');
    const lib = w.caches.stores.get('together-library-v1');
    expect(lib?.size ?? 0).toBe(0);
  });

  it('leaves /api and credentialed requests to the network', () => {
    const w = loadWorker(async () => basic(ok('{}')));
    expect(w.request('/api/author')).toBeUndefined();
    expect(w.request('/library/index.json', { headers: { authorization: 'Bearer x' } })).toBeUndefined();
  });
});

const resolved = (over: Partial<ResolvedManifest>): ResolvedManifest => ({
  ok: true,
  manifest: {} as ResolvedManifest['manifest'],
  identity: { id: 'mechanics.pendulum-period', version: '0.1.0', manifestHash: 'a'.repeat(64), key: 'mechanics.pendulum-period@0.1.0' },
  origin: 'builtin',
  pinned: true,
  rehearsalOnly: false,
  packageUrl: '/library/mechanics.pendulum-period-0.1.0.tgpkg',
  versions: ['0.1.0'],
  ...over,
});

describe('offline readiness is what is actually stored', () => {
  async function env(fill: (c: ReturnType<typeof fakeCaches>) => Promise<void>, over: Partial<ReadinessEnv> = {}): Promise<ReadinessEnv> {
    const c = fakeCaches();
    await fill(c);
    return { prod: true, hasWorkerApi: true, controller: true, caches: c, pageAssets: ['/assets/index-abc12345.js'], ...over };
  }
  const shell = async (c: ReturnType<typeof fakeCaches>) => {
    const s = await c.open('together-shell-index-abc12345');
    await s.put('/', ok('<html>', 'text/html'));
    await s.put('/assets/index-abc12345.js', ok('x', 'text/javascript'));
  };

  it('development and unsupported browsers are reported as such, never as ready', async () => {
    expect((await checkOfflineReadiness(resolved({}), await env(shell, { prod: false }))).state).toBe('development');
    expect((await checkOfflineReadiness(resolved({}), await env(shell, { hasWorkerApi: false }))).state).toBe('unsupported');
  });

  it('a built-in experiment is ready only when the app, list, manifest and package are all stored', async () => {
    const partial = await checkOfflineReadiness(resolved({}), await env(shell));
    expect(partial.state).toBe('not-ready');
    expect(partial.checks.find((c) => c.id === 'experiment')?.ok).toBe(false);
    expect(partial.canFix).toBe(true);
    const full = await checkOfflineReadiness(resolved({}), await env(async (c) => {
      await shell(c);
      const lib = await c.open('together-library-v1');
      for (const p of ['/library/index.json', '/library/mechanics.pendulum-period-0.1.0.json', '/library/mechanics.pendulum-period-0.1.0.tgpkg']) await lib.put(p, ok('x'));
    }));
    expect(full.state).toBe('ready');
  });

  it('an old app version in the cache does not count for the page that is running', async () => {
    const r = await checkOfflineReadiness(resolved({ origin: 'installed', installed: {} as never }), await env(shell, { pageAssets: ['/assets/index-NEWBUILD.js'] }));
    expect(r.state).toBe('not-ready');
    expect(r.checks.find((c) => c.id === 'app')?.ok).toBe(false);
  });

  it('an installed package is ready once the app is stored and the worker is active', async () => {
    expect((await checkOfflineReadiness(resolved({ origin: 'installed', installed: {} as never }), await env(shell))).state).toBe('ready');
    expect((await checkOfflineReadiness(resolved({ origin: 'installed', installed: {} as never }), await env(shell, { controller: false }))).state).toBe('not-ready');
  });

  it('low storage is reported', async () => {
    const r = await checkOfflineReadiness(resolved({ origin: 'installed', installed: {} as never }), await env(shell, { estimate: async () => ({ usage: 99, quota: 100 }) }));
    expect(r.state).toBe('not-ready');
    expect(r.canFix).toBe(false);
  });
});
