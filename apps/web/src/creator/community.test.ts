import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_LABS, type LabSpec } from './spec';
import { communityItems, findLab, useCreatorStore } from './store';
import { deviceId, fetchLab, fetchLabs, publishLab, starLab } from './community';

const example = EXAMPLE_LABS[0]!;
const lab = (id: string, title = 'A lab'): LabSpec => ({ ...example, id, title });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  useCreatorStore.setState({ role: 'creator', mine: [], published: [], votes: {}, remote: {}, server: [], serverStatus: 'idle' });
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
    await useCreatorStore.getState().loadServer();
    expect(useCreatorStore.getState().serverStatus).toBe('ready');

    fetchMock.mockResolvedValueOnce(json({ id: 'shared-abc123', stars: 8, on: true }));
    await useCreatorStore.getState().star('shared-abc123');
    let item = communityItems(useCreatorStore.getState()).find((i) => i.id === 'shared-abc123')!;
    expect(item).toMatchObject({ votes: 8, voted: true });
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string)).toEqual({ id: 'shared-abc123', on: true });

    fetchMock.mockResolvedValueOnce(json({ error: 'unavailable', message: 'down' }, 503));
    await useCreatorStore.getState().star('shared-abc123');
    item = communityItems(useCreatorStore.getState()).find((i) => i.id === 'shared-abc123')!;
    expect(item).toMatchObject({ votes: 8, voted: true });
  });

  it('reports the gallery offline without breaking it', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    await useCreatorStore.getState().loadServer();
    expect(useCreatorStore.getState().serverStatus).toBe('offline');
    expect(communityItems(useCreatorStore.getState()).length).toBeGreaterThan(0);
  });
});
