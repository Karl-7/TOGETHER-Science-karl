import { describe, expect, it } from 'vitest';
import type { Sample } from '@together/protocol';
import { quality, samplesCsv, type LabTrial } from './notebook';

const s = (t: number, value: number, q: Sample['quality'] = ['ok']): Sample => ({ stationId: 'st', channelId: 'tof.min_distance', t, clockDomain: 'host-monotonic', value, unit: 'mm', source: 'synthetic-fixture', quality: q });

const trial = (samples: Sample[]): LabTrial => ({
  id: 'a', index: 1, conditions: { length: 0.5 }, manual: {}, startedAt: '', state: 'completed', source: 'synthetic-fixture', station: null,
  t0: samples[0]!.t, samples, derived: {}, results: [], notes: [], analysisBy: 'lab',
});

describe('notebook', () => {
  it('counts gaps and invalid samples without changing them', () => {
    const q = quality([s(10, 1), s(10.1, 2), s(10.2, 32767, ['out-of-range']), s(11.5, 3), s(11.6, 4)]);
    expect(q.samples).toBe(5);
    expect(q.invalid).toBe(1);
    expect(q.gaps).toBe(1);
  });
  it('exports samples as CSV relative to trial start with conditions', () => {
    const csv = samplesCsv([trial([s(10, 180), s(10.1, 181, ['out-of-range'])])]).trim().split('\n');
    expect(csv[0]).toBe('trial,source,length,t_s,channel,value,unit,quality');
    expect(csv[2]).toBe('1,synthetic-fixture,0.5,0.100,tof.min_distance,181,mm,out-of-range');
  });
});
