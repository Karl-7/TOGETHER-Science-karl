import { describe, expect, it, vi } from 'vitest';
import { EXAMPLE_LABS } from '@together/labspec';
import { MemoryStore, RedisStore, storeFromEnv, type FetchFn } from './store';
import { handleDelete, handleGet, handlePublish, handleReport, handleSharedStars, handleStar, handleUpdate } from './handler';
import { communityHttpHandler } from './http';

const spec = EXAMPLE_LABS[0]!;
const env = {};

function fakeRes() {
  const out = { code: 0, body: undefined as unknown, headers: {} as Record<string, string> };
  const res = {
    status(c: number) {
      out.code = c;
      return res;
    },
    setHeader(k: string, v: string) {
      out.headers[k] = v;
    },
    json(v: unknown) {
      out.body = v;
    },
  };
  return { res, out };
}

describe('memory store via the handlers', () => {
  it('publishes with a fresh id, lists, reads one, and stars once per device', async () => {
    const store = new MemoryStore();
    const pub = await handlePublish({ spec, author: '  Ada <b> ' }, '1.1.1.1', env, store);
    expect(pub.status).toBe(201);
    const id = (pub.body as { id: string }).id;
    expect(id).toMatch(/^[a-z0-9-]+-[a-z0-9]{6}$/);
    expect(id).not.toBe(spec.id);

    const one = await handleGet({ id }, env, store);
    expect(one.status).toBe(200);
    expect((one.body as { spec: { id: string }; author: string }).spec.id).toBe(id);
    expect((one.body as { author: string }).author).toBe('Ada b');

    const s1 = await handleStar({ id, on: true }, 'device-aaaa', '1.1.1.1', env, store);
    const s2 = await handleStar({ id, on: true }, 'device-aaaa', '1.1.1.1', env, store);
    const s3 = await handleStar({ id, on: true }, 'device-bbbb', '1.1.1.1', env, store);
    expect([s1, s2, s3].map((r) => (r.body as { stars: number }).stars)).toEqual([1, 1, 2]);
    const off = await handleStar({ id, on: false }, 'device-aaaa', '1.1.1.1', env, store);
    expect((off.body as { stars: number }).stars).toBe(1);

    const list = await handleGet({ sort: 'stars' }, env, store);
    expect((list.body as { labs: unknown[]; next: unknown }).labs).toHaveLength(1);
    expect((list.body as { next: unknown }).next).toBeNull();
    expect(await handleGet({ health: '1' }, env, store)).toMatchObject({ body: { store: 'memory' } });
  });

  it('rejects invalid labs, missing devices, unknown labs and the kill switch', async () => {
    const store = new MemoryStore();
    expect((await handlePublish({ spec: { title: 'x' } }, 'ip', env, store)).status).toBe(422);
    expect((await handleStar({ id: 'nope', on: true }, undefined, 'ip', env, store)).status).toBe(400);
    expect((await handleStar({ id: 'nope', on: true }, 'device-aaaa', 'ip', env, store)).status).toBe(404);
    expect((await handlePublish({ spec }, 'ip', { COMMUNITY_OFF: '1' }, store)).status).toBe(503);
    expect((await handleGet({}, { COMMUNITY_OFF: '1' }, store)).status).toBe(503);
  });

  it('caps publishes per IP per hour and the total number of labs', async () => {
    const store = new MemoryStore();
    const e = { COMMUNITY_PUBLISH_PER_HOUR: '2' };
    expect((await handlePublish({ spec }, 'ip', e, store)).status).toBe(201);
    expect((await handlePublish({ spec }, 'ip', e, store)).status).toBe(201);
    const third = await handlePublish({ spec }, 'ip', e, store);
    expect(third.status).toBe(429);
    expect(third.retryAfterS).toBeGreaterThan(0);
    expect((await handlePublish({ spec }, 'other', { COMMUNITY_MAX_LABS: '2' }, store)).status).toBe(507);
  });

  it('filters by topic and search and pages with a cursor', async () => {
    const store = new MemoryStore();
    let t = 1000;
    for (let i = 0; i < 30; i++) {
      await handlePublish({ spec: { ...spec, title: i % 2 ? `Odd ${i}` : `Even ${i}` } }, `ip${i}`, env, store, () => (t += 1000));
    }
    const p1 = (await handleGet({ sort: 'new' }, env, store)).body as { labs: { spec: { title: string } }[]; next: string | null };
    expect(p1.labs).toHaveLength(24);
    expect(p1.labs[0]!.spec.title).toBe('Odd 29');
    const p2 = (await handleGet({ sort: 'new', cursor: p1.next! }, env, store)).body as { labs: unknown[]; next: string | null };
    expect(p2.labs).toHaveLength(6);
    expect(p2.next).toBeNull();
    const odd = (await handleGet({ q: 'odd' }, env, store)).body as { labs: unknown[] };
    expect(odd.labs).toHaveLength(15);
    const topic = (await handleGet({ topic: spec.topic === 'space' ? 'forces' : 'space' }, env, store)).body as { labs: unknown[] };
    expect(topic.labs).toHaveLength(0);
  });
});

describe('http handler', () => {
  it('checks content type, origin and body size, then publishes and stars', async () => {
    const store = new MemoryStore();
    const headers = { 'content-type': 'application/json', origin: 'https://site.test', host: 'site.test', 'sec-fetch-site': 'same-origin' };
    let r = fakeRes();
    await communityHttpHandler({ method: 'POST', url: '/api/labs', headers: { ...headers, origin: 'https://evil.test' }, body: { spec } }, r.res, env, { store });
    expect(r.out.code).toBe(403);
    r = fakeRes();
    await communityHttpHandler({ method: 'POST', url: '/api/labs', headers, body: { spec, pad: 'x'.repeat(70_000) } }, r.res, env, { store });
    expect(r.out.code).toBe(413);
    r = fakeRes();
    await communityHttpHandler({ method: 'POST', url: '/api/labs', headers, body: { spec } }, r.res, env, { store });
    expect(r.out.code).toBe(201);
    const id = (r.out.body as { id: string }).id;
    r = fakeRes();
    await communityHttpHandler({ method: 'POST', url: '/api/labs/star', headers: { ...headers, 'x-device': 'abcdef12-3456' }, body: { id, on: true } }, r.res, env, { store });
    expect(r.out.body).toMatchObject({ id, stars: 1 });
    r = fakeRes();
    await communityHttpHandler({ method: 'GET', url: `/api/labs?id=${id}`, headers: {} }, r.res, env, { store });
    expect(r.out.body).toMatchObject({ id, stars: 1 });
  });

  it('allows the local dev server on another loopback port', async () => {
    const r = fakeRes();
    const headers = { 'content-type': 'application/json', origin: 'http://localhost:5180', host: '127.0.0.1:5190', 'sec-fetch-site': 'same-origin' };
    await communityHttpHandler({ method: 'POST', url: '/api/labs', headers, body: { spec } }, r.res, env, { store: new MemoryStore() });
    expect(r.out.code).toBe(201);
  });
});

describe('redis store', () => {
  /** A tiny fake of the Upstash REST pipeline over in-memory maps. */
  function fakeRedis() {
    const hashes = new Map<string, Map<string, string>>();
    const zsets = new Map<string, Map<string, number>>();
    const sets = new Map<string, Set<string>>();
    const strings = new Map<string, string>();
    const z = (k: string) => zsets.get(k) ?? (zsets.set(k, new Map()), zsets.get(k)!);
    const run = (c: string[]): unknown => {
      const [cmd, key = '', ...a] = c;
      switch (cmd) {
        case 'HSET': {
          const h = hashes.get(key) ?? new Map<string, string>();
          for (let i = 0; i < a.length; i += 2) h.set(a[i]!, a[i + 1]!);
          hashes.set(key, h);
          return a.length / 2;
        }
        case 'HMGET':
          return a.map((f) => hashes.get(key)?.get(f) ?? null);
        case 'HGET':
          return hashes.get(key)?.get(a[0]!) ?? null;
        case 'HINCRBY': {
          const h = hashes.get(key) ?? new Map<string, string>();
          hashes.set(key, h);
          const v = Number(h.get(a[0]!) ?? 0) + Number(a[1]);
          h.set(a[0]!, String(v));
          return v;
        }
        case 'EXISTS':
          return hashes.has(key) ? 1 : 0;
        case 'DEL': {
          let n = 0;
          for (const k of [key, ...a]) n += Number(hashes.delete(k)) + Number(sets.delete(k)) + Number(zsets.delete(k)) + Number(strings.delete(k));
          return n;
        }
        case 'ZREM':
          return z(key).delete(a[0]!) ? 1 : 0;
        case 'SISMEMBER':
          return sets.get(key)?.has(a[0]!) ? 1 : 0;
        case 'ZADD':
          z(key).set(a[1]!, Number(a[0]));
          return 1;
        case 'ZINCRBY':
          z(key).set(a[1]!, (z(key).get(a[1]!) ?? 0) + Number(a[0]));
          return String(z(key).get(a[1]!));
        case 'ZCARD':
          return z(key).size;
        case 'ZRANGE': {
          const sorted = [...z(key).entries()].sort((x, y) => y[1] - x[1]).map((e) => e[0]);
          return sorted.slice(Number(a[0]), Number(a[1]) + 1);
        }
        case 'SADD': {
          const s = sets.get(key) ?? new Set<string>();
          sets.set(key, s);
          if (s.has(a[0]!)) return 0;
          s.add(a[0]!);
          return 1;
        }
        case 'SREM':
          return sets.get(key)?.delete(a[0]!) ? 1 : 0;
        case 'SET':
          if (strings.has(key)) return null;
          strings.set(key, a[0]!);
          return 'OK';
        case 'INCR': {
          const v = Number(strings.get(key) ?? 0) + 1;
          strings.set(key, String(v));
          return v;
        }
        default:
          return { error: `unknown ${cmd}` };
      }
    };
    const calls: { url: string; auth: string; cmds: string[][] }[] = [];
    const fetchFn = vi.fn<FetchFn>(async (url, init) => {
      const cmds = JSON.parse(init.body) as string[][];
      calls.push({ url, auth: init.headers.Authorization!, cmds });
      return { ok: true, status: 200, json: async () => cmds.map((c) => ({ result: run(c) })) };
    });
    return { fetchFn, calls };
  }

  it('is chosen from either env naming and reports itself in health', async () => {
    expect(storeFromEnv({}).kind).toBe('memory');
    expect(storeFromEnv({ KV_REST_API_URL: 'https://r.test', KV_REST_API_TOKEN: 't' }).kind).toBe('redis');
    const s = storeFromEnv({ UPSTASH_REDIS_REST_URL: 'https://r.test', UPSTASH_REDIS_REST_TOKEN: 't' });
    expect((await handleGet({ health: '1' }, env, s)).body).toMatchObject({ store: 'redis' });
  });

  it('publishes, lists by stars and new, and stars once per device', async () => {
    const { fetchFn, calls } = fakeRedis();
    const store = new RedisStore('https://r.test/', 'secret', fetchFn);
    const a = (await handlePublish({ spec: { ...spec, title: 'First' } }, 'ip', env, store, () => 1000)).body as { id: string };
    const b = (await handlePublish({ spec: { ...spec, title: 'Second' } }, 'ip', env, store, () => 2000)).body as { id: string };
    expect(calls[0]!.url).toBe('https://r.test/pipeline');
    expect(calls[0]!.auth).toBe('Bearer secret');

    await handleStar({ id: a.id, on: true }, 'device-1111', 'ip', env, store);
    const again = await handleStar({ id: a.id, on: true }, 'device-1111', 'ip', env, store);
    expect((again.body as { stars: number }).stars).toBe(1);

    const byStars = (await handleGet({ sort: 'stars' }, env, store)).body as { labs: { id: string; stars: number }[] };
    expect(byStars.labs.map((l) => l.id)).toEqual([a.id, b.id]);
    expect(byStars.labs[0]!.stars).toBe(1);
    const byNew = (await handleGet({ sort: 'new' }, env, store)).body as { labs: { id: string }[] };
    expect(byNew.labs.map((l) => l.id)).toEqual([b.id, a.id]);
    expect((await handleGet({ id: b.id }, env, store)).body).toMatchObject({ id: b.id, spec: { title: 'Second' } });
    expect((await handleStar({ id: 'missing-lab', on: true }, 'device-1111', 'ip', env, store)).status).toBe(404);
  });

  it('edits and deletes with the owner token, keeps remix lineage, and hides reported labs', async () => {
    const { fetchFn } = fakeRedis();
    const store = new RedisStore('https://r.test', 'secret', fetchFn);
    const pub = (await handlePublish({ spec, author: 'Ada' }, 'ip', env, store, () => 1000)).body as { id: string; token: string };
    expect(pub.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const remix = (await handlePublish({ spec: { ...spec, title: 'Remix' }, remixOf: pub.id }, 'ip', env, store, () => 2000)).body as { id: string; token: string };
    expect((await handleGet({ id: remix.id }, env, store)).body).toMatchObject({ remixOf: pub.id });

    await handleStar({ id: pub.id, on: true }, 'device-1111', 'ip', env, store);
    expect((await handleUpdate(pub.id, { spec: { ...spec, title: 'Renamed' } }, remix.token, 'ip', env, store)).status).toBe(403);
    const up = await handleUpdate(pub.id, { spec: { ...spec, title: 'Renamed' } }, pub.token, 'ip', env, store, () => 5000);
    expect(up).toMatchObject({ status: 200, body: { id: pub.id, updatedAt: 5000 } });
    expect((await handleGet({ id: pub.id }, env, store)).body).toMatchObject({ id: pub.id, author: 'Ada', stars: 1, updatedAt: 5000, spec: { id: pub.id, title: 'Renamed' } });

    for (const d of ['device-1111', 'device-2222', 'device-3333']) await handleReport({ id: remix.id }, d, 'ip', env, store);
    const list = (await handleGet({ sort: 'new' }, env, store)).body as { labs: { id: string }[] };
    expect(list.labs.map((l) => l.id)).toEqual([pub.id]);
    expect((await handleGet({ id: remix.id }, env, store)).status).toBe(404);
    expect((await handleStar({ id: remix.id, on: true }, 'device-1111', 'ip', env, store)).status).toBe(404);

    expect((await handleDelete(pub.id, pub.token, 'ip', env, store)).status).toBe(200);
    expect((await handleGet({ id: pub.id }, env, store)).status).toBe(404);
    expect(((await handleGet({ sort: 'stars' }, env, store)).body as { labs: unknown[] }).labs).toHaveLength(0);
  });

  it('keeps shared star counts for featured labs and the starter pack', async () => {
    const { fetchFn } = fakeRedis();
    const store = new RedisStore('https://r.test', 'secret', fetchFn);
    const key = `featured:${spec.id}`;
    await handleStar({ id: key, on: true }, 'device-1111', 'ip', env, store);
    await handleStar({ id: key, on: true }, 'device-1111', 'ip', env, store);
    const two = await handleStar({ id: key, on: true }, 'device-2222', 'ip', env, store);
    expect(two.body).toMatchObject({ id: key, stars: 2 });
    const off = await handleStar({ id: key, on: false }, 'device-2222', 'ip', env, store);
    expect(off.body).toMatchObject({ stars: 1 });
    const counts = (await handleSharedStars('device-1111', env, store)).body as { stars: Record<string, number>; starred: string[] };
    expect(counts.stars[key]).toBe(1);
    expect(counts.starred).toEqual([key]);
  });

  it('answers 503 when Redis fails, and never leaks the token', async () => {
    const fetchFn: FetchFn = async () => ({ ok: false, status: 500, json: async () => ({}) });
    const store = new RedisStore('https://r.test', 'secret', fetchFn);
    const r = await handleGet({ sort: 'new' }, env, store);
    expect(r.status).toBe(503);
    expect(JSON.stringify(r.body)).not.toContain('secret');
    expect((await handlePublish({ spec }, 'ip', env, store)).status).toBe(503);
  });
});
