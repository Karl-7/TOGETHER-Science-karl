/** Referee: runtime ingest, evidence labels, interruption and replay. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompileReport, Sample } from '@together/protocol';
import {
  LineSplitter, RecordedAdapter, RunManager, SyntheticAdapter, createStats, executeAnalysis, generateSynthetic,
  isUsable, normalizeAtechPacket, parseLine,
} from '@together/runtime';
import { compile } from '@together/compiler';
import { HERO, REGISTRY, devStation, loadExperiment, read } from './helpers';

const pkt = (value: unknown, key = 'distance_min_distance') => ({ type: 'event', payload: { event_type: 'sensor', key, value, unit: 'mm', source: 'distance_sensor' } });
const ctx = (t = 0, extra: Record<string, unknown> = {}) => ({ stationId: 's1', source: 'physical-live' as const, t, clockDomain: 'host-monotonic' as const, ...extra });

describe('NDJSON parsing and normalization', () => {
  it('malformed lines are counted and never throw', () => {
    const stats = createStats();
    for (const line of ['{bad', '[1,2,3]', 'null', '"str"', '42', '{"type":"event"', '\u0000\u0001']) {
      expect(parseLine(line, stats)).toBeUndefined();
    }
    expect(stats.malformed).toBe(7);
    expect(parseLine('   ', stats)).toBeUndefined();
    expect(stats.lines).toBe(7); // blank lines are not lines of data
  });

  it('packets with a bad shape yield no samples', () => {
    const stats = createStats();
    const bad = [null, 7, { type: 'event' }, { type: 'event', payload: { key: 5 } }, pkt('eighteen'), pkt(NaN), pkt({ nested: true }), pkt(null)];
    for (const p of bad) expect(normalizeAtechPacket(p, { ...ctx(), stats })).toEqual([]);
    expect(stats.samples).toBe(0);
  });

  it('boot lines are ignored, not counted as data', () => {
    const stats = createStats();
    expect(normalizeAtechPacket({ type: 'boot', payload: { fw: 'x' } }, { ...ctx(), stats })).toEqual([]);
    expect(stats.ignored).toBe(1);
  });

  it('32767 is kept as the raw value but flagged out-of-range and unusable', () => {
    const [s] = normalizeAtechPacket(pkt(32767), ctx());
    expect(s!.value).toBe(32767);
    expect(s!.quality).toContain('out-of-range');
    expect(isUsable(s!)).toBe(false);
    const [ok] = normalizeAtechPacket(pkt(18), ctx());
    expect(ok!.quality).toEqual(['ok']);
    expect(ok!.channelId).toBe('tof.min_distance');
    expect(isUsable(ok!)).toBe(true);
  });

  it('values beyond the documented 4000 mm range are flagged too', () => {
    const [s] = normalizeAtechPacket(pkt(5000), ctx());
    expect(s!.quality).toContain('out-of-range');
  });

  it('LineSplitter keeps a partial line until its newline arrives', () => {
    const ls = new LineSplitter();
    expect(ls.push('{"a":')).toEqual([]);
    expect(ls.push('1}\r\n{"b"')).toEqual(['{"a":1}']);
    expect(ls.push(':2}\n\n')).toEqual(['{"b":2}']);
    expect(ls.push('{"c":')).toEqual([]);
    expect(ls.flush()).toBe('{"c":');
  });

  it('LineSplitter discards an over-long line even when it arrives in one chunk', () => {
    const ls = new LineSplitter(100);
    const out = ls.push('x'.repeat(500) + '\n{"ok":1}\n');
    expect(out).toEqual(['{"ok":1}']);
  });

  it('LineSplitter discards an over-long line split across chunks', () => {
    const ls = new LineSplitter(100);
    expect(ls.push('x'.repeat(150))).toEqual([]);
    expect(ls.push('y'.repeat(10) + '\n{"ok":1}\n')).toEqual(['{"ok":1}']);
  });
});

describe('RecordedAdapter', () => {
  const file = 'fixtures/recorded/2026-12-04-distance-min-static.ndjson';

  it('replays the real recording as physical-recorded with the file values and timestamps', () => {
    const text = read(file);
    const rows = text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    const ad = new RecordedAdapter(text);
    const samples = ad.allSamples();
    expect(samples.length).toBeGreaterThanOrEqual(30); // 150 backlog lines share one timestamp; ~39 timed events remain
    expect(samples.every((s) => s.source === 'physical-recorded')).toBe(true);
    expect(samples.every((s) => s.channelId === 'tof.min_distance')).toBe(true);
    // Independent check: the replayed values are a suffix of the file's event values (backlog dropped from the front).
    const fileEvents = rows.filter((r) => r.packet?.type === 'event').map((r) => ({ t: r.host_t, v: r.packet.payload.value }));
    const tail = fileEvents.slice(fileEvents.length - samples.length);
    expect(samples.map((s) => s.value)).toEqual(tail.map((e) => e.v));
    expect(samples.map((s) => s.t)).toEqual(tail.map((e) => e.t));
    expect(ad.backlogDropped + samples.length).toBe(fileEvents.length);
  });

  it('plays back in order on its own clock and ends cleanly', async () => {
    vi.useFakeTimers();
    let now = 0;
    const ad = new RecordedAdapter(read(file), { now: () => now, speed: 50 });
    const got: Sample[] = [];
    ad.onSamples((s) => got.push(...s));
    await ad.connect();
    await ad.start([]);
    for (let i = 0; i < 2000 && ad.status.state !== 'completed'; i++) { now += 20; await vi.advanceTimersByTimeAsync(20); }
    expect(got.map((s) => s.t)).toEqual(ad.allSamples().map((s) => s.t));
    expect(got.every((s) => s.source === 'physical-recorded')).toBe(true);
    await ad.close();
  });

  it('survives malformed and truncated lines, counting them', () => {
    const lines = [
      JSON.stringify({ host_t: 0.1, seq: 1, packet: pkt(100) }),
      '{"host_t": 0.2, "seq": 2, "packet": {"type": "eve',
      'garbage',
      JSON.stringify({ host_t: 0.3, seq: 3, packet: pkt(102) }),
      '{"host_t": 0.4, "seq": 4, "packet": ', // truncated final line, no newline
    ].join('\n');
    const ad = new RecordedAdapter(lines);
    expect(ad.allSamples().map((s) => s.value)).toEqual([100, 102]);
    expect(ad.stats.malformed).toBeGreaterThanOrEqual(3);
  });

  it('a synthetic package fixture loaded into the recorded adapter is NOT labelled physical-recorded', () => {
    const text = read('experiments/mechanics.pendulum-period/fixtures/synthetic-pendulum-L0.40.ndjson');
    expect(text).toContain('synthetic-fixture'); // the header says so
    const ad = new RecordedAdapter(text);
    const labels = new Set(ad.allSamples().map((s) => s.source));
    expect(labels.has('physical-recorded')).toBe(false);
  });

  it('normalized Sample lines keep their own synthetic-fixture label', () => {
    const line = JSON.stringify({ stationId: 'x', channelId: 'tof.min_distance', t: 0.1, clockDomain: 'fixture', value: 100, unit: 'mm', source: 'synthetic-fixture', quality: ['ok'] });
    const ad = new RecordedAdapter(line + '\n' + line.replace('0.1', '0.2'));
    expect(ad.allSamples().every((s) => s.source === 'synthetic-fixture')).toBe(true);
  });
});

describe('synthetic data is always synthetic-fixture', () => {
  it.each(['oscillation', 'linear', 'pendulum-pass', 'depth-scene'] as const)('generateSynthetic(%s)', (kind) => {
    const s = generateSynthetic({ kind, noiseMm: 3, seed: 5 } as any, 0, 120);
    expect(s.length).toBeGreaterThan(0);
    expect(s.every((x) => x.source === 'synthetic-fixture' && x.clockDomain === 'fixture')).toBe(true);
  });

  it('the synthetic adapter declares synthetic-fixture and a synthetic transport', () => {
    const ad = new SyntheticAdapter({ kind: 'pendulum-pass' });
    expect(ad.source).toBe('synthetic-fixture');
    expect(ad.describe().transport).toBe('synthetic');
  });

  it('a run refuses samples or adapters whose source differs from the run source', () => {
    const rm = newRun('physical-live');
    const synth = generateSynthetic({ kind: 'linear' }, 0, 3);
    expect(() => rm.ingest(synth)).toThrow();
    expect(rm.samples().length).toBe(0);
    expect(() => rm.attach(new SyntheticAdapter({ kind: 'linear' }) as any)).toThrow();
  });
});

function report(): CompileReport {
  return compile(loadExperiment(HERO), { station: devStation(), registry: REGISTRY });
}

function newRun(source: Sample['source'] = 'physical-live') {
  let n = 0;
  const rm = new RunManager({ id: () => `id-${n++}`, clock: () => new Date('2026-12-04T12:00:00Z') });
  rm.createRun({ manifest: loadExperiment(HERO), report: report(), station: devStation(), source });
  return rm;
}

const sample = (t: number, value: number, seq?: number, quality: Sample['quality'] = ['ok']): Sample => ({
  stationId: 'ref-station', channelId: 'tof.min_distance', t, clockDomain: 'host-monotonic', value, unit: 'mm', source: 'physical-live', quality,
  ...(seq !== undefined ? { seq } : {}),
});

describe('RunManager ingest flags', () => {
  it('duplicate seq is stored (append-only) but flagged and left out of analysis', () => {
    const rm = newRun();
    rm.ingest([sample(0, 100, 1), sample(0.1, 101, 2), sample(0.1, 101, 2), sample(0.2, 102, 3)]);
    const all = rm.samples();
    expect(all.length).toBe(4);
    expect(all[2]!.quality).toContain('duplicate');
    expect(all.filter((s) => s.quality.includes('duplicate')).length).toBe(1);
    expect(rm.quality().duplicates).toBe(1);
  });

  it('clock regression is flagged', () => {
    const rm = newRun();
    rm.ingest([sample(1.0, 100, 1), sample(1.1, 100, 2), sample(0.9, 100, 3), sample(1.2, 100, 4)]);
    const q = rm.samples().map((s) => s.quality);
    expect(q[2]).toContain('clock-regression');
    expect(q[3]).not.toContain('clock-regression');
  });

  it('a seq jump marks gap-before', () => {
    const rm = newRun();
    rm.ingest([sample(0, 1, 10), sample(0.1, 1, 11), sample(0.5, 1, 15)]);
    expect(rm.samples()[2]!.quality).toContain('gap-before');
  });

  it('input sample objects are never mutated', () => {
    const rm = newRun();
    const s = sample(0, 1, 1);
    const copy = structuredClone(s);
    rm.ingest([s, { ...s }]);
    expect(s).toEqual(copy);
  });
});

describe('interruption mid-trial', () => {
  it('keeps every sample, adds no fill, flags the gap, and records a revision', () => {
    const rm = newRun();
    rm.onStationStatus({ state: 'ready', stale: false, at: 0 } as any);
    const trial = rm.startTrial({ conditions: { length: 0.4 } });
    const before = [0, 0.1, 0.2, 0.3, 0.4].map((t, i) => sample(t, 100 + i, i + 1));
    rm.ingest(before);
    rm.onStationStatus({ state: 'interrupted', stale: false, at: 1, detail: 'cable pulled' } as any);
    const rec = rm.record!;
    const t1 = rec.trials.find((t) => t.id === trial.id)!;
    expect(t1.state).toBe('interrupted');
    expect(rm.trialSamples(trial.id).map((s) => s.t)).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
    expect(rec.revisions.some((r) => /interrupted/i.test(r.note))).toBe(true);
    expect(() => rm.startTrial()).toThrow();

    rm.onStationStatus({ state: 'ready', stale: false, at: 5 } as any);
    const t2 = rm.startTrial({ conditions: { length: 0.4 } });
    rm.ingest([sample(5.0, 200, 50), sample(5.1, 201, 51)]);
    rm.stopTrial();
    const all = rm.samples();
    expect(all.map((s) => s.t)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 5.0, 5.1]); // nothing between 0.4 and 5.0
    expect(all[5]!.quality).toContain('gap-before');
    expect(rm.trialSamples(t2.id).length).toBe(2);
  });

  it('analysis of an interrupted trial uses only real samples (no interpolated fill)', () => {
    const m = loadExperiment(HERO);
    const rm = newRun();
    rm.onStationStatus({ state: 'ready', stale: false, at: 0 } as any);
    rm.startTrial({ conditions: { length: 0.4 } });
    rm.ingest([0, 0.1, 0.2, 0.3].map((t, i) => sample(t, i === 2 ? 32767 : 300, i + 1, i === 2 ? ['out-of-range', 'invalid'] : ['ok'])));
    rm.onStationStatus({ state: 'interrupted', stale: false, at: 1 } as any);
    const res = executeAnalysis(m, report(), rm.samples(), rm.record!.trials);
    const json = JSON.stringify(res.derived);
    expect(json).not.toContain('32767');
    expect(json).not.toMatch(/interpolat/i);
  });
});
