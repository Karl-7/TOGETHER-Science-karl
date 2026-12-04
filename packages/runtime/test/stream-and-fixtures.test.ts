import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridValue, Sample } from '@together/protocol';
import {
  buildKeyMapping, buildProfile, createStats, DeviceClock, loadModuleDescriptors, normalizeAtechPacket, RecordedAdapter, RunManager,
  type NormalizeContext,
} from '../src';
import { manifest, report } from './helpers';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const registry = loadModuleDescriptors([JSON.parse(readFileSync(root('registry/modules/distance_sensor.json'), 'utf8'))]);
const mapping = buildKeyMapping(registry.modules);

const ctx = (over: Partial<NormalizeContext> = {}): NormalizeContext => ({
  stationId: 's1', source: 'physical-live', t: 99, clockDomain: 'host-monotonic', seq: 7, mapping, ...over,
});
const zonesPkt = (frame: number, tMs: number, values: number[], status: number[]) => ({
  type: 'event', payload: { event_type: 'sensor', key: 'tof_zones', value: values, status, rows: 8, cols: 8, unit: 'mm', frame, t_ms: tMs, source: 'distance_sensor' },
});
const minPkt = (frame: number, tMs: number, value: number) => ({
  type: 'event', payload: { event_type: 'sensor', key: 'tof_min_distance', value, unit: 'mm', frame, t_ms: tMs, source: 'distance_sensor' },
});

describe('stream-tof packets', () => {
  it('the registry descriptor parses and maps tof_zones / tof_min_distance', () => {
    expect(registry.errors).toEqual([]);
    expect(mapping.resolve('tof_zones', 'distance_sensor')?.channelId).toBe('tof.zones');
    expect(mapping.resolve('tof_min_distance', 'distance_sensor')?.channelId).toBe('tof.min_distance');
  });

  it('uses t_ms as device-monotonic time and frame as seq', () => {
    const [s] = normalizeAtechPacket(minPkt(412, 27731, 183), ctx());
    expect(s).toMatchObject({ channelId: 'tof.min_distance', value: 183, t: 27.731, clockDomain: 'device-monotonic', seq: 412, quality: ['ok'] });
  });

  it('nulls zones whose status is not 5 or 9, and zero distances', () => {
    const values = Array.from({ length: 64 }, (_, i) => 100 + i);
    values[3] = 0;
    const status = Array.from({ length: 64 }, (_, i) => (i === 0 ? 255 : i === 1 ? 4 : i === 2 ? 9 : 5));
    const [s] = normalizeAtechPacket(zonesPkt(1, 1000, values, status), ctx());
    const g = s!.value as GridValue;
    expect(s!.channelId).toBe('tof.zones');
    expect(g.values.slice(0, 5)).toEqual([null, null, 102, null, 104]);
    expect(g.values.filter((v) => v === null)).toHaveLength(3);
    const stats = createStats();
    expect(normalizeAtechPacket(zonesPkt(1, 1000, values, [5, 5]), ctx({ stats }))).toEqual([]); // status length mismatch
    expect(stats.malformed).toBe(1);
  });

  it('unwraps the 32-bit millis rollover but keeps a board restart visible', () => {
    const c = new DeviceClock();
    expect(c.toSeconds(2 ** 32 - 50)).toBeCloseTo((2 ** 32 - 50) / 1000, 6);
    expect(c.toSeconds(30)).toBeCloseTo((2 ** 32 + 30) / 1000, 6);
    expect(c.wraps).toBe(1);
    expect(c.toSeconds(10)).toBeCloseTo((2 ** 32 + 10) / 1000, 6); // small step back: not a wrap
    expect(c.wraps).toBe(1);
    const deviceClock = new DeviceClock();
    const a = normalizeAtechPacket(minPkt(1, 2 ** 32 - 20, 100), ctx({ deviceClock }))[0]!;
    const b = normalizeAtechPacket(minPkt(2, 47, 101), ctx({ deviceClock }))[0]!;
    expect(b.t - a.t).toBeCloseTo(0.067, 6);
  });

  it('frame numbers drive gap, duplicate and restart flags in the run', () => {
    const rm = new RunManager();
    rm.createRun({ manifest: manifest(), report: report(), station: buildProfile({ stationId: 's1', label: 'b', transport: 'web-serial' }), source: 'physical-live' });
    const deviceClock = new DeviceClock();
    const n = (p: unknown) => normalizeAtechPacket(p, ctx({ deviceClock }));
    const stored = rm.ingest([
      ...n(minPkt(10, 1000, 100)),
      ...n(minPkt(10, 1000, 100)), // repeated frame
      ...n(minPkt(11, 1067, 101)),
      ...n(minPkt(14, 1267, 102)), // frames 12-13 skipped
      ...n(minPkt(1, 50, 103)), // board restarted: counter and clock reset
      ...n(minPkt(2, 117, 104)),
    ]);
    expect(stored.map((s: Sample) => s.quality)).toEqual([
      ['ok'], ['duplicate'], ['ok'], ['gap-before'], ['gap-before', 'clock-regression'], ['ok'],
    ]);
  });
});

describe('synthetic fixture files', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('skips the fixture-header, exposes its metadata and labels samples synthetic-fixture', async () => {
    const text = readFileSync(root('experiments/mechanics.pendulum-period/fixtures/synthetic-pendulum-L0.40.ndjson'), 'utf8');
    const a = new RecordedAdapter(text, { now: () => Date.now() });
    expect(a.fixture).toMatchObject({ source: 'synthetic-fixture', label: expect.stringMatching(/synthetic/i), truth: { periodS: 1.2709 } });
    expect(a.source).toBe('synthetic-fixture');
    expect(a.describe().label).toBe('Rehearsal: synthetic');
    expect(a.backlogDropped).toBe(0);
    expect(a.stats.malformed).toBe(0);
    const all = a.allSamples();
    expect(all.length).toBe(text.trim().split('\n').length - 1);
    expect(all.every((s) => s.source === 'synthetic-fixture' && s.clockDomain === 'fixture')).toBe(true);

    const got: Sample[] = [];
    a.onSamples((s) => got.push(...s));
    await a.connect();
    await a.start([]);
    vi.advanceTimersByTime(60_000);
    expect(got).toHaveLength(all.length);
    expect(got.every((s) => s.source === 'synthetic-fixture')).toBe(true);
  });

  it('plain recordings stay physical-recorded with no fixture metadata', () => {
    const a = new RecordedAdapter(readFileSync(root('fixtures/recorded/2026-12-04-distance-min-static.ndjson'), 'utf8'));
    expect(a.fixture).toBeUndefined();
    expect(a.source).toBe('physical-recorded');
  });

  it('a live stream ignores a fixture-header packet like a boot packet', () => {
    const stats = createStats();
    expect(normalizeAtechPacket({ type: 'fixture-header', payload: { source: 'synthetic-fixture' } }, ctx({ stats }))).toEqual([]);
    expect(stats.ignored).toBe(1);
  });
});
