// Source honesty, repeatability analysis, run records and session resume.
import { describe, expect, it, beforeEach } from 'vitest';
import type { ExperimentManifest, Sample, SourceKind } from '@together/protocol';
import { RunRecord } from '@together/protocol';
import { sourceView, staleAfterS } from './source';
import { mad, median, summariseRepeatability, summariseTrial } from './repeatability';
import { splitBySource, toRunRecord } from './persist';
import { emptySession, hasProgress, readSession, writeSession } from './session';
import { rehearsalSpec } from './adapters';
import type { LabTrial } from './notebook';

const base = { choice: 'rehearsal' as const, observed: null, link: 'open' as const, lastSampleAt: null, rateHz: 0, now: 10_000 };

describe('source view', () => {
  it('never reports receiving before a sample arrives', () => {
    expect(sourceView({ ...base, link: 'opening' }).status).toBe('connecting');
    expect(sourceView(base).status).toBe('waiting');
    expect(sourceView({ ...base, choice: 'bridge' }).status).toBe('waiting');
    expect(sourceView({ ...base, choice: 'bridge' }).hasSamples).toBe(false);
  });

  it('takes the mode from the samples, not the chosen transport', () => {
    // A bridge running a simulator sends synthetic samples: the Lab must say rehearsal.
    const v = sourceView({ ...base, choice: 'bridge', observed: 'synthetic-fixture', lastSampleAt: 9_900, rateHz: 10 });
    expect(v.status).toBe('receiving');
    expect(v.mode).toBe('rehearsal');
    expect(sourceView({ ...base, choice: 'serial', observed: 'physical-live', lastSampleAt: 9_900, rateHz: 2 }).mode).toBe('live');
  });

  it('ages a silent source and freezes a lost one', () => {
    const stale = sourceView({ ...base, observed: 'physical-live', choice: 'bridge', lastSampleAt: 2_000, rateHz: 0, nominalHz: 2 });
    expect(stale.status).toBe('stale');
    expect(stale.ageS).toBeCloseTo(8);
    const lost = sourceView({ ...base, observed: 'physical-live', choice: 'bridge', link: 'closed', lastSampleAt: 2_000 });
    expect(lost.status).toBe('lost');
    expect(lost.hasSamples).toBe(true);
    expect(sourceView({ ...base, link: 'closed' }).status).toBe('failed');
    expect(sourceView({ ...base, choice: 'recorded', observed: 'physical-recorded', link: 'closed', lastSampleAt: 2_000 }).status).toBe('ended');
  });

  it('allows three missed samples at the stock 2 Hz rate before calling a source stale', () => {
    expect(staleAfterS(2)).toBe(2);
    expect(staleAfterS(0.5)).toBe(6);
    expect(sourceView({ ...base, observed: 'physical-live', choice: 'serial', lastSampleAt: 8_500, rateHz: 2, nominalHz: 2 }).status).toBe('receiving');
  });
});

const s = (t: number, value: number, quality: Sample['quality'] = ['ok'], source: SourceKind = 'synthetic-fixture'): Sample => ({
  stationId: 'x', channelId: 'tof.min_distance', t, clockDomain: 'host-monotonic', value, unit: 'mm', source, quality,
});

describe('repeatability', () => {
  it('uses mean and standard deviation as the protocol defines, keeps median and MAD, and keeps invalid readings out', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(mad([1, 2, 3, 4, 100])).toBe(1);
    const tr = summariseTrial({ id: 'a', index: 1, reference: 300, state: 'completed', samples: [s(0, 305), s(0.5, 306), s(1, 307), s(1.5, 32767, ['out-of-range']), s(2, 305), s(2.5, 304)] });
    expect(tr.n).toBe(5);
    expect(tr.invalid).toBe(1);
    expect(tr.mean).toBeCloseTo(305.4);
    expect(tr.sd).toBeCloseTo(Math.sqrt(5.2 / 4));
    expect(tr.median).toBe(305);
    expect(tr.bias).toBeCloseTo(5.4);
    expect(tr.rateHz).toBeCloseTo(2);
  });

  it('states honestly what the data cannot show yet', () => {
    const one = summariseRepeatability([{ id: 'a', index: 1, reference: 300, state: 'completed', samples: [s(0, 301), s(1, 302)] }]);
    expect(one.trials[0]!.mad).toBeNull();
    expect(one.trials[0]!.sd).toBeNull();
    expect(one.trials[0]!.issue).toMatch(/Only 2 valid readings/);
    expect(one.gaps.join(' ')).toMatch(/at least two different distances/);
    expect(one.fit).toBeNull();
    const none = summariseRepeatability([{ id: 'b', index: 1, reference: undefined, state: 'completed', samples: [s(0, 32767, ['out-of-range'])] }]);
    expect(none.trials[0]!.issue).toMatch(/No valid readings/);
    expect(none.gaps.join(' ')).toMatch(/no ruler distance/);
  });

  it('separates bias from repeatability and fits offset and scale from three distances', () => {
    const trial = (id: string, ref: number, offset: number) => ({ id, index: 1, reference: ref, state: 'completed' as const, samples: [0, 1, 2, 3, 4, 5].map((k) => s(k / 2, ref + offset + (k % 2 ? 1 : -1))) });
    const r = summariseRepeatability([trial('a', 100, 5), trial('b', 100, 5), trial('c', 300, 5), trial('d', 700, 5)]);
    expect(r.groups.map((g) => g.reference)).toEqual([100, 300, 700]);
    expect(r.groups[0]!.bias).toBe(5);
    expect(r.groups[0]!.repeatability).toBeCloseTo(Math.sqrt(6 / 5));
    expect(r.groups[0]!.mad).toBe(1);
    expect(r.groups[0]!.betweenTrials).toBe(0);
    expect(r.fit!.slope).toBeCloseTo(1);
    expect(r.fit!.intercept).toBeCloseTo(5);
  });
});

const manifest = { id: 'engineering.repeatability-vs-distance', version: '0.2.0' } as unknown as ExperimentManifest;
const trial = (id: string, source: SourceKind, n = 3): LabTrial => ({
  id, index: 1, conditions: { true_distance: 300 }, manual: {}, startedAt: '2026-12-05T04:00:00.000Z', endedAt: '2026-12-05T04:00:10.000Z',
  state: 'completed', source, station: { label: 'Rehearsal station', transport: 'synthetic', configurationHash: 'fnv1a:1' },
  t0: 0, samples: Array.from({ length: n }, (_, k) => s(k, 300 + k, ['ok'], source)), derived: {}, results: [{ nodeId: 'summary', label: 'Median', text: 'Median 301 mm', ok: true, value: 301, unit: 'mm' }],
  notes: [{ id: 'n1', text: 'card wobbled', author: 'group', createdAt: '2026-12-05T04:00:05.000Z', t0: 1, t1: 2 }], analysisBy: 'lab',
});

describe('run records', () => {
  it('never mixes rehearsal with measured trials in one run', () => {
    const parts = splitBySource([trial('a', 'synthetic-fixture'), trial('b', 'physical-live'), trial('c', 'synthetic-fixture')]);
    expect([...parts.keys()].sort()).toEqual(['physical-live', 'synthetic-fixture']);
    expect(parts.get('synthetic-fixture')!.map((t) => t.id)).toEqual(['a', 'c']);
  });

  it('builds a schema-valid RunRecord with contiguous sample ranges and notes as annotations', () => {
    const { run, samples } = toRunRecord({ runId: 'r1', manifest, report: null, trials: [trial('a', 'synthetic-fixture', 3), trial('b', 'synthetic-fixture', 4)], source: 'synthetic-fixture', explanation: 'Spread grows with distance.' });
    expect(RunRecord.safeParse(run).success).toBe(true);
    expect(samples).toHaveLength(7);
    expect(run.trials.map((t) => t.sampleRange)).toEqual([[0, 3], [3, 7]]);
    expect(run.source).toBe('synthetic-fixture');
    expect(run.annotations.map((a) => a.text)).toContain('Spread grows with distance.');
    expect(run.annotations.find((a) => a.id === 'n1')!.anchor).toMatchObject({ trialId: 'a', t0: 1, t1: 2 });
    expect(run.quality!.samples).toBe(7);
  });
});

describe('session resume', () => {
  const mem = new Map<string, string>();
  beforeEach(() => {
    mem.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
    };
  });

  it('restores trials, prediction and saved runs for the same version only', () => {
    const sess = { ...emptySession(manifest.id, '0.2.0'), prediction: { kind: 'choice' as const, value: 'Larger at 600 mm', committedAt: 'x' }, trials: [trial('a', 'synthetic-fixture')] };
    expect(writeSession(sess)).toBe(true);
    const back = readSession(manifest.id, '0.2.0');
    expect(back?.trials[0]!.samples).toHaveLength(3);
    expect(back?.prediction?.value).toBe('Larger at 600 mm');
    expect(hasProgress(back)).toBe(true);
    expect(readSession(manifest.id, '0.3.0')).toBeNull();
  });
});

describe('rehearsal signals', () => {
  it('uses the runtime pendulum-pass spec for the pendulum and a still card for repeatability', () => {
    expect(rehearsalSpec({ pendulum: true, lengthM: 0.5 })).toMatchObject({ kind: 'pendulum-pass', lengthM: 0.5 });
    const still = rehearsalSpec({ staticTargetMm: 1000 }) as { kind: string; startMm: number; endMm: number; speedMmPerS: number; rateHz: number };
    expect(still.kind).toBe('linear');
    expect(still.startMm).toBe(still.endMm);
    expect(still.speedMmPerS).toBe(0);
    expect(still.rateHz).toBe(2);
  });
});
