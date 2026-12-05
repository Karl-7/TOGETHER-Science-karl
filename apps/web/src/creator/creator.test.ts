import { beforeEach, describe, expect, it } from 'vitest';
import { EXAMPLE_LABS, type LabSpec } from './spec';
import { communityItems, findLab, sortItems, uniqueId, useCreatorStore } from './store';
import { decodeLab, encodeLab, labFromHash, shareUrl } from './share';
import { buildModel, formatValue, normalizeSpec } from './engine/model';
import { createLab, CreateLabError, parseEventLine, parseQualityReport, type QualityReport } from './api';
import { fixedCount } from './QualityPanel';

const example = EXAMPLE_LABS[0]!;
const lab = (id: string, title = 'A lab'): LabSpec => ({ ...example, id, title });

beforeEach(() => {
  useCreatorStore.setState({ role: 'explorer', mine: [], published: [], votes: {} });
});

describe('creator store', () => {
  it('switches role locally', () => {
    useCreatorStore.getState().setRole('creator');
    expect(useCreatorStore.getState().role).toBe('creator');
  });

  it('saves, updates in place and avoids id clashes with examples', () => {
    const s = useCreatorStore.getState();
    const id = s.saveLab(lab('my-lab'));
    expect(id).toBe('my-lab');
    useCreatorStore.getState().saveLab(lab('my-lab', 'Renamed'));
    expect(useCreatorStore.getState().mine).toHaveLength(1);
    expect(useCreatorStore.getState().mine[0]!.spec.title).toBe('Renamed');
    const clash = useCreatorStore.getState().saveLab(lab(example.id));
    expect(clash).toBe(`${example.id}-2`);
  });

  it('publishes, updates the published copy on save, and unpublishes', () => {
    const st = useCreatorStore.getState();
    st.saveLab(lab('pub'));
    expect(useCreatorStore.getState().publish('pub')).toBe(true);
    expect(useCreatorStore.getState().publish('missing')).toBe(false);
    useCreatorStore.getState().saveLab(lab('pub', 'New title'));
    expect(useCreatorStore.getState().published[0]!.spec.title).toBe('New title');
    useCreatorStore.getState().unpublish('pub');
    expect(useCreatorStore.getState().published).toHaveLength(0);
  });

  it('remixes into my labs under a new id and remembers the original', () => {
    const id = useCreatorStore.getState().remix(example);
    expect(id).not.toBe(example.id);
    const saved = useCreatorStore.getState().mine.find((l) => l.spec.id === id)!;
    expect(saved.remixOf).toBe(example.id);
    expect(findLab(id)?.spec.title).toBe(example.title);
  });

  it('toggles a works-well vote and sorts by it', () => {
    const target = EXAMPLE_LABS[EXAMPLE_LABS.length - 1]!.id;
    useCreatorStore.getState().toggleVote(target);
    const s = useCreatorStore.getState();
    const items = sortItems(communityItems(s, [{ id: 'starter:x', title: 'X', summary: '', topic: 'forces', href: '/play/x' }]), 'votes');
    expect(items[0]!.id).toBe(target);
    expect(items[0]!.voted).toBe(true);
    expect(items.some((i) => i.kind === 'starter' && i.href === '/play/x')).toBe(true);
    useCreatorStore.getState().toggleVote(target);
    expect(useCreatorStore.getState().votes[target]).toBeUndefined();
  });

  it('lists newest published labs first', () => {
    useCreatorStore.setState({
      published: [
        { spec: lab('old'), sources: [], createdAt: 1, updatedAt: 1, publishedAt: 100 },
        { spec: lab('new'), sources: [], createdAt: 2, updatedAt: 2, publishedAt: 200 },
      ],
    });
    const items = sortItems(communityItems(useCreatorStore.getState()), 'newest');
    expect(items.map((i) => i.id).slice(0, 2)).toEqual(['new', 'old']);
  });

  it('finds examples by id and makes unique ids', () => {
    expect(findLab(example.id)?.spec.id).toBe(example.id);
    expect(findLab('nope')).toBeNull();
    expect(uniqueId('Lab One', new Set(['lab-one', 'lab-one-2']))).toBe('lab-one-3');
  });
});

describe('share links', () => {
  it('round-trips a lab through the compressed hash', async () => {
    const v = await encodeLab(example);
    expect(v[0]).toBe('z');
    expect(await decodeLab(v)).toEqual(example);
  });

  it('round-trips without compression', async () => {
    const v = await encodeLab(example, { compress: false });
    expect(v[0]).toBe('j');
    expect(await decodeLab(v)).toEqual(example);
  });

  it('builds a URL whose hash decodes back to the lab', async () => {
    const url = await shareUrl(example, 'https://example.org');
    expect(url.startsWith(`https://example.org/lab/${example.id}#lab=`)).toBe(true);
    const packed = labFromHash(new URL(url).hash)!;
    expect(await decodeLab(packed)).toEqual(example);
  });

  it('rejects garbage', async () => {
    expect(await decodeLab('x123')).toBeNull();
    expect(await decodeLab('zzzz')).toBeNull();
    expect(labFromHash('#other=1')).toBeNull();
  });
});

describe('lab model', () => {
  it('evaluates variables in order and readouts from them', () => {
    const m = buildModel(example);
    const scope = m.evaluate(example.input.max, Object.fromEntries(example.controls.map((c) => [c.id, c.value])), 0);
    for (const r of m.readouts) expect(Number.isFinite(r.f(scope))).toBe(true);
  });

  it('draws a half-written spec without throwing', () => {
    const m = buildModel({ title: 'Partial', scene: { objects: [{ type: 'body', x: 'nonsense +' } as never, { type: 'wave' } as never] } });
    expect(m.spec.input.max).toBeGreaterThan(m.spec.input.min);
    expect(m.objects).toHaveLength(2);
    const scope = m.evaluate(0, {}, 1);
    expect(m.objects[0]!.f.x!(scope)).toBe(50);
    expect(normalizeSpec(null).scene.background).toBe('lab');
  });

  it('formats readouts', () => {
    expect(formatValue(1.234, 2)).toBe('1.23');
    expect(formatValue(Number.NaN, 2)).toBe('-');
  });
});

describe('create-lab client', () => {
  const streamOf = (lines: string[], type = 'application/x-ndjson') =>
    new Response(new Blob([lines.join('\n') + '\n']).stream(), { status: 200, headers: { 'content-type': type } });

  it('parses NDJSON and SSE lines', () => {
    expect(parseEventLine('{"type":"status","text":"hi"}')).toEqual({ type: 'status', text: 'hi' });
    expect(parseEventLine('data: {"type":"status","text":"hi"}')).toEqual({ type: 'status', text: 'hi' });
    expect(parseEventLine('event: message')).toBeNull();
    expect(parseEventLine('')).toBeNull();
  });

  it('streams status, partial specs and a validated result', async () => {
    const seen: string[] = [];
    const partials: LabSpec[] = [];
    const fetchImpl = (async () =>
      streamOf([
        JSON.stringify({ type: 'status', text: 'Searching' }),
        JSON.stringify({ type: 'partial', spec: { title: 'Half', scene: { background: 'dark', objects: [] } } }),
        `data: ${JSON.stringify({ type: 'done', spec: example, sources: [{ title: 'Src', url: 'https://example.org' }, { url: 'javascript:alert(1)' }] })}`,
      ])) as unknown as typeof fetch;
    const r = await createLab({ prompt: 'pendulum' }, { fetchImpl, onStatus: (s) => seen.push(s), onPartial: (p) => partials.push(p) });
    expect(seen).toEqual(['Searching']);
    expect(partials.length).toBe(1);
    expect(r.spec.id).toBe(example.id);
    expect(r.sources).toEqual([{ title: 'Src', url: 'https://example.org' }]);
    expect(r.quality).toBeUndefined();
  });

  it('reads Lab Standard reports from the stream and the finished event', async () => {
    const report = (passed: boolean[], codes: string[]) => ({
      score: passed.filter(Boolean).length / passed.length,
      checks: passed.map((p, i) => ({ id: `c${i}`, label: `Check ${i}`, passed: p })),
      issues: codes.map((code) => ({ code, severity: 'error', path: 'scene', message: code })),
      samples: 3,
    });
    const rounds: [QualityReport, number][] = [];
    const fetchImpl = (async () =>
      streamOf([
        JSON.stringify({ type: 'quality', report: report([true, false, false], ['a', 'b']), round: 0 }),
        JSON.stringify({ type: 'quality', report: { nonsense: true }, round: 1 }),
        JSON.stringify({ type: 'quality', report: report([true, true, true], []), round: 1 }),
        JSON.stringify({ type: 'done', spec: example, quality: report([true, true, true], []) }),
      ])) as unknown as typeof fetch;
    const r = await createLab({ prompt: 'pendulum' }, { fetchImpl, onQuality: (q, round) => rounds.push([q, round]) });
    expect(rounds.map(([q, n]) => [q.checks.filter((c) => c.passed).length, n])).toEqual([[1, 0], [3, 1]]);
    expect(r.quality?.checks).toHaveLength(3);
    expect(fixedCount(rounds[0]![0], rounds[1]![0])).toBe(2);
    expect(fixedCount(null, rounds[1]![0])).toBe(0);
    expect(parseQualityReport({ checks: [{ id: 'x', passed: true }, { label: 'no id' }] })).toEqual({
      score: 1, checks: [{ id: 'x', label: 'x', passed: true }], issues: [], samples: undefined,
    });
  });

  it('reports 503 as unavailable and never invents a lab', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: 'Not configured' }), { status: 503, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    await expect(createLab({ prompt: 'x' }, { fetchImpl })).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('reports network failures as unavailable and error events as errors', async () => {
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(createLab({ prompt: 'x' }, { fetchImpl: down })).rejects.toBeInstanceOf(CreateLabError);
    const bad = (async () => streamOf([JSON.stringify({ type: 'error', error: 'Model refused' })])) as unknown as typeof fetch;
    await expect(createLab({ prompt: 'x' }, { fetchImpl: bad })).rejects.toMatchObject({ kind: 'error', message: 'Model refused' });
    const cut = (async () => streamOf([JSON.stringify({ type: 'status', text: 'a' })])) as unknown as typeof fetch;
    await expect(createLab({ prompt: 'x' }, { fetchImpl: cut })).rejects.toMatchObject({ kind: 'error' });
  });

  it('rejects an invalid finished spec with the checker messages', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ spec: { version: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    const err = await createLab({ prompt: 'x' }, { fetchImpl }).catch((e) => e as CreateLabError);
    expect(err).toBeInstanceOf(CreateLabError);
    expect((err as CreateLabError).kind).toBe('invalid');
    expect((err as CreateLabError).details.length).toBeGreaterThan(0);
  });
});
