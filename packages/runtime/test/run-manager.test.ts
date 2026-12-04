import { describe, expect, it, vi } from 'vitest';
import { buildProfile, exportRun, MemoryRunStore, RunManager, SyntheticAdapter } from '../src';
import { manifest, report, sample } from './helpers';

const station = buildProfile({ stationId: 's1', label: 'Bench', transport: 'bridge-ws' });

function setup(opts: ConstructorParameters<typeof RunManager>[0] = {}) {
  let n = 0;
  const rm = new RunManager({ id: () => `id${++n}`, clock: () => new Date('2026-12-04T22:00:00Z'), ...opts });
  rm.createRun({ manifest: manifest(), report: report(), station, source: 'physical-live' });
  return rm;
}

describe('RunManager', () => {
  it('records trials with conditions and manual measurements', () => {
    const rm = setup();
    const t = rm.startTrial({ conditions: { length: 0.5 } });
    rm.ingest([sample(0, 100, { seq: 1 }), sample(0.5, 110, { seq: 2 })]);
    const done = rm.stopTrial({ length: { value: 0.5, unit: 'm', instrument: 'tape measure' } });
    expect(done).toMatchObject({ id: t.id, state: 'completed', sampleRange: [0, 2], conditions: { length: 0.5 } });
    expect(done.manual.length).toEqual({ value: 0.5, unit: 'm', instrument: 'tape measure' });
    expect(rm.trialSamples(t.id).map((s) => s.value)).toEqual([100, 110]);
    expect(rm.trialSamples(t.id)[0]!.runId).toBe(rm.record!.runId);
  });

  it('interrupts the trial on disconnect, keeps samples and never fills the gap', () => {
    const rm = setup();
    rm.onStationStatus({ state: 'ready', stale: false, at: 0 });
    const t = rm.startTrial({ conditions: { length: 0.5 } });
    rm.ingest([sample(0, 100, { seq: 1 }), sample(0.5, 101, { seq: 2 })]);
    rm.onStationStatus({ state: 'interrupted', detail: 'Board unplugged', stale: false, at: 0 });
    expect(rm.record!.trials[0]).toMatchObject({ id: t.id, state: 'interrupted', sampleRange: [0, 2] });
    expect(rm.record!.state).toBe('interrupted');
    expect(rm.record!.revisions.at(-1)!.note).toMatch(/interrupted: Board unplugged/);
    expect(() => rm.startTrial()).toThrow(/not connected/);

    rm.onStationStatus({ state: 'recording', stale: false, at: 1 });
    rm.ingest([sample(5, 102, { seq: 3 })]);
    const all = rm.samples();
    expect(all).toHaveLength(3); // nothing invented for the 0.5..5 s gap
    expect(all[2]!.quality).toContain('gap-before');
    expect(rm.record!.trials[0]!.sampleRange).toEqual([0, 2]); // the interrupted trial does not absorb later samples
  });

  it('flags duplicates, sequence gaps and clock regressions without dropping or editing input', () => {
    const rm = setup();
    const a = sample(1, 100, { seq: 10 });
    const stored = rm.ingest([a, sample(1, 100, { seq: 10 }), sample(1.2, 101, { seq: 13 }), sample(0.9, 99, { seq: 14 })]);
    expect(stored.map((s) => s.quality)).toEqual([['ok'], ['duplicate'], ['gap-before'], ['clock-regression']]);
    expect(a.quality).toEqual(['ok']); // input object untouched
    const q = rm.quality();
    expect(q).toMatchObject({ samples: 4, duplicates: 1, clockRegressions: 1, gaps: 1 });
    expect(rm.samples()).toHaveLength(4);
  });

  it('computes observed rate from usable samples and keeps a bounded live buffer', () => {
    const rm = setup({ liveBufferSize: 5 });
    rm.ingest(Array.from({ length: 21 }, (_, i) => sample(i * 0.1, 100 + i, { seq: i + 1 })));
    rm.ingest([sample(2.1, 32767, { seq: 22, quality: ['out-of-range', 'invalid'] })]);
    const q = rm.quality();
    expect(q.observedRateHz).toBeCloseTo(10, 6);
    expect(q.invalid).toBe(1);
    expect(rm.liveBuffer('tof.min_distance').map((s) => s.seq)).toEqual([18, 19, 20, 21, 22]);
    expect(rm.samples()).toHaveLength(22);
  });

  it('refuses samples whose source differs from the run (no relabelling)', () => {
    const rm = setup();
    expect(() => rm.ingest([sample(0, 1, { source: 'synthetic-fixture' })])).toThrow(/source/);
  });

  it('appends annotations and revisions; exclusion keeps the trial and records why', () => {
    const rm = setup();
    const t = rm.startTrial();
    rm.ingest([sample(0, 1, { seq: 1 })]);
    rm.stopTrial();
    const a = rm.annotate({ author: 'ana', text: 'bob touched the sensor', anchor: { trialId: t.id, t0: 0 } });
    rm.excludeTrial(t.id, 'bob touched the sensor');
    const run = rm.record!;
    expect(run.annotations).toEqual([a]);
    expect(run.trials[0]).toMatchObject({ state: 'excluded', exclusionReason: 'bob touched the sensor' });
    expect(run.revisions.at(-1)!.note).toMatch(/excluded \(was completed\)/);
    expect(rm.samples()).toHaveLength(1);
  });

  it('persists the run and samples to a store, append-only', async () => {
    const store = new MemoryRunStore();
    const rm = setup({ store });
    rm.startTrial();
    rm.ingest([sample(0, 1, { seq: 1 })]);
    rm.ingest([sample(0.1, 2, { seq: 2 })]);
    rm.finish();
    await rm.flush();
    const id = rm.record!.runId;
    expect((await store.getRun(id))!.state).toBe('completed');
    expect((await store.getSamples(id)).map((s) => s.value)).toEqual([1, 2]);
    expect((await store.listRuns())[0]).toMatchObject({ runId: id, trials: 1 });
    await expect(store.appendSamples(id, 0, [sample(9, 9)])).rejects.toThrow(/Append at 0/);
  });

  it('exports JSON and CSV with units and source labels', () => {
    const rm = setup();
    rm.startTrial({ conditions: { length: 0.5 } });
    rm.ingest([sample(0, 100, { seq: 1 }), sample(0.1, 32767, { seq: 2, quality: ['out-of-range', 'invalid'] })]);
    rm.stopTrial({ length: { value: 0.5, unit: 'm', instrument: 'tape' } });
    const ex = exportRun(rm.record!, rm.samples());
    const lines = ex.samplesCsv.trim().split('\n');
    expect(lines[0]).toBe('run_id,trial_index,trial_state,station_id,channel,seq,t_s,clock_domain,value,unit,source,source_label,evidence,quality');
    expect(lines[1]).toContain(',100,mm,physical-live,Live physical,measured,ok');
    expect(lines[2]).toContain('out-of-range|invalid');
    expect(ex.trialsCsv).toContain('condition:length');
    expect(ex.trialsCsv).toContain(',0.5,0.5,m,tape');
    const parsed = JSON.parse(ex.json);
    expect(parsed.samples).toHaveLength(2);
    expect(parsed.run.runId).toBe(rm.record!.runId);
  });

  it('wires an adapter: attaching before connect is not an interruption; closing mid-trial is', async () => {
    vi.useFakeTimers();
    try {
      const adapter = new SyntheticAdapter({ kind: 'oscillation', rateHz: 10 }, { now: () => Date.now() });
      const rm = new RunManager();
      rm.createRun({ manifest: manifest(), report: report(), station: adapter.describe(), source: adapter.source });
      rm.attach(adapter);
      expect(rm.record!.state).toBe('recording');
      await adapter.connect();
      const t = rm.startTrial();
      vi.advanceTimersByTime(1000);
      await adapter.close();
      vi.advanceTimersByTime(1000);
      const trial = rm.record!.trials[0]!;
      expect(trial).toMatchObject({ id: t.id, state: 'interrupted' });
      expect(trial.sampleRange![1] - trial.sampleRange![0]).toBeGreaterThanOrEqual(10);
      expect(rm.samples().every((s) => s.source === 'synthetic-fixture')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
