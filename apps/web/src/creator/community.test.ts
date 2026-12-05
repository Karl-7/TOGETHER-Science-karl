import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_LABS, type LabSpec } from './spec';
import { communityItems, findLab, useCreatorStore } from './store';
import {
  canEditLab,
  deleteLab,
  deviceId,
  fetchLab,
  fetchLabs,
  fetchSharedStars,
  isSharedStarKey,
  ownedLabIds,
  publishLab,
  reportLab,
  sharedStarKey,
  starLab,
  updateLab,
  CommunityError,
} from './community';

const example = EXAMPLE_LABS[0]!;
const lab = (id: string, title = 'A lab'): LabSpec => ({ ...example, id, title });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  useCreatorStore.setState({ role: 'creator', mine: [], published: [], votes: {}, remote: {}, server: [], serverStatus: 'idle', shared: {} });
});
afterEach(() => vi.unstubAllGlobals());

describe('community client', () => {
  it('lists labs with query parameters and drops invalid ones', async () => {
    fetchMock.mockResolvedValueOnce(json({ labs: [{ id: 'good-abc123', spec: lab('x'), author: 'Ada', stars: 3, createdAt: 5 }, { id: 'bad', spec: { title: 1 } }], next: '24' }));
    const r = await fetchLabs({ sort: 'new', q: 'wave', topic: 'waves' });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/labs?sort=new&q=wave&topic=waves');
    expect(r.labs).toHaveLength(1);
    expect(r.labs[0]!.spec.id).toBe('good-abc123');
    expect(r.next).toBe('24');
  });

  it('reads one lab, null when missing', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'one-abc123', spec: lab('x'), author: '', stars: 0, createdAt: 1 }));
    expect((await fetchLab('one-abc123'))?.id).toBe('one-abc123');
    fetchMock.mockResolvedValueOnce(json({ error: 'not-found', message: 'Lab not found.' }, 404));
    expect(await fetchLab('nope')).toBeNull();
  });

  it('publishes and stars with a stable device token', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'new-abc123' }, 201));
    expect(await publishLab(lab('x'), 'Ada')).toBe('new-abc123');
    const sent = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
    expect(sent).toMatchObject({ author: 'Ada', spec: { id: 'x' } });

    fetchMock.mockResolvedValueOnce(json({ id: 'new-abc123', stars: 4, on: true }));
    expect(await starLab('new-abc123', true)).toBe(4);
    const headers = fetchMock.mock.calls[1]![1].headers as Record<string, string>;
    expect(headers['x-device']).toBe(deviceId());
    expect(deviceId()).toBe(deviceId());
  });
});

describe('authoring, remixes, shared stars and reports', () => {
  it('keeps the owner token from publishing and uses it to edit and delete', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'owned-abc123', token: 'tok_0123456789abcdefghijkl' }, 201));
    await publishLab(lab('x'), 'Ada');
    expect(canEditLab('owned-abc123')).toBe(true);
    expect(ownedLabIds()).toContain('owned-abc123');

    fetchMock.mockResolvedValueOnce(json({ id: 'owned-abc123', updatedAt: 77 }));
    await updateLab('owned-abc123', lab('x', 'Renamed'));
    const [url, init] = fetchMock.mock.calls[1]! as [string, RequestInit];
    expect(url).toBe('/api/labs?id=owned-abc123');
    expect(init.method).toBe('PUT');
    expect((init.headers as Record<string, string>)['x-owner-token']).toBe('tok_0123456789abcdefghijkl');
    expect(JSON.parse(init.body as string)).toEqual({ spec: lab('x', 'Renamed') });

    fetchMock.mockResolvedValueOnce(json({ id: 'owned-abc123', deleted: true }));
    await deleteLab('owned-abc123');
    const [delUrl, delInit] = fetchMock.mock.calls[2]! as [string, RequestInit];
    expect(delUrl).toBe('/api/labs?id=owned-abc123');
    expect(delInit.method).toBe('DELETE');
    expect(canEditLab('owned-abc123')).toBe(false);
  });

  it('refuses to edit labs from other devices without calling the server, and treats a gone lab as deleted', async () => {
    await expect(updateLab('someone-elses', lab('x'))).rejects.toBeInstanceOf(CommunityError);
    await expect(deleteLab('someone-elses')).rejects.toMatchObject({ status: 403 });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(json({ id: 'gone-abc123', token: 'tok_0123456789abcdefghijkl' }, 201));
    await publishLab(lab('x'));
    fetchMock.mockResolvedValueOnce(json({ error: 'not-found', message: 'Lab not found.' }, 404));
    await deleteLab('gone-abc123');
    expect(canEditLab('gone-abc123')).toBe(false);

    fetchMock.mockResolvedValueOnce(json({ id: 'kept-abc123', token: 'tok_0123456789abcdefghijkl' }, 201));
    await publishLab(lab('x'));
    fetchMock.mockResolvedValueOnce(json({ error: 'unavailable', message: 'down' }, 503));
    await expect(deleteLab('kept-abc123')).rejects.toMatchObject({ status: 503 });
    expect(canEditLab('kept-abc123')).toBe(true);
  });

  it('sends remixOf on publish and reads it back from lists', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'remix-abc123', token: 'tok_0123456789abcdefghijkl', remixOf: 'orig-abc123' }, 201));
    await publishLab(lab('x'), undefined, 'orig-abc123');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toEqual({ spec: lab('x'), remixOf: 'orig-abc123' });

    fetchMock.mockResolvedValueOnce(json({ labs: [{ id: 'remix-abc123', spec: lab('x'), author: '', stars: 0, createdAt: 5, remixOf: 'orig-abc123', updatedAt: 9 }], next: null }));
    const { labs } = await fetchLabs();
    expect(labs[0]).toMatchObject({ remixOf: 'orig-abc123', updatedAt: 9 });
  });

  it('stars featured labs and starter-pack experiences under a shared key and reads every count', async () => {
    expect(sharedStarKey('featured', 'pendulum-length-and-period')).toBe('featured:pendulum-length-and-period');
    expect(sharedStarKey('starter', 'starter:magnets')).toBe('starter:magnets');
    expect(isSharedStarKey('starter:magnets')).toBe(true);
    expect(isSharedStarKey('magnets-abc123')).toBe(false);

    fetchMock.mockResolvedValueOnce(json({ id: 'starter:magnets', stars: 12, on: true }));
    expect(await starLab(sharedStarKey('starter', 'magnets'), true)).toBe(12);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toEqual({ id: 'starter:magnets', on: true });

    fetchMock.mockResolvedValueOnce(json({ stars: { 'starter:magnets': 12, 'featured:x': 'bad' }, starred: ['starter:magnets', 3] }));
    const shared = await fetchSharedStars();
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/labs/star');
    expect((fetchMock.mock.calls[1]![1].headers as Record<string, string>)['x-device']).toBe(deviceId());
    expect(shared).toEqual({ stars: { 'starter:magnets': 12, 'featured:x': 0 }, starred: ['starter:magnets'] });
  });

  it('reports a lab with this device token', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'bad-abc123', reported: true }));
    await reportLab('bad-abc123');
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('/api/labs/report');
    expect(JSON.parse(init.body as string)).toEqual({ id: 'bad-abc123' });
    expect((init.headers as Record<string, string>)['x-device']).toBe(deviceId());
  });
});

describe('store with the shared community', () => {
  it('publishes to the server and shows the shared lab once in the gallery', async () => {
    useCreatorStore.getState().saveLab(lab('mine'));
    fetchMock.mockResolvedValueOnce(json({ id: 'mine-abc123' }, 201));
    const r = await useCreatorStore.getState().publishShared('mine');
    expect(r).toEqual({ ok: true, id: 'mine-abc123' });
    const s = useCreatorStore.getState();
    expect(s.remote.mine).toBe('mine-abc123');
    const labs = communityItems(s).filter((i) => i.kind === 'lab' && i.community);
    expect(labs.map((i) => i.id)).toEqual(['mine-abc123']);
    expect(labs[0]).toMatchObject({ mine: true });
    expect(findLab('mine-abc123')?.spec.id).toBe('mine-abc123');
  });

  it('keeps the lab on the device with a plain message when publishing fails', async () => {
    useCreatorStore.getState().saveLab(lab('offline'));
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    const r = await useCreatorStore.getState().publishShared('offline');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/still saved on this device/);
    const s = useCreatorStore.getState();
    expect(s.mine).toHaveLength(1);
    expect(s.published.map((p) => p.spec.id)).toEqual(['offline']);
    expect(communityItems(s).some((i) => i.id === 'offline')).toBe(true);
  });

  it('loads server labs and stars them with the shared count, undoing on failure', async () => {
    fetchMock.mockResolvedValueOnce(json({ labs: [{ id: 'shared-abc123', spec: lab('x'), author: '', stars: 7, createdAt: 9 }], next: null }));
    fetchMock.mockResolvedValueOnce(json({ stars: {}, starred: [] }));
    await useCreatorStore.getState().loadServer();
    expect(useCreatorStore.getState().serverStatus).toBe('ready');

    fetchMock.mockResolvedValueOnce(json({ id: 'shared-abc123', stars: 8, on: true }));
    await useCreatorStore.getState().star('shared-abc123');
    let item = communityItems(useCreatorStore.getState()).find((i) => i.id === 'shared-abc123')!;
    expect(item).toMatchObject({ votes: 8, voted: true });
    expect(JSON.parse(fetchMock.mock.calls[2]![1].body as string)).toEqual({ id: 'shared-abc123', on: true });

    fetchMock.mockResolvedValueOnce(json({ error: 'unavailable', message: 'down' }, 503));
    await useCreatorStore.getState().star('shared-abc123');
    item = communityItems(useCreatorStore.getState()).find((i) => i.id === 'shared-abc123')!;
    expect(item).toMatchObject({ votes: 8, voted: true });
  });

  it('stars featured labs through the shared count and remembers stars from other visits', async () => {
    const featured = EXAMPLE_LABS[0]!.id;
    fetchMock.mockResolvedValueOnce(json({ labs: [], next: null }));
    fetchMock.mockResolvedValueOnce(json({ stars: { [`featured:${featured}`]: 4, 'starter:x': 2 }, starred: ['starter:x'] }));
    await useCreatorStore.getState().loadServer();
    expect(communityItems(useCreatorStore.getState()).find((i) => i.id === featured)).toMatchObject({ votes: 4, voted: false });
    expect(useCreatorStore.getState().votes['starter:x']).toBe(true);

    fetchMock.mockResolvedValueOnce(json({ id: `featured:${featured}`, stars: 5, on: true }));
    await useCreatorStore.getState().star(featured);
    expect(JSON.parse(fetchMock.mock.calls[2]![1].body as string)).toEqual({ id: `featured:${featured}`, on: true });
    expect(communityItems(useCreatorStore.getState()).find((i) => i.id === featured)).toMatchObject({ votes: 5, voted: true });
  });

  it('keeps a featured star on the device when the community is offline', async () => {
    const featured = EXAMPLE_LABS[0]!.id;
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    await useCreatorStore.getState().star(featured);
    expect(communityItems(useCreatorStore.getState()).find((i) => i.id === featured)).toMatchObject({ votes: 1, voted: true });
  });

  it('reports the gallery offline without breaking it', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    await useCreatorStore.getState().loadServer();
    expect(useCreatorStore.getState().serverStatus).toBe('offline');
    expect(communityItems(useCreatorStore.getState()).length).toBeGreaterThan(0);
  });
});
