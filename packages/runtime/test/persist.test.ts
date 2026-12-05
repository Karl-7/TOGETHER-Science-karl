import { describe, expect, it } from 'vitest';
import {
  buildProfile, checkRunBundle, createRunBundle, MemoryRunStore, RunManager, RunSaveError, runChecksum, runFileName, saveFinishedRun,
} from '../src';
import { manifest, report, sample } from './helpers';

const station = buildProfile({ stationId: 's1', label: 'Bench', transport: 'bridge-ws' });

function finishedRun() {
  let n = 0;
  const rm = new RunManager({ id: () => `id${++n}`, clock: () => new Date('2026-12-04T22:00:00Z') });
  rm.createRun({ manifest: manifest(), report: report(), station, source: 'physical-live' });
  rm.startTrial({ conditions: { length: 0.5 } });
  rm.ingest([sample(0, 100, { seq: 1 }), sample(0.5, 110, { seq: 2 })]);
  rm.stopTrial();
  rm.startTrial({ conditions: { length: 0.7 } });
  rm.ingest([sample(1, 120, { seq: 3 }), sample(1.5, 121, { seq: 4 })]);
  rm.finish();
  return rm;
}

describe('saveFinishedRun', () => {
  it('saves once; re-saving is idempotent (no duplicate run, no duplicate samples)', async () => {
    const rm = finishedRun();
    const store = new MemoryRunStore();
    expect(await saveFinishedRun(store, rm.record!, rm.samples())).toMatchObject({ status: 'saved', samples: 4 });
    expect(await saveFinishedRun(store, rm.record!, rm.samples())).toMatchObject({ status: 'unchanged', samples: 4 });
    expect(await saveFinishedRun(store, structuredClone(rm.record!), structuredClone([...rm.samples()]))).toMatchObject({ status: 'unchanged' });
    expect(await store.listRuns()).toHaveLength(1);
    expect(await store.getSamples(rm.record!.runId)).toHaveLength(4);
  });

  it('refuses a run that is still recording', async () => {
    let n = 0;
    const rm = new RunManager({ id: () => `r${++n}` });
    rm.createRun({ manifest: manifest(), report: report(), station, source: 'physical-live' });
    await expect(saveFinishedRun(new MemoryRunStore(), rm.record!, [])).rejects.toMatchObject({ code: 'not-final' });
  });

  it('appends later revisions and annotations', async () => {
    const rm = finishedRun();
    const store = new MemoryRunStore();
    await saveFinishedRun(store, rm.record!, rm.samples());
    rm.annotate({ author: 'teacher', text: 'Card slipped in trial 2' });
    rm.excludeTrial(rm.record!.trials[1]!.id, 'card slipped');
    expect(await saveFinishedRun(store, rm.record!, rm.samples())).toMatchObject({ status: 'extended' });
    const back = await store.getRun(rm.record!.runId);
    expect(back!.trials[1]!.state).toBe('excluded');
    expect(back!.revisions.at(-1)!.note).toMatch(/excluded/);
    expect(await store.getSamples(rm.record!.runId)).toHaveLength(4);
  });

  it('refuses edits to recorded data: trials, samples, identity, history', async () => {
    const rm = finishedRun();
    const store = new MemoryRunStore();
    await saveFinishedRun(store, rm.record!, rm.samples());
    const edit = (f: (r: NonNullable<typeof rm.record>) => void) => {
      const r = structuredClone(rm.record!);
      f(r);
      return r;
    };
    const conflicts = [
      edit((r) => (r.trials[0]!.conditions.length = 0.55)),
      edit((r) => (r.trials[0]!.manual = { length: { value: 1, unit: 'm', instrument: 'ruler' } })),
      edit((r) => r.trials.pop()),
      edit((r) => (r.experiment.version = '2.0.0')),
      edit((r) => (r.trials[0]!.state = 'excluded')), // excluded without a reason and revision
      edit((r) => (r.derived = { period: 1.23 })), // derived changed without a revision
    ];
    for (const c of conflicts) await expect(saveFinishedRun(store, c, rm.samples())).rejects.toMatchObject({ code: 'conflict' });
    await expect(saveFinishedRun(store, edit((r) => (r.source = 'synthetic-fixture')), rm.samples())).rejects.toBeInstanceOf(RunSaveError);
    const changedSamples = rm.samples().map((s, i) => (i === 1 ? { ...s, value: 999 } : s));
    await expect(saveFinishedRun(store, rm.record!, changedSamples)).rejects.toBeInstanceOf(RunSaveError);
    await expect(saveFinishedRun(store, rm.record!, rm.samples().slice(0, 2))).rejects.toMatchObject({ code: 'invalid' }); // trial 2 points past the end
  });

  it('rejects samples whose source differs from the run (no relabelling)', async () => {
    const rm = finishedRun();
    const relabelled = rm.samples().map((s) => ({ ...s, source: 'synthetic-fixture' as const }));
    await expect(saveFinishedRun(new MemoryRunStore(), rm.record!, relabelled)).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('run files', () => {
  it('round-trips with a verified checksum', () => {
    const rm = finishedRun();
    const bundle = createRunBundle(rm.record!, rm.samples(), '2026-12-05T00:00:00Z');
    const back = checkRunBundle(JSON.parse(JSON.stringify(bundle)));
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.checksum).toBe(runChecksum(back.run, back.samples));
      expect(back.samples).toHaveLength(4);
    }
  });

  it('rejects a changed sample, a missing checksum, bad schema, unsafe ids and wrong formats', () => {
    const rm = finishedRun();
    const good = () => JSON.parse(JSON.stringify(createRunBundle(rm.record!, rm.samples())));
    const tampered = good();
    tampered.samples[0].value = 101;
    expect(checkRunBundle(tampered)).toMatchObject({ ok: false, code: 'checksum' });
    const noSum = good();
    delete noSum.checksum;
    expect(checkRunBundle(noSum)).toMatchObject({ ok: false, code: 'checksum' });
    const badSchema = good();
    badSchema.run.trials[0].index = 'one';
    expect(checkRunBundle(badSchema)).toMatchObject({ ok: false, code: 'schema' });
    const badId = good();
    badId.run.runId = '../../evil';
    expect(checkRunBundle(badId)).toMatchObject({ ok: false, code: 'unsafe-id' });
    const outOfRange = good();
    outOfRange.run.trials[1].sampleRange = [2, 400];
    expect(checkRunBundle(outOfRange)).toMatchObject({ ok: false, code: 'schema' });
    expect(checkRunBundle({ format: 'other' })).toMatchObject({ ok: false, code: 'format' });
    expect(checkRunBundle([1, 2])).toMatchObject({ ok: false, code: 'format' });
    expect(checkRunBundle({ ...good(), samples: { length: 1e9 } })).toMatchObject({ ok: false, code: 'limits' });
  });

  it('builds safe file names', () => {
    const name = runFileName({ runId: '../../etc/passwd:x', createdAt: '2026-12-05T10:00:00Z', experiment: { id: 'mechanics.pendulum-period', version: '0.1.0', manifestHash: 'x' } });
    expect(name).toMatch(/^together-run_mechanics\.pendulum-period_0\.1\.0_2026-12-05_[A-Za-z0-9.-]+\.json$/);
    expect(name).not.toMatch(/\.\.|\/|\\|:/);
  });
});
