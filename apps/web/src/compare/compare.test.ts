import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '@together/compiler';
import type { ExperimentManifest } from '@together/protocol';
import { MemoryRunStore } from '@together/runtime';
import {
  checkCompatibility, compareConditions, COVERAGE_K, groupStats, judge, overallVerdict, proposeInvestigations, replicationRecord,
  type CompareRun, type TrialValue,
} from './model';
import { computeValues, fromRunRecord, parseRunFile } from './sources';
import { rehearsalRecord, rehearsalSet, REHEARSAL_PLANS } from './rehearsal';
import { TEXT } from './text';
import { compareMessages } from './messages';

const manifest = parseManifest(readFileSync(new URL('../../../../experiments/mechanics.pendulum-period/experiment.yaml', import.meta.url), 'utf8')).manifest as ExperimentManifest;

/** A version that is never the package's own: the patch number moved up by `by`. */
const bump = (v: string, by: number) => { const [a, b, c] = v.split('.').map(Number); return `${a}.${b}.${(c ?? 0) + 100 + by}`; };

function run(over: Partial<CompareRun> = {}): CompareRun {
  return {
    key: 'r', label: 'r', origin: 'file', source: 'physical-recorded', experiment: { id: manifest.id, version: manifest.version },
    station: { stationId: 's1', configurationHash: 'h1' }, calibrations: [], createdAt: '2026-12-04T00:00:00Z', trials: [], ...over,
  };
}

const ctx = { unit: 's', noun: 'periods', nameA: 'Station A', nameB: 'Station B', conditionUnits: { length: 'm' }, conditionNames: { length: 'L' } };
const tv = (runSlot: 'a' | 'b', value: number, key = 'length=0.5'): TrialValue => ({
  run: runSlot, trialId: `${runSlot}${value}`, index: 1, condKey: key, conditions: { length: 0.5 }, state: 'completed', value, included: true, flags: {},
});

describe('statistics', () => {
  it('uses sd/√n for repeats and the trial uncertainty for a single trial', () => {
    const g = groupStats([{ value: 1 }, { value: 2 }, { value: 3 }]);
    expect(g.mean).toBe(2);
    expect(g.sd).toBeCloseTo(1);
    expect(g.se).toBeCloseTo(1 / Math.sqrt(3));
    expect(groupStats([{ value: 1.4, uncertainty: 0.01 }])).toMatchObject({ n: 1, se: 0.01, seBasis: 'single-trial' });
    expect(groupStats([{ value: 1.4 }]).se).toBeUndefined();
  });

  it('calls a 3% difference outside when repeats are tight, and words it as an investigation', () => {
    const vals = [tv('a', 1.40), tv('a', 1.41), tv('a', 1.42), tv('b', 1.44), tv('b', 1.45), tv('b', 1.46)];
    const [row] = compareConditions(vals, ['length=0.5'], ctx);
    expect(row!.verdict).toBe('outside');
    expect(row!.sentence).toMatch(/^Station B measured periods 2\.8% longer than Station A at L = 0\.500 m; the difference is outside/);
    expect(row!.sentence).toMatch(/investigate/);
  });

  it('calls a small difference within when the repeats scatter widely', () => {
    const vals = [tv('a', 1.30), tv('a', 1.42), tv('a', 1.50), tv('b', 1.36), tv('b', 1.47), tv('b', 1.52)];
    const [row] = compareConditions(vals, ['length=0.5'], ctx);
    expect(row!.verdict).toBe('within');
    expect(row!.sentence).toMatch(/within the combined uncertainty/);
  });

  it('leaves a single trial without uncertainty undetermined and leaves excluded trials out', () => {
    const vals = [tv('a', 1.4), tv('b', 1.5), { ...tv('b', 9), included: false }];
    const [row] = compareConditions(vals, ['length=0.5'], ctx);
    expect(row!.verdict).toBe('undetermined');
    expect(row!.b.mean).toBe(1.5);
  });
});

describe('compatibility', () => {
  const keys = { condKeysA: ['length=0.4'], condKeysB: ['length=0.4'], unitA: 's', unitB: 's', manifestA: manifest, manifestB: manifest };

  it('refuses different experiments', () => {
    const c = checkCompatibility({ ...keys, a: run(), b: run({ experiment: { id: 'kinematics.constant-speed', version: '0.1.0' } }) });
    expect(c.canCompare).toBe(false);
    expect(c.refusal).toMatch(/^Different experiments. A ran mechanics.pendulum-period; B ran kinematics.constant-speed/);
  });

  it('refuses mixing rehearsal with physical data', () => {
    const c = checkCompatibility({ ...keys, a: run(), b: run({ source: 'synthetic-fixture', station: { stationId: 's2', configurationHash: 'h2' } }) });
    expect(c.canCompare).toBe(false);
    expect(c.refusal).toMatch(/Rehearsal data cannot replicate/);
  });

  it('refuses a protocol change between versions, but only warns for an analysis change', () => {
    const proto = structuredClone(manifest);
    proto.version = bump(manifest.version, 1);
    proto.acquisition.durationS = 30;
    const r1 = checkCompatibility({ ...keys, manifestB: proto, a: run(), b: run({ experiment: { id: manifest.id, version: proto.version }, station: { stationId: 's2', configurationHash: 'h2' } }) });
    expect(r1.canCompare).toBe(false);
    expect(r1.checks.find((c) => c.id === 'version')!.level).toBe('refuse');

    const ana = structuredClone(manifest);
    ana.version = bump(manifest.version, 2);
    // Change one parameter of the first analysis step that has parameters, whatever the package calls it.
    const target = ana.analysis.find((n) => Object.keys(n.params ?? {}).length > 0)!;
    ana.analysis = ana.analysis.map((n) => (n === target ? { ...n, params: { ...n.params, __probe: 1 } } : n));
    const r2 = checkCompatibility({ ...keys, manifestB: ana, a: run(), b: run({ experiment: { id: manifest.id, version: ana.version }, station: { stationId: 's2', configurationHash: 'h2' } }) });
    expect(r2.canCompare).toBe(true);
    expect(r2.checks.find((c) => c.id === 'version')!.level).toBe('warn');
  });

  it('converts convertible units and refuses different dimensions', () => {
    const ok = checkCompatibility({ ...keys, unitB: 'ms', a: run(), b: run({ station: { stationId: 's2', configurationHash: 'h2' } }) });
    expect(ok.canCompare).toBe(true);
    expect(ok.convertB(1500)).toBeCloseTo(1.5);
    const bad = checkCompatibility({ ...keys, unitB: 'mm', a: run(), b: run({ station: { stationId: 's2', configurationHash: 'h2' } }) });
    expect(bad.canCompare).toBe(false);
  });

  it('lists calibration and station differences, and flags a same-station repeat', () => {
    const c = checkCompatibility({ ...keys, a: run({ station: { stationId: 's1', configurationHash: 'h1', firmware: 'atech@1' } }), b: run({ calibrations: ['cal-1'], station: { stationId: 's2', configurationHash: 'h2', firmware: 'atech@2' } }) });
    expect(c.checks.find((x) => x.id === 'calibration')!.detail.join(' ')).toMatch(/Only B: cal-1/);
    expect(c.checks.find((x) => x.id === 'station')!.detail.join(' ')).toMatch(/Firmware: atech@1 vs atech@2/);
    const same = checkCompatibility({ ...keys, a: run(), b: run() });
    expect(same.checks.find((x) => x.id === 'station')!.detail[0]).toMatch(/repeat, not an independent replication/);
  });
});

describe('rehearsal set end to end', () => {
  const set = rehearsalSet(manifest);
  const [a, b, c] = set.runs as [CompareRun, CompareRun, CompareRun];

  it('labels every sample as rehearsal and records per-trial values with the package analysis', () => {
    for (const r of set.runs) for (const t of r.trials) for (const s of t.samples) expect(s.source).toBe('synthetic-fixture');
    const va = computeValues(a, 'a', manifest);
    expect(va.analysedWith).toBe('package');
    expect(va.unit).toBe('s');
    const used = va.values.filter((v) => v.included);
    expect(used).toHaveLength(9);
    expect(va.values.find((v) => v.state === 'excluded')?.reason).toMatch(/Excluded by the teacher/);
    const at04 = used.filter((v) => v.conditions.length === 0.4).map((v) => v.value!);
    for (const p of at04) expect(p).toBeGreaterThan(1.2);
    for (const p of at04) expect(p).toBeLessThan(1.34);
    expect(used.every((v) => v.firstEventT !== undefined)).toBe(true);
  });

  it('compares A and B honestly and refuses C (protocol changed)', () => {
    const va = computeValues(a, 'a', manifest);
    const vb = computeValues(b, 'b', manifest);
    const compat = checkCompatibility({ a, b, manifestA: manifest, manifestB: manifest, unitA: va.unit, unitB: vb.unit, condKeysA: [...new Set(va.values.map((v) => v.condKey))], condKeysB: [...new Set(vb.values.map((v) => v.condKey))] });
    expect(compat.canCompare).toBe(true);
    const rows = compareConditions([...va.values, ...vb.values], compat.sharedConditions, ctx);
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.difference!).toBeGreaterThan(0);
    const inv = proposeInvestigations({ rows, compat, manifest, a, b });
    expect(inv.length).toBeGreaterThan(0);
    expect(overallVerdict(rows, ctx)).not.toMatch(/correct|wrong|winner|better/i);

    const vc = computeValues(c, 'b', set.manifests[c.key]);
    const refused = checkCompatibility({ a, b: c, manifestA: manifest, manifestB: set.manifests[c.key], unitA: va.unit, unitB: vc.unit, condKeysA: ['x'], condKeysB: ['x'] });
    expect(refused.canCompare).toBe(false);
    expect(refused.refusal).toMatch(/Protocol changed/);
  });
});

describe('replication record and imports', () => {
  it('never carries names from notebook roles, notes or annotations', () => {
    const notebook = {
      format: 'together.notebook/0.1', exportedAt: '2026-12-04T10:00:00Z',
      experiment: { id: manifest.id, version: manifest.version },
      station: { stationId: 'lab-2', label: 'Bench 2', transport: 'bridge-ws', configurationHash: 'fnv1a:1' },
      explanation: 'Written by Alva Lindqvist',
      trials: [{
        id: 't1', index: 1, conditions: { length: 0.4 }, manual: {}, state: 'completed', source: 'physical-recorded', startedAt: '',
        roles: { operator: 'Alva Lindqvist', analyst: 'Omar Haddad' }, notes: [{ author: 'Omar Haddad', text: 'nice' }],
        derived: { period: { value: 1.27, uncertainty: 0.004, unit: 's' } },
        samples: [{ stationId: 'lab-2', channelId: 'tof.min_distance', t: 0, clockDomain: 'host-monotonic', value: 80, unit: 'mm', source: 'physical-recorded', quality: ['ok'] }],
      }],
    };
    const parsed = parseRunFile(JSON.stringify(notebook), 'bench2.json');
    expect(parsed.error).toBeUndefined();
    const r = parsed.run!;
    const v = computeValues(r, 'a', undefined, 'period');
    expect(v.analysedWith).toBe('stored');
    expect(v.values[0]).toMatchObject({ value: 1.27, uncertainty: 0.004, included: true });
    const rec = replicationRecord({
      a: r, b: { ...r, key: 'other' }, compat: checkCompatibility({ a: r, b: r, unitA: 's', unitB: 's', condKeysA: [], condKeysB: [] }),
      rows: [], values: v.values, verdict: 'x', investigations: [], align: 'first-event', unit: 's', quantity: 'period', approvedForSharing: true,
    });
    const text = JSON.stringify(rec);
    expect(text).not.toMatch(/Alva|Omar|Lindqvist|Haddad/);
    expect(rec.approvedForSharing).toBe(true);
    expect(rec.package.id).toBe(manifest.id);
  });

  it('uses the stored per-trial result of an imported notebook when the package manifest is known', () => {
    const notebook = {
      format: 'together.notebook/0.1', experiment: { id: manifest.id, version: manifest.version }, station: null,
      trials: [{ id: 't1', index: 1, conditions: { length: 0.4 }, manual: {}, state: 'completed', source: 'physical-recorded', derived: { period: { value: 1.27, unit: 's' } }, samples: [] }],
    };
    const r = parseRunFile(JSON.stringify(notebook), 'n.json').run!;
    // With the manifest the package analysis runs on the (empty) samples and refuses; without samples there is no value.
    const v = computeValues(r, 'a', manifest).values[0]!;
    expect(v.included).toBe(false);
    expect(v.reason).toBeTruthy();
  });

  it('rejects a file that mixes evidence sources', () => {
    const bad = { format: 'together.notebook/0.1', experiment: { id: 'a.b', version: '0.1.0' }, trials: [{ source: 'physical-live' }, { source: 'synthetic-fixture' }] };
    expect(parseRunFile(JSON.stringify(bad), 'mixed.json').error).toMatch(/mixes evidence sources/);
  });
});

describe('refusals, heuristic and languages', () => {
  const keys = { condKeysA: ['length=0.4'], condKeysB: ['length=0.4'], unitA: 's', unitB: 's', manifestA: manifest, manifestB: manifest };
  const sample = (channelId: string) => ({ stationId: 's', channelId, t: 0, clockDomain: 'host-monotonic' as const, value: 80, unit: 'mm', source: 'physical-recorded' as const, quality: ['ok' as const] });
  const trialWith = (channelId: string): CompareRun['trials'][number] => ({ id: 't1', index: 1, state: 'completed', conditions: { length: 0.4 }, manual: {}, samples: [sample(channelId)] });

  it('refuses runs whose result comes from different sensor channels', () => {
    // The pendulum accepts tof.min_distance only; B recorded the zone grid instead, so its result has no source channel.
    const c = checkCompatibility({ ...keys, a: run({ trials: [trialWith('tof.min_distance')] }), b: run({ station: { stationId: 's2', configurationHash: 'h2' }, trials: [trialWith('tof.zones')] }) });
    expect(c.canCompare).toBe(false);
    expect(c.checks.find((x) => x.id === 'instrument')!.detail[0]).toMatch(/A recorded tof.min_distance; B recorded –/);
    // Same channel plus an extra module stream: not a configuration difference.
    const ok = checkCompatibility({ ...keys, a: run({ trials: [trialWith('tof.min_distance')] }), b: run({ station: { stationId: 's2', configurationHash: 'h2' }, trials: [{ ...trialWith('tof.min_distance'), samples: [sample('tof.min_distance'), sample('aht20.temperature')] }] }) });
    expect(ok.checks.find((x) => x.id === 'instrument')).toBeUndefined();
  });

  it('lists every reason when several checks refuse', () => {
    const c = checkCompatibility({ ...keys, a: run(), b: run({ source: 'synthetic-fixture', experiment: { id: 'kinematics.constant-speed', version: '0.1.0' }, station: { stationId: 's2', configurationHash: 'h2' } }) });
    expect(c.refusals.length).toBeGreaterThanOrEqual(2);
    expect(c.refusals.join(' ')).toMatch(/Different experiments/);
    expect(c.refusals.join(' ')).toMatch(/Rehearsal and physical runs mixed/);
  });

  it('defines "within" as at most two combined standard errors, inclusive', () => {
    expect(COVERAGE_K).toBe(2);
    const se = 0.03;
    const combined = Math.sqrt(2) * se;
    expect(judge(2 * combined, se, se).verdict).toBe('within');
    expect(judge(2 * combined * 1.0001, se, se).verdict).toBe('outside');
    expect(judge(-2 * combined, se, se).verdict).toBe('within');
  });

  it('writes the summary, refusals and investigations in Swedish with decimal commas', () => {
    const vals = [tv('a', 1.40), tv('a', 1.41), tv('a', 1.42), tv('b', 1.44), tv('b', 1.45), tv('b', 1.46)];
    const sv = { ...ctx, nameA: 'Mätning A', nameB: 'Mätning B', lang: 'sv' as const };
    const [row] = compareConditions(vals, ['length=0.5'], sv);
    expect(row!.sentence).toMatch(/^Mätning B fick 2,8 % längre värden än Mätning A vid L = 0,500 m; skillnaden ligger utanför/);
    expect(overallVerdict([row!], sv)).toMatch(/^0 av 1 villkor/);
    const c = checkCompatibility({ ...keys, lang: 'sv', a: run(), b: run({ source: 'synthetic-fixture', station: { stationId: 's2', configurationHash: 'h2' } }) });
    expect(c.refusal).toMatch(/Övningsdata kan inte replikera/);
    const inv = proposeInvestigations({ rows: [row!], compat: c, manifest, a: run(), b: run(), lang: 'sv' });
    expect(inv.map((i) => i.text).join(' ')).not.toMatch(/\b(the|and|with)\b/);
  });

  it('keeps English and Swedish text tables in step', () => {
    expect(Object.keys(TEXT.sv).sort()).toEqual(Object.keys(TEXT.en).sort());
    expect(Object.keys(compareMessages.sv).sort()).toEqual(Object.keys(compareMessages.en).sort());
  });
});

describe('runs saved on this device', () => {
  it('round-trips a saved run through the run store and compares it with a second saved run', async () => {
    const store = new MemoryRunStore();
    for (const plan of [REHEARSAL_PLANS.a, REHEARSAL_PLANS.b]) {
      const { record, samples } = rehearsalRecord(manifest, plan);
      await store.putRun(record);
      await store.appendSamples(record.runId, 0, samples);
    }
    const list = await store.listRuns();
    expect(list).toHaveLength(2);
    const [x, y] = await Promise.all(list.map(async (s) => fromRunRecord((await store.getRun(s.runId))!, await store.getSamples(s.runId), 'device')));
    expect(x!.source).toBe('synthetic-fixture');
    const va = computeValues(x!, 'a', manifest);
    const vb = computeValues(y!, 'b', manifest);
    const compat = checkCompatibility({ a: x!, b: y!, manifestA: manifest, manifestB: manifest, unitA: va.unit, unitB: vb.unit, condKeysA: [...new Set(va.values.map((v) => v.condKey))], condKeysB: [...new Set(vb.values.map((v) => v.condKey))] });
    expect(compat.canCompare).toBe(true);
    expect(compareConditions([...va.values, ...vb.values], compat.sharedConditions, ctx)).toHaveLength(3);
  });

  it('never exports a run id built from an imported file name', () => {
    const r = run({ key: 'file:alva-bench2.json:2026', label: 'alva-bench2.json · Bench 2' });
    const rec = replicationRecord({
      a: r, b: { ...r, key: 'other' }, compat: checkCompatibility({ a: r, b: r, unitA: 's', unitB: 's', condKeysA: [], condKeysB: [] }),
      rows: [], values: [], verdict: 'x', investigations: [], align: 'first-event', unit: 's', quantity: 'period', approvedForSharing: false,
    });
    expect(JSON.stringify(rec)).not.toMatch(/alva/);
    expect(rec.method.agreement).toMatch(/not a significance test/);
  });
});
