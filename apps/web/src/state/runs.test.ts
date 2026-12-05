import { beforeEach, describe, expect, it } from 'vitest';
import { ExperimentManifest, CompileReport } from '@together/protocol';
import { buildProfile, MemoryRunStore, RunManager } from '@together/runtime';
import { exportRunFile, importRunFile, listRuns, onRunsChange, saveRun, setDeviceRunStore } from './runs';

const manifest = ExperimentManifest.parse({
  schema: 'together.experiment/0.1', id: 'mechanics.test-swing', version: '1.0.0', title: 'Test swing', summary: 'x', family: 'mechanics',
  learning: { question: 'q', objective: 'o', mode: 'guided' },
  apparatus: { objects: [], requires: [{ id: 'distance', accepts: ['tof.min_distance'], why: 'track' }], setup: [] },
  variables: [], acquisition: { trials: {}, durationS: 10 }, analysis: [], visualization: { scene: 'pendulum' }, learner: {},
  safety: { scope: 'classroom', supervision: 'teacher-present' }, provenance: { authors: ['t'], license: 'CC-BY-4.0' }, status: { validation: 'compiled' },
});
const report = CompileReport.parse({ manifestHash: 'a'.repeat(64), readiness: 'rehearsal-only', diagnostics: [], traces: [], resolvedChannels: {}, plan: [], compiledAt: '2026-12-05T00:00:00Z', compilerVersion: '0.1.0' });
const station = buildProfile({ stationId: 'rehearsal', label: 'Rehearsal', transport: 'synthetic' });

function finished() {
  let n = 0;
  const rm = new RunManager({ id: () => `run-${++n}`, clock: () => new Date('2026-12-05T10:00:00Z') });
  rm.createRun({ manifest, report, station, source: 'synthetic-fixture' });
  rm.startTrial();
  rm.ingest([0, 0.1, 0.2].map((t, i) => ({ stationId: 'rehearsal', channelId: 'tof.min_distance', t, clockDomain: 'fixture' as const, value: 200 + i, unit: 'mm', source: 'synthetic-fixture' as const, quality: ['ok' as const], seq: i })));
  rm.finish();
  return rm;
}

beforeEach(() => setDeviceRunStore(new MemoryRunStore()));

describe('device runs', () => {
  it('a finished run is saved once, however often save is called, and notifies listeners', async () => {
    const rm = finished();
    let changes = 0;
    const off = onRunsChange(() => changes++);
    expect((await saveRun(rm.record!, rm.samples())).status).toBe('saved');
    expect((await saveRun(rm.record!, rm.samples())).status).toBe('unchanged');
    off();
    expect(changes).toBe(1);
    const runs = await listRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ experimentId: 'mechanics.test-swing', source: 'synthetic-fixture', state: 'completed', trials: 1 });
    expect(await listRuns({ experimentId: 'other.exp' })).toEqual([]);
  });

  it('exports a checksummed file that imports on another device, idempotently', async () => {
    const rm = finished();
    await saveRun(rm.record!, rm.samples());
    const file = await exportRunFile(rm.record!.runId, () => new Date('2026-12-05T11:00:00Z'));
    expect(file.fileName).toBe('together-run_mechanics.test-swing_1.0.0_2026-12-05_run-1.json');
    setDeviceRunStore(new MemoryRunStore()); // another device
    const first = await importRunFile(file.blob);
    expect(first).toMatchObject({ ok: true, status: 'saved', samples: 3 });
    expect(await importRunFile(file.text)).toMatchObject({ ok: true, status: 'unchanged' });
    expect(await listRuns()).toHaveLength(1);
  });

  it('rejects tampered, hostile and oversized files without saving anything', async () => {
    const rm = finished();
    await saveRun(rm.record!, rm.samples());
    const { text } = await exportRunFile(rm.record!.runId);
    setDeviceRunStore(new MemoryRunStore());
    const tampered = JSON.parse(text);
    tampered.samples[1].value = 999;
    expect(await importRunFile(JSON.stringify(tampered))).toMatchObject({ ok: false, code: 'checksum' });
    expect(await importRunFile(text.replace('{', '{"__proto__":{"polluted":true},'))).toMatchObject({ ok: false, code: 'unreadable' });
    expect(await importRunFile(text.replace('"run": {', '"run": {"constructor":{"prototype":{"x":1}},'))).toMatchObject({ ok: false });
    expect(await importRunFile('not json')).toMatchObject({ ok: false, code: 'unreadable' });
    expect(await importRunFile(new Uint8Array(65 * 1024 * 1024))).toMatchObject({ ok: false, code: 'too-large' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(await listRuns()).toEqual([]);
  });

  it('refuses to save over a recorded run with different data (corrections are revisions)', async () => {
    const rm = finished();
    await saveRun(rm.record!, rm.samples());
    const edited = structuredClone(rm.record!);
    edited.trials[0]!.conditions = { length: 9 };
    await expect(saveRun(edited, rm.samples())).rejects.toMatchObject({ code: 'conflict' });
    rm.revise('Ruler reading corrected: length was 0.52 m, not 0.50 m.');
    expect((await saveRun(rm.record!, rm.samples())).status).toBe('extended');
  });
});
