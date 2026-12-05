/**
 * Referee: every way a run enters the app must apply the same checks as the Library/Lab run import
 * (prototype-safe parse, schema, limits, checksum). A hand-edited file must not become comparable evidence.
 */
import { describe, expect, it } from 'vitest';
import { compile, parseManifest } from '@together/compiler';
import { buildProfile, checkRunBundle, createRunBundle, RunManager } from '@together/runtime';
import { parseRunFile } from '../../apps/web/src/compare/sources';
import { HERO, REGISTRY, devStation, read } from './helpers';

function bundle() {
  let n = 0;
  const station = buildProfile({ stationId: 's1', label: 'Bench', transport: 'bridge-ws' });
  const manifest = parseManifest(read(`experiments/${HERO}/experiment.yaml`)).manifest!;
  const report = compile(manifest, { station: devStation(), registry: REGISTRY });
  const rm = new RunManager({ id: () => `imp${++n}`, clock: () => new Date('2026-12-05T01:00:00Z') });
  rm.createRun({ manifest, report, station, source: 'physical-recorded' });
  rm.startTrial({ conditions: { length: 0.5 } });
  const s = (t: number, value: number, seq: number) => ({ stationId: 's1', channelId: 'tof.min_distance', t, clockDomain: 'host-monotonic' as const, value, unit: 'mm', source: 'physical-recorded' as const, quality: ['ok' as const], seq });
  rm.ingest([s(0, 300, 1), s(0.04, 290, 2), s(0.08, 280, 3)]);
  rm.stopTrial();
  rm.finish();
  return JSON.parse(JSON.stringify(createRunBundle(rm.record!, rm.samples())));
}

describe('Compare file import', () => {
  it('opens a genuine run file (control)', () => {
    const r = parseRunFile(JSON.stringify(bundle()), 'run.json');
    expect(r.error).toBeUndefined();
    expect(r.run).toBeTruthy();
  });

  // FINDINGS tools: apps/web/src/compare/sources.ts parseRunFile uses raw JSON.parse and casts, skipping
  // checkRunBundle. A run file whose samples were edited after export (checksum no longer matches) is
  // accepted for comparison; the Library/Lab import refuses the same file.
  it.fails('refuses a run file edited after export (checksum mismatch), like the run import does', () => {
    const b = bundle();
    b.samples[1].value = 150;
    expect(checkRunBundle(b).ok).toBe(false);
    const r = parseRunFile(JSON.stringify(b), 'edited.json');
    expect(r.run, 'an edited file must not become comparable evidence').toBeUndefined();
    expect(r.error).toBeTruthy();
  });

  it.fails('refuses a run file whose samples are not valid samples', () => {
    const b = bundle();
    b.samples = [{ value: 'not a number', source: 'physical-recorded' }];
    const r = parseRunFile(JSON.stringify(b), 'junk.json');
    expect(r.run).toBeUndefined();
  });

  it('a file with prototype keys does not pollute the prototype', () => {
    const text = JSON.stringify(bundle()).replace(/^\{/, '{"__proto__":{"polluted":true},');
    parseRunFile(text, 'proto.json');
    expect(({} as any).polluted).toBeUndefined();
  });
});
