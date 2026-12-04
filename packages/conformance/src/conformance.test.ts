import { describe, expect, it } from 'vitest';
import type { ModuleDescriptor } from '@together/protocol';
import { manifest } from '../../compiler/src/testkit';
import { checkCapture, checkDescriptor, coverageImpact, rateFromTimes, renderReport } from './index';

const SENSOR: ModuleDescriptor = {
  id: 'distance_sensor',
  vendor: 'Atech',
  name: 'Distance sensor',
  ports: 1,
  channels: [
    {
      id: 'tof.min_distance',
      label: 'Nearest distance',
      quantity: { kind: 'length', unit: 'mm' },
      shape: 'scalar',
      range: [0, 4000],
      resolution: 1,
      rateHz: 10,
      calibrationRequired: false,
      evidence: 'measured-on-configuration',
      cautions: [],
    },
  ],
  eventKeys: { 'tof.min_distance': '<instance>_min_distance' },
  status: 'tested',
  notes: [],
};

interface Row { host_t: number; seq: number; packet: unknown }

/** 10 Hz synthetic capture in the recorder's line format. */
function rows(n = 200, key = 'distance_min_distance'): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    host_t: i / 10,
    seq: 1000 + i,
    packet: { type: 'event', payload: { event_type: 'sensor', key, value: 100 + (i % 50), unit: 'mm', source: 'distance_sensor' } },
  }));
}
const ndjson = (lines: (Row | string)[]) => lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
const synthetic = { sourceKind: 'synthetic-fixture' as const };

describe('checkCapture', () => {
  it('passes a perfect synthetic capture and measures it exactly', () => {
    const r = checkCapture(SENSOR, ndjson(rows()), synthetic);
    expect(r.verdict).toBe('pass');
    expect(r.summary.fail + r.summary.warn).toBe(0);
    const m = r.channels[0]!;
    expect(m.samples).toBe(200);
    expect(m.rate!.hz).toBeCloseTo(10, 6);
    expect(m.rate!.ci95[0]).toBeLessThanOrEqual(10);
    expect(m.rate!.ci95[1]).toBeGreaterThanOrEqual(10);
    expect(m.rate!.ci95[1] - m.rate!.ci95[0]).toBeLessThan(0.01);
    expect(m.intervalMs!.p50).toBeCloseTo(100, 6);
    expect(m.gaps.count).toBe(0);
    expect(m.values).toMatchObject({ min: 100, max: 149, outsideDeclared: 0 });
    expect(r.counts).toMatchObject({ malformed: 0, duplicates: 0, backlogDropped: 0, unknownKeys: {} });
    expect(r.counts.sequence).toMatchObject({ first: 1000, last: 1199, missing: 0, regressions: 0 });
    expect(r.capture.sourceKind).toBe('synthetic-fixture');
    expect(r.notes[0]).toMatch(/Synthetic fixture/);
    // Only capture checks of measured channels carry measured-on-configuration.
    for (const c of r.checks) expect(c.evidence).toBe(c.id.startsWith('descriptor.') ? 'documented' : 'measured-on-configuration');
    expect(renderReport(r)).toMatch(/Verdict:\s+PASS/);
  });

  it('counts injected malformed lines, duplicates, unknown keys and gaps exactly', () => {
    const base = rows();
    base[30] = { ...base[30]!, packet: { type: 'event', payload: { event_type: 'sensor', key: 'mystery_value', value: 1 } } };
    const kept = base.filter((_, i) => !(i >= 50 && i <= 54) && !(i >= 120 && i <= 122)); // 600 ms and 400 ms holes
    const lines: (Row | string)[] = [];
    kept.forEach((row, i) => {
      lines.push(row);
      if (i === 10 || i === 11) lines.push(row); // repeated delivery
      if (i === 70) lines.push('not json', '{"host_t": 7.05, "seq":', '[1, 2]');
    });
    const r = checkCapture(SENSOR, ndjson(lines), synthetic);
    expect(r.counts.malformed).toBe(3);
    expect(r.counts.duplicates).toBe(2);
    expect(r.counts.unknownKeys).toEqual({ mystery_value: 1 });
    expect(r.counts.sequence.missing).toBe(8);
    const m = r.channels[0]!;
    expect(m.samples).toBe(200 - 8 - 1);
    expect(m.gaps.count).toBe(2);
    expect(m.gaps.longestMs).toBe(600);
    const status = (id: string) => r.checks.find((c) => c.id === id)!.status;
    expect(status('capture.parse')).toBe('fail'); // 3 of 197 lines > 1 %
    expect(status('capture.duplicates')).toBe('warn');
    expect(status('capture.unknown-keys')).toBe('warn');
    expect(status('capture.sequence')).toBe('warn');
    expect(status('capture.gaps.tof.min_distance')).toBe('warn');
  });

  it('flags out-of-range sentinels, clock regressions and a feed history block', () => {
    const base = rows(60);
    base[20]!.packet = { type: 'event', payload: { event_type: 'sensor', key: 'distance_min_distance', value: 32767, unit: 'mm' } };
    const swapped = [...base];
    [swapped[40], swapped[41]] = [swapped[41]!, swapped[40]!];
    const history = [0, 1, 2].map((i) => ({ host_t: -1, seq: 990 + i, packet: base[0]!.packet }));
    const r = checkCapture(SENSOR, ndjson([...history, ...swapped]), synthetic);
    expect(r.counts.backlogDropped).toBe(3);
    expect(r.counts.clock.regressions).toBe(1);
    expect(r.counts.sequence.regressions).toBe(1);
    expect(r.channels[0]!.outOfRange.count).toBe(1);
    expect(r.channels[0]!.values!.max).toBe(149); // the sentinel is never a value
    expect(r.checks.find((c) => c.id === 'capture.clock')!.status).toBe('fail');
    expect(r.verdict).toBe('fail');
  });

  it('fails a measured rate claim that the capture does not reproduce, and marks unexercised channels unknown', () => {
    const slow = rows(40).map((row, i) => ({ ...row, host_t: i / 2 }));
    const desc: ModuleDescriptor = {
      ...SENSOR,
      channels: [...SENSOR.channels, { ...SENSOR.channels[0]!, id: 'tof.zones', shape: 'grid', gridShape: [8, 8], evidence: 'documented', rateHz: 15 }],
      eventKeys: { ...SENSOR.eventKeys, 'tof.zones': '<instance>_zones' },
    };
    const r = checkCapture(desc, ndjson(slow), synthetic);
    const rate = r.checks.find((c) => c.id === 'capture.rate.tof.min_distance')!;
    expect(rate.status).toBe('fail');
    expect(r.channels[0]!.rate!.hz).toBeCloseTo(2, 6);
    expect(r.notExercised).toEqual(['tof.zones']);
    expect(r.checks.find((c) => c.id === 'capture.exercised.tof.zones')).toMatchObject({ status: 'warn', evidence: 'unknown' });
  });
});

describe('checkDescriptor', () => {
  it('passes a sound description', () => {
    expect(checkDescriptor(SENSOR).verdict).toBe('pass');
  });

  it('fails a unit that does not parse or does not fit the quantity kind', () => {
    const bad = (unit: string) => checkDescriptor({ ...SENSOR, channels: [{ ...SENSOR.channels[0]!, quantity: { kind: 'length', unit } }] });
    for (const unit of ['furlongs', 'm/s', 'gn']) {
      const r = bad(unit);
      expect(r.verdict).toBe('fail');
      expect(r.checks.find((c) => c.id === 'descriptor.unit.tof.min_distance')!.status).toBe('fail');
    }
    expect(checkCapture({ ...SENSOR, channels: [{ ...SENSOR.channels[0]!, quantity: { kind: 'length', unit: 'furlongs' } }] }, ndjson(rows()), synthetic).verdict).toBe('fail');
  });

  it('fails schema errors, duplicate or unnamespaced ids, insane ranges and orphan event keys', () => {
    expect(checkDescriptor({ id: 'x' }).checks[0]).toMatchObject({ id: 'descriptor.schema', status: 'fail' });
    const ch = SENSOR.channels[0]!;
    const r = checkDescriptor({ ...SENSOR, channels: [ch, ch, { ...ch, id: 'Distance', range: [10, 5] }], eventKeys: { 'tof.min_distance': '<instance>_min_distance', 'tof.nothing': '<instance>_x' } });
    const failed = r.checks.filter((c) => c.status === 'fail').map((c) => c.id);
    expect(failed).toEqual(expect.arrayContaining(['descriptor.channel-ids', 'descriptor.ranges.Distance', 'descriptor.event-keys']));
  });

  it('requires cautions for known pitfalls', () => {
    const accel = { ...SENSOR.channels[0]!, id: 'imu.accel', label: 'Acceleration', quantity: { kind: 'acceleration-g' as const, unit: 'g0' }, shape: 'vector3' as const, range: [-2, 2] as [number, number], cautions: [] };
    const die = { ...SENSOR.channels[0]!, id: 'imu.die_temperature', label: 'Chip temperature', quantity: { kind: 'temperature' as const, unit: 'degC' }, range: [-40, 85] as [number, number], cautions: [] };
    const mic = { ...SENSOR.channels[0]!, id: 'mic.level', label: 'Level', quantity: { kind: 'signal-level' as const, unit: 'counts' }, range: [0, 32767] as [number, number], cautions: [] };
    const without = checkDescriptor({ ...SENSOR, id: 'imu', channels: [accel, die, mic], eventKeys: {} });
    const pit = without.checks.filter((c) => c.id.startsWith('descriptor.caution.'));
    expect(pit.map((c) => [c.id, c.status])).toEqual([
      ['descriptor.caution.die-temperature.imu.die_temperature', 'fail'],
      ['descriptor.caution.accel-gravity.imu.accel', 'fail'],
      ['descriptor.caution.uncalibrated-mic.mic.level', 'fail'],
    ]);
    const withCautions = checkDescriptor({
      ...SENSOR,
      id: 'imu',
      channels: [
        { ...accel, cautions: ['Includes gravity: about 1 g at rest.'] },
        { ...die, cautions: ['Die temperature is not room temperature.'] },
        { ...mic, cautions: ['Uncalibrated RMS count, not dB SPL.'] },
      ],
      eventKeys: {},
    });
    expect(withCautions.checks.filter((c) => c.id.startsWith('descriptor.caution.')).every((c) => c.status === 'pass')).toBe(true);
  });
});

describe('coverageImpact', () => {
  const catalog = [manifest()]; // needs tof.min_distance at >= 5 Hz

  it('lists the experiments a module makes runnable', () => {
    const im = coverageImpact(SENSOR, catalog, []);
    expect(im.unlocked.map((u) => u.experimentId)).toEqual(['kinematics.cart-distance']);
    expect(im.rates).toBe('declared');
  });

  it('uses measured rates when given a report, so an unmet rate claim unlocks nothing', () => {
    const slow = rows(40).map((row, i) => ({ ...row, host_t: i / 2 }));
    const report = checkCapture(SENSOR, ndjson(slow), synthetic);
    const im = coverageImpact(SENSOR, catalog, [], { report });
    expect(im.rates).toBe('measured');
    expect(im.unlocked).toEqual([]);
    expect(im.stillBlocked[0]!.experimentId).toBe('kinematics.cart-distance');
  });
});

describe('rateFromTimes', () => {
  it('needs three distinct times', () => {
    expect(rateFromTimes([0, 1])).toBeNull();
    expect(rateFromTimes([1, 1, 1])).toBeNull();
  });
});
