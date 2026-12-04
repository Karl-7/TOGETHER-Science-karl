import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildKeyMapping, createStats, LineSplitter, loadModuleDescriptors, normalizeAtechPacket, RecordedAdapter } from '../src';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

describe('recorded Sample lines keep their own source label', () => {
  const line = (t: number, source: string) => JSON.stringify({ stationId: 'x', channelId: 'tof.min_distance', t, clockDomain: 'fixture', value: 100, unit: 'mm', source, quality: ['ok'] });

  it('synthetic Sample lines stay synthetic-fixture and make the station a rehearsal', () => {
    const a = new RecordedAdapter([line(0.1, 'synthetic-fixture'), line(0.2, 'synthetic-fixture')].join('\n'));
    expect(a.allSamples().map((s) => s.source)).toEqual(['synthetic-fixture', 'synthetic-fixture']);
    expect(a.source).toBe('synthetic-fixture');
    expect(a.describe().label).toBe('Rehearsal: synthetic');
  });

  it('a mixed file never relabels a sample, and the station takes the synthetic label', () => {
    const a = new RecordedAdapter([line(0.1, 'physical-recorded'), line(0.2, 'synthetic-fixture')].join('\n'));
    expect(a.allSamples().map((s) => s.source)).toEqual(['physical-recorded', 'synthetic-fixture']);
    expect(a.source).toBe('synthetic-fixture');
  });
});

describe('LineSplitter cap', () => {
  it('drops an over-long line that arrives whole in one chunk', () => {
    const sp = new LineSplitter(100);
    expect(sp.push('x'.repeat(500) + '\n{"ok":1}\n')).toEqual(['{"ok":1}']);
    expect(sp.overflow).toBe(1);
    expect(sp.push('y'.repeat(100) + '\n')).toEqual(['y'.repeat(100)]); // exactly at the cap is kept
  });
});

describe('units come from the registry', () => {
  const aht = loadModuleDescriptors([JSON.parse(readFileSync(root('registry/modules/aht20.json'), 'utf8'))]);
  const mapping = buildKeyMapping(aht.modules);
  const pkt = (unit: string) => ({ type: 'event', payload: { event_type: 'sensor', key: 'aht20_temperature', value: 21.4, unit, source: 'aht20' } });

  it('wire "C" becomes degC, keeps the wire unit in raw, and the mismatch is flagged once', () => {
    expect(aht.errors).toEqual([]);
    const stats = createStats();
    const logs: string[] = [];
    const ctx = { stationId: 's', source: 'physical-live' as const, t: 0, clockDomain: 'host-monotonic' as const, mapping, stats, log: (_l: string, m: string) => logs.push(m) };
    const [s] = normalizeAtechPacket(pkt('C'), ctx);
    normalizeAtechPacket(pkt('C'), ctx);
    expect(s).toMatchObject({ channelId: 'climate.temperature', unit: 'degC', value: 21.4 });
    expect((s!.raw as { payload: { unit: string } }).payload.unit).toBe('C');
    expect(stats.unitMismatches).toEqual({ aht20_temperature: { wire: 'C', registry: 'degC', count: 2 } });
    expect(logs).toHaveLength(1);
  });

  it('a matching wire unit is not flagged', () => {
    const stats = createStats();
    normalizeAtechPacket(pkt('degC'), { stationId: 's', source: 'physical-live', t: 0, clockDomain: 'host-monotonic', mapping, stats });
    expect(stats.unitMismatches).toEqual({});
  });
});
