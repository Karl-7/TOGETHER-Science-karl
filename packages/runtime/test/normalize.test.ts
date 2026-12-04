import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Sample as SampleSchema, type GridValue } from '@together/protocol';
import { buildKeyMapping, createStats, LineSplitter, normalizeAtechPacket, parseLine, type NormalizeContext } from '../src';

const FIXTURE = fileURLToPath(new URL('../../../fixtures/recorded/2026-12-04-distance-min-static.ndjson', import.meta.url));

const ctx = (over: Partial<NormalizeContext> = {}): NormalizeContext => ({
  stationId: 's1', source: 'physical-live', t: 1.5, clockDomain: 'host-monotonic', ...over,
});

const ev = (key: string, value: unknown, extra: Record<string, unknown> = {}) => ({
  type: 'event', payload: { event_type: 'sensor', key, value, unit: 'mm', source: 'distance_sensor', ...extra },
});

describe('normalizeAtechPacket', () => {
  it('normalizes every line of the real recorded capture', () => {
    const stats = createStats();
    const lines = readFileSync(FIXTURE, 'utf8').split(/\r?\n/).filter(Boolean);
    const samples = lines.flatMap((line) => {
      const row = parseLine(line, stats) as { host_t: number; seq: number; packet: unknown };
      return normalizeAtechPacket(row.packet, ctx({ source: 'physical-recorded', t: row.host_t, seq: row.seq, stats }));
    });
    expect(lines.length).toBe(189);
    expect(samples).toHaveLength(189);
    expect(stats.malformed).toBe(0);
    expect(Object.keys(stats.unknownKeys)).toEqual([]);
    for (const s of samples) {
      expect(SampleSchema.safeParse(s).success).toBe(true);
      expect(s.channelId).toBe('tof.min_distance');
      expect(s.unit).toBe('mm');
      expect(s.source).toBe('physical-recorded');
    }
    // The static scene ends with the target at 3-4 mm.
    expect(samples.slice(-20).every((s) => s.value === 3 || s.value === 4)).toBe(true);
  });

  it('maps distance_min_distance to tof.min_distance and keeps the packet as raw', () => {
    const p = ev('distance_min_distance', 18);
    const [s] = normalizeAtechPacket(p, ctx({ seq: 7 }));
    expect(s).toMatchObject({ channelId: 'tof.min_distance', value: 18, unit: 'mm', t: 1.5, seq: 7, quality: ['ok'], source: 'physical-live' });
    expect(s!.raw).toBe(p);
  });

  it('flags 32767 as out-of-range and invalid, keeping the raw value', () => {
    const [s] = normalizeAtechPacket(ev('distance_min_distance', 32767), ctx());
    expect(s!.value).toBe(32767);
    expect(s!.quality).toEqual(['out-of-range', 'invalid']);
  });

  it('resolves keys without a source field (fast packets) and the documented instance name', () => {
    expect(normalizeAtechPacket({ type: 'event', payload: { event_type: 'sensor', key: 'distance_min_distance', value: 5, unit: 'mm', fast: true } }, ctx())[0]?.channelId).toBe('tof.min_distance');
    expect(normalizeAtechPacket(ev('distance_sensor_min_distance', 5), ctx())[0]?.channelId).toBe('tof.min_distance');
  });

  it('accepts 8x8 zones as a 64-array or {rows, cols, values}, nulling invalid zones', () => {
    const flat = Array.from({ length: 64 }, (_, i) => (i === 0 ? 32767 : i === 1 ? -1 : 100 + i));
    const [a] = normalizeAtechPacket(ev('distance_zones', flat), ctx());
    const g = a!.value as GridValue;
    expect(a!.channelId).toBe('tof.zones');
    expect([g.rows, g.cols]).toEqual([8, 8]);
    expect(g.values.slice(0, 3)).toEqual([null, null, 102]);
    expect(a!.quality).toEqual(['ok']);

    const [b] = normalizeAtechPacket(ev('distance_zones', { rows: 4, cols: 4, values: Array(16).fill(32767) }), ctx());
    expect((b!.value as GridValue).values.every((v) => v === null)).toBe(true);
    expect(b!.quality).toEqual(['out-of-range']);

    const stats = createStats();
    expect(normalizeAtechPacket(ev('distance_zones', [1, 2, 3]), ctx({ stats }))).toEqual([]);
    expect(stats.malformed).toBe(1);
  });

  it('logs unknown keys once and counts them, without throwing', () => {
    const stats = createStats();
    const logs: string[] = [];
    const log = (_l: string, m: string) => logs.push(m);
    for (let i = 0; i < 3; i++) expect(normalizeAtechPacket(ev('mystery_value', 1, { source: 'mystery' }), ctx({ stats, log }))).toEqual([]);
    expect(stats.unknownKeys).toEqual({ mystery_value: 3 });
    expect(logs).toHaveLength(1);
  });

  it('ignores boot packets and counts malformed ones', () => {
    const stats = createStats();
    expect(normalizeAtechPacket({ type: 'boot', fw: 'x' }, ctx({ stats }))).toEqual([]);
    expect(normalizeAtechPacket({ type: 'event' }, ctx({ stats }))).toEqual([]);
    expect(normalizeAtechPacket(null, ctx({ stats }))).toEqual([]);
    expect(normalizeAtechPacket(ev('distance_min_distance', 'abc'), ctx({ stats }))).toEqual([]);
    expect(stats).toMatchObject({ ignored: 1, malformed: 3 });
    expect(parseLine('{"type":"ev', stats)).toBeUndefined();
    expect(stats.malformed).toBe(4);
  });

  it('uses registry eventKeys from module descriptors', () => {
    const mapping = buildKeyMapping([{
      id: 'icm40608', vendor: 'Atech', name: 'IMU', ports: 1, status: 'documented-untested', notes: [],
      channels: [{ id: 'imu.accel_x', label: 'ax', quantity: { kind: 'acceleration', unit: 'm/s^2' }, shape: 'scalar', calibrationRequired: false, evidence: 'documented', cautions: [] }],
      eventKeys: { 'imu.accel_x': '<instance>_accel_x' },
    }]);
    const [s] = normalizeAtechPacket(ev('imu_accel_x', 9.8, { unit: 'm/s^2', source: 'icm40608' }), ctx({ mapping }));
    expect(s).toMatchObject({ channelId: 'imu.accel_x', value: 9.8, unit: 'm/s^2' });
    // default distance mapping still present
    expect(normalizeAtechPacket(ev('distance_min_distance', 1), ctx({ mapping }))).toHaveLength(1);
  });
});

describe('LineSplitter', () => {
  it('keeps partial lines until the newline arrives and strips CR', () => {
    const sp = new LineSplitter();
    expect(sp.push('{"a":1}\r\n{"b"')).toEqual(['{"a":1}']);
    expect(sp.push(':2}')).toEqual([]);
    expect(sp.push('\n\n{"c":3}\n')).toEqual(['{"b":2}', '{"c":3}']);
    expect(sp.flush()).toBeUndefined();
  });

  it('drops an overlong line and resynchronizes on the next newline', () => {
    const sp = new LineSplitter(10);
    expect(sp.push('x'.repeat(25))).toEqual([]);
    expect(sp.push('yyy\n{"ok":1}\n')).toEqual(['{"ok":1}']);
    expect(sp.overflow).toBe(1);
  });
});
