import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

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
