// Author edits and deletes, shared stars, remix lineage and moderation, all against the memory store.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_LABS, type LabSpec } from '@together/labspec';
import { readCatalog } from '../scripts/sync-catalog.mjs';
import { isSharedKey, sharedKeys } from './catalog';
import { handleDelete, handleGet, handlePublish, handleReport, handleSharedStars, handleStar, handleUpdate, hashToken } from './handler';
import { communityHttpHandler, communityReportHttpHandler, communityStarHttpHandler } from './http';
import { cleanAuthor, cleanSpec, deniedTerm, parseDenylist, stripControl, SUMMARY_MAX, TITLE_MAX } from './moderation';
import { MemoryStore } from './store';

const spec = EXAMPLE_LABS[0]!;
const env = {};
const ch = (n: number) => String.fromCharCode(n);

async function publish(store: MemoryStore, extra: Record<string, unknown> = {}, ip = 'ip', e: Record<string, string> = env) {
  const r = await handlePublish({ spec, author: 'Ada', ...extra }, ip, e, store);
  return { ...r, lab: r.body as { id: string; token: string; remixOf?: string } };
}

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

describe('owner token: edit and delete', () => {
  it('returns a token on publish and stores only its hash', async () => {
    const store = new MemoryStore();
    const { status, lab } = await publish(store);
    expect(status).toBe(201);
    expect(lab.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const stored = await store.get(lab.id);
    expect(stored?.ownerHash).toBe(await hashToken(lab.token));
    expect(JSON.stringify(stored)).not.toContain(lab.token);
    expect(JSON.stringify((await handleGet({ id: lab.id }, env, store)).body)).not.toContain(stored!.ownerHash!);
  });

  it('updates with the right token, keeping id, stars and creation time, and validates the new spec', async () => {
    const store = new MemoryStore();
    const { lab } = await publish(store);
    await handleStar({ id: lab.id, on: true }, 'device-aaaa', 'ip', env, store);
    const before = (await store.get(lab.id))!;

    const changed: LabSpec = { ...spec, id: 'something-else', title: 'A better title' };
    const r = await handleUpdate(lab.id, { spec: changed }, lab.token, 'ip', env, store, () => 99_000);
    expect(r).toMatchObject({ status: 200, body: { id: lab.id, updatedAt: 99_000 } });
    const after = (await handleGet({ id: lab.id }, env, store)).body as { spec: LabSpec; stars: number; createdAt: number; author: string; updatedAt: number };
    expect(after.spec.id).toBe(lab.id);
    expect(after.spec.title).toBe('A better title');
    expect(after.stars).toBe(1);
    expect(after.createdAt).toBe(before.createdAt);
    expect(after.author).toBe('Ada');
    expect(after.updatedAt).toBe(99_000);

    const renamed = await handleUpdate(lab.id, { spec, author: 'Grace' }, lab.token, 'ip', env, store);
    expect(renamed.status).toBe(200);
    expect((await store.get(lab.id))?.author).toBe('Grace');

    const bad = await handleUpdate(lab.id, { spec: { title: 'x' } }, lab.token, 'ip', env, store);
    expect(bad.status).toBe(422);
    expect((await store.get(lab.id))?.spec.title).toBe(spec.title);
  });

  it('refuses a missing or wrong token, unknown labs, bad ids, and labs published without a token', async () => {
    const store = new MemoryStore();
    const { lab } = await publish(store);
    const other = (await publish(store)).lab;
    expect((await handleUpdate(lab.id, { spec }, undefined, 'ip', env, store)).status).toBe(401);
    expect((await handleUpdate(lab.id, { spec }, 'short', 'ip', env, store)).status).toBe(401);
    expect((await handleUpdate(lab.id, { spec }, other.token, 'ip', env, store)).status).toBe(403);
    expect((await handleDelete(lab.id, other.token, 'ip', env, store)).status).toBe(403);
    expect((await handleUpdate('missing-lab', { spec }, lab.token, 'ip', env, store)).status).toBe(404);
    expect((await handleDelete('Not An Id!', lab.token, 'ip', env, store)).status).toBe(400);
    await store.put({ id: 'legacy-lab', spec: { ...spec, id: 'legacy-lab' }, author: '', stars: 0, createdAt: 1 });
    expect((await handleDelete('legacy-lab', lab.token, 'ip', env, store)).status).toBe(403);
    expect((await handleUpdate(lab.id, { spec }, lab.token, 'ip', { COMMUNITY_OFF: '1' }, store)).status).toBe(503);
  });

  it('deletes with the right token, and the lab is gone from reads and lists', async () => {
    const store = new MemoryStore();
    const { lab } = await publish(store);
    await handleStar({ id: lab.id, on: true }, 'device-aaaa', 'ip', env, store);
    expect(await handleDelete(lab.id, lab.token, 'ip', env, store)).toMatchObject({ status: 200, body: { id: lab.id, deleted: true } });
    expect((await handleGet({ id: lab.id }, env, store)).status).toBe(404);
    expect(((await handleGet({}, env, store)).body as { labs: unknown[] }).labs).toHaveLength(0);
    expect((await handleDelete(lab.id, lab.token, 'ip', env, store)).status).toBe(404);
  });

  it('caps edits per IP per hour', async () => {
    const store = new MemoryStore();
    const { lab } = await publish(store);
    const e = { COMMUNITY_EDITS_PER_HOUR: '2' };
    expect((await handleUpdate(lab.id, { spec }, lab.token, 'ip', e, store)).status).toBe(200);
    expect((await handleUpdate(lab.id, { spec }, lab.token, 'ip', e, store)).status).toBe(200);
    const third = await handleDelete(lab.id, lab.token, 'ip', e, store);
    expect(third.status).toBe(429);
    expect(third.retryAfterS).toBeGreaterThan(0);
  });
});

describe('shared stars for featured labs and the starter pack', () => {
  it('counts once per device across every device, and reads all counts with this device marked', async () => {
    const store = new MemoryStore();
    const featured = `featured:${spec.id}`;
    const starter = sharedKeys().find((k) => k.startsWith('starter:'))!;
    expect(starter).toBeDefined();
    const star = (id: string, device: string, on = true) => handleStar({ id, on }, device, 'ip', env, store);
    await star(featured, 'device-aaaa');
    await star(featured, 'device-aaaa');
    expect((await star(featured, 'device-bbbb')).body).toMatchObject({ id: featured, stars: 2, on: true });
    expect((await star(starter, 'device-bbbb')).body).toMatchObject({ stars: 1 });
    expect((await star(featured, 'device-bbbb', false)).body).toMatchObject({ stars: 1 });

    const all = (await handleSharedStars('device-bbbb', env, store)).body as { stars: Record<string, number>; starred: string[] };
    expect(Object.keys(all.stars).sort()).toEqual(sharedKeys().sort());
    expect(all.stars[featured]).toBe(1);
    expect(all.stars[starter]).toBe(1);
    expect(all.starred).toEqual([starter]);
    expect(((await handleSharedStars(undefined, env, store)).body as { starred: string[] }).starred).toEqual([]);
  });

  it('accepts only ids that ship with the app', async () => {
    const store = new MemoryStore();
    expect((await handleStar({ id: 'featured:not-a-real-lab', on: true }, 'device-aaaa', 'ip', env, store)).status).toBe(404);
    expect((await handleStar({ id: 'starter:nope', on: true }, 'device-aaaa', 'ip', env, store)).status).toBe(404);
    expect((await handleStar({ id: 'other:magnets', on: true }, 'device-aaaa', 'ip', env, store)).status).toBe(400);
    expect((await handleStar({ id: `featured:${spec.id}`, on: true }, undefined, 'ip', env, store)).status).toBe(400);
    expect((await handleSharedStars('device-aaaa', { COMMUNITY_OFF: '1' }, store)).status).toBe(503);
  });

  it('shares the per-minute star limit with community labs', async () => {
    const store = new MemoryStore();
    const e = { COMMUNITY_STARS_PER_MIN: '1' };
    expect((await handleStar({ id: `featured:${spec.id}`, on: true }, 'device-aaaa', 'ip', e, store, () => 0)).status).toBe(200);
    expect((await handleStar({ id: `featured:${spec.id}`, on: false }, 'device-aaaa', 'ip', e, store, () => 0)).status).toBe(429);
  });

  it('knows every featured lab and starter-pack experience in the repo', () => {
    const disk = readCatalog();
    const generated = JSON.parse(readFileSync(new URL('./catalog.generated.json', import.meta.url), 'utf8')) as typeof disk;
    const missing = [...disk.featured.filter((id) => !generated.featured.includes(id)), ...disk.starter.filter((id) => !generated.starter.includes(id))];
    expect(missing, 'catalog.generated.json is out of date: run node packages/community/scripts/sync-catalog.mjs').toEqual([]);
    for (const id of disk.featured) expect(isSharedKey(`featured:${id}`)).toBe(true);
    for (const id of disk.starter) expect(isSharedKey(`starter:${id}`)).toBe(true);
    for (const l of EXAMPLE_LABS) expect(isSharedKey(`featured:${l.id}`)).toBe(true);
  });
});

describe('remix lineage', () => {
  it('keeps remixOf for a listed community lab or a featured lab and shows it in lists', async () => {
    const store = new MemoryStore();
    const original = (await publish(store)).lab;
    const remix = await publish(store, { remixOf: original.id });
    expect(remix.lab.remixOf).toBe(original.id);
    const fromFeatured = await publish(store, { remixOf: `featured:${spec.id}` });
    expect(fromFeatured.lab.remixOf).toBe(spec.id);
    const plainFeatured = await publish(store, { remixOf: spec.id });
    expect(plainFeatured.lab.remixOf).toBe(spec.id);

    const list = (await handleGet({ sort: 'new' }, env, store)).body as { labs: { id: string; remixOf?: string }[] };
    const byId = Object.fromEntries(list.labs.map((l) => [l.id, l]));
    expect(byId[remix.lab.id]!.remixOf).toBe(original.id);
    expect(byId[original.id]!.remixOf).toBeUndefined();
    expect('remixOf' in byId[original.id]!).toBe(false);
  });

  it('drops a remix source that does not exist or is not an id, and keeps it through edits', async () => {
    const store = new MemoryStore();
    expect((await publish(store, { remixOf: 'missing-lab-abc123' })).lab.remixOf).toBeUndefined();
    expect((await publish(store, { remixOf: 42 })).lab.remixOf).toBeUndefined();
    expect((await publish(store, { remixOf: '../etc' })).status).toBe(201);
    const original = (await publish(store)).lab;
    const remix = (await publish(store, { remixOf: original.id })).lab;
    await handleUpdate(remix.id, { spec, remixOf: 'something-else' }, remix.token, 'ip', env, store);
    expect((await store.get(remix.id))?.remixOf).toBe(original.id);
  });
});

describe('moderation', () => {
  it('strips control and direction characters from every string, and caps title and description', async () => {
    const store = new MemoryStore();
    const dirty: LabSpec = {
      ...spec,
      title: `Pen${ch(0x202e)}dulum${ch(0x200b)} ${'long '.repeat(40)}`,
      summary: `Swing${ch(7)} ${'it '.repeat(200)}`,
      why: `Line one${ch(0)}\nLine two`,
      readouts: spec.readouts.map((r) => ({ ...r, label: `${r.label}${ch(0x2066)}` })),
    };
    const { lab, status } = await publish(store, { spec: dirty, author: `Ada${ch(0x202e)}\n<script>` });
    expect(status).toBe(201);
    const got = (await store.get(lab.id))!;
    expect(got.spec.title.startsWith('Pendulum ')).toBe(true);
    expect(got.spec.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(got.spec.summary.length).toBeLessThanOrEqual(SUMMARY_MAX);
    expect(got.spec.why).toBe('Line one\nLine two');
    expect(got.author).toBe('Adascript');
    const all = JSON.stringify(got.spec);
    for (const c of [0, 7, 0x200b, 0x202e, 0x2066]) expect(all.includes(ch(c))).toBe(false);
  });

  it('keeps tabs out of names and newlines in long text', () => {
    expect(stripControl(`a${ch(1)}b\nc${ch(0xfeff)}`)).toBe('ab\nc');
    expect(cleanAuthor(`  Ada\t  Lovelace  `)).toBe('Ada Lovelace');
    expect(cleanAuthor(42)).toBe('');
    expect(cleanSpec({ ...spec, title: ch(0x200b) })).toBeNull();
  });

  it('refuses denylisted words as whole words, ignoring case and accents, on publish and edit', async () => {
    const e = { COMMUNITY_DENYLIST: 'badword, two words' };
    const store = new MemoryStore();
    expect(deniedTerm('A BÁDWORD here', parseDenylist(e.COMMUNITY_DENYLIST))).toBe('badword');
    expect(deniedTerm('notbadwords', parseDenylist(e.COMMUNITY_DENYLIST))).toBeNull();
    expect(deniedTerm('say two   words', parseDenylist(e.COMMUNITY_DENYLIST))).toBe('two words');

    const r = await handlePublish({ spec: { ...spec, summary: 'This has a badword in it.' } }, 'ip', e, store);
    expect(r).toMatchObject({ status: 422, body: { error: 'rejected-content' } });
    expect((await handlePublish({ spec, author: 'Badword' }, 'ip', e, store)).status).toBe(422);
    expect((await handlePublish({ spec: { ...spec, board: { screen: { title: 'badword' } } } }, 'ip', e, store)).status).toBe(422);
    expect((await handlePublish({ spec: { ...spec, board: { vessel: { level: '0.5', label: 'badword' } } } }, 'ip', e, store)).status).toBe(422);
    expect(await store.count()).toBe(0);

    const ok = (await handlePublish({ spec }, 'ip', e, store)).body as { id: string; token: string };
    const edit = await handleUpdate(ok.id, { spec: { ...spec, title: 'Two words title' } }, ok.token, 'ip', e, store);
    expect(edit.status).toBe(422);
  });

  it('runs a filter hook on publish and edit', async () => {
    const store = new MemoryStore();
    const filter = (text: string) => text.includes('forbidden');
    const r = await handlePublish({ spec: { ...spec, why: 'A forbidden idea.' } }, 'ip', env, store, Date.now, filter);
    expect(r.status).toBe(422);
    expect((await handlePublish({ spec }, 'ip', env, store, Date.now, filter)).status).toBe(201);
    const throwing = () => {
      throw new Error('filter down');
    };
    expect((await handlePublish({ spec }, 'ip', env, store, Date.now, throwing)).status).toBe(422);
  });

  it('counts one report per device and hides the lab at the threshold', async () => {
    const store = new MemoryStore();
    const e = { COMMUNITY_HIDE_AT: '2' };
    const { lab } = await publish(store);
    const keep = (await publish(store)).lab;
    expect(await handleReport({ id: lab.id }, 'device-aaaa', 'ip', e, store)).toMatchObject({ status: 200, body: { id: lab.id, reported: true } });
    await handleReport({ id: lab.id }, 'device-aaaa', 'ip', e, store);
    expect((await store.get(lab.id))?.reports).toBe(1);
    expect((await handleGet({ id: lab.id }, e, store)).status).toBe(200);

    await handleReport({ id: lab.id }, 'device-bbbb', 'ip', e, store);
    expect((await handleGet({ id: lab.id }, e, store)).status).toBe(404);
    const list = (await handleGet({}, e, store)).body as { labs: { id: string }[] };
    expect(list.labs.map((l) => l.id)).toEqual([keep.id]);
    expect(((await handleGet({ q: 'pendulum' }, e, store)).body as { labs: unknown[] }).labs).toHaveLength(1);
    expect((await handleStar({ id: lab.id, on: true }, 'device-cccc', 'ip', e, store)).status).toBe(404);
    // The author can still take it down.
    expect((await handleDelete(lab.id, lab.token, 'ip', e, store)).status).toBe(200);
  });

  it('checks report requests and caps reports per IP per hour', async () => {
    const store = new MemoryStore();
    const { lab } = await publish(store);
    expect((await handleReport({ id: lab.id }, undefined, 'ip', env, store)).status).toBe(400);
    expect((await handleReport({}, 'device-aaaa', 'ip', env, store)).status).toBe(400);
    expect((await handleReport({ id: 'missing-lab' }, 'device-aaaa', 'ip', env, store)).status).toBe(404);
    const e = { COMMUNITY_REPORTS_PER_HOUR: '1' };
    expect((await handleReport({ id: lab.id }, 'device-aaaa', 'ip2', e, store)).status).toBe(200);
    expect((await handleReport({ id: lab.id }, 'device-bbbb', 'ip2', e, store)).status).toBe(429);
  });
});

describe('http routes', () => {
  const headers = { 'content-type': 'application/json', origin: 'https://site.test', host: 'site.test', 'sec-fetch-site': 'same-origin' };

  it('publishes, edits with PUT and deletes with DELETE using the x-owner-token header', async () => {
    const store = new MemoryStore();
    let r = fakeRes();
    await communityHttpHandler({ method: 'POST', url: '/api/labs', headers, body: { spec } }, r.res, env, { store });
    const { id, token } = r.out.body as { id: string; token: string };

    r = fakeRes();
    await communityHttpHandler({ method: 'PUT', url: `/api/labs?id=${id}`, headers: { ...headers, 'x-owner-token': token }, body: { spec: { ...spec, title: 'Edited' } } }, r.res, env, { store });
    expect(r.out.code).toBe(200);
    expect((await store.get(id))?.spec.title).toBe('Edited');

    r = fakeRes();
    await communityHttpHandler({ method: 'PUT', url: `/api/labs?id=${id}`, headers: { ...headers, origin: 'https://evil.test', 'x-owner-token': token }, body: { spec } }, r.res, env, { store });
    expect(r.out.code).toBe(403);

    r = fakeRes();
    await communityHttpHandler({ method: 'DELETE', url: `/api/labs?id=${id}`, headers: { origin: 'https://evil.test', host: 'site.test', 'x-owner-token': token } }, r.res, env, { store });
    expect(r.out.code).toBe(403);
    r = fakeRes();
    await communityHttpHandler({ method: 'DELETE', url: `/api/labs?id=${id}`, headers: { origin: 'https://site.test', host: 'site.test', 'sec-fetch-site': 'same-origin', 'x-owner-token': token } }, r.res, env, { store });
    expect(r.out).toMatchObject({ code: 200, body: { deleted: true } });

    r = fakeRes();
    await communityHttpHandler({ method: 'PATCH', url: '/api/labs', headers }, r.res, env, { store });
    expect(r.out.code).toBe(405);
    expect(r.out.headers.Allow).toBe('GET, POST, PUT, DELETE');
  });

  it('passes the filter seam through', async () => {
    const r = fakeRes();
    await communityHttpHandler({ method: 'POST', url: '/api/labs', headers, body: { spec } }, r.res, env, { store: new MemoryStore(), filter: () => 'no' });
    expect(r.out.code).toBe(422);
  });

  it('reads shared counts with GET on the star route, and reports on its own route or through /api/labs', async () => {
    const store = new MemoryStore();
    let r = fakeRes();
    await communityStarHttpHandler({ method: 'POST', url: '/api/labs/star', headers: { ...headers, 'x-device': 'device-aaaa' }, body: { id: `featured:${spec.id}`, on: true } }, r.res, env, { store });
    expect(r.out.body).toMatchObject({ stars: 1 });
    r = fakeRes();
    await communityStarHttpHandler({ method: 'GET', url: '/api/labs/star', headers: { 'x-device': 'device-aaaa' } }, r.res, env, { store });
    expect(r.out.body).toMatchObject({ stars: { [`featured:${spec.id}`]: 1 }, starred: [`featured:${spec.id}`] });
    r = fakeRes();
    await communityHttpHandler({ method: 'GET', url: '/api/labs/star', headers: {} }, r.res, env, { store });
    expect(r.out.body).toMatchObject({ starred: [] });

    r = fakeRes();
    await communityHttpHandler({ method: 'POST', url: '/api/labs', headers, body: { spec } }, r.res, env, { store });
    const { id } = r.out.body as { id: string };
    r = fakeRes();
    await communityReportHttpHandler({ method: 'POST', url: '/api/labs/report', headers: { ...headers, 'x-device': 'device-aaaa' }, body: { id } }, r.res, env, { store });
    expect(r.out.body).toEqual({ id, reported: true });
    r = fakeRes();
    await communityHttpHandler({ method: 'POST', url: '/api/labs/report', headers: { ...headers, 'x-device': 'device-bbbb' }, body: { id } }, r.res, env, { store });
    expect((await store.get(id))?.reports).toBe(2);
    r = fakeRes();
    await communityReportHttpHandler({ method: 'GET', url: '/api/labs/report', headers }, r.res, env, { store });
    expect(r.out.code).toBe(405);
  });
});
