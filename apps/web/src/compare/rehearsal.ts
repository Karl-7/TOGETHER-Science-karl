// A rehearsal set generated on demand: two rehearsal stations run the pendulum package through the same
// SyntheticAdapter generator and the real RunManager, so trials carry real quality flags and sample ranges.
// Every sample is synthetic-fixture; the set is labelled Rehearsal wherever it appears.
import type { ExperimentManifest, RunRecord, Sample, StationProfile } from '@together/protocol';
import { generateSynthetic, RunManager, SyntheticAdapter, TOF_OUT_OF_RANGE, type SyntheticSpec } from '@together/runtime';
import { compile } from '@together/compiler';
import { DEFAULT_MODULES } from '@together/runtime';
import type { CompareRun } from './model';
import { fromRunRecord } from './sources';

export const REHEARSAL_EXPERIMENT = 'mechanics.pendulum-period';

export interface StationPlan {
  stationId: string;
  label: string;
  rateHz: number;
  noiseMm: number;
  /** How far the true pendulum length is from the recorded length, in metres. */
  lengthOffsetM: number;
  /** Scatter of the true length between repeats (m, 1 SD): re-hanging the bob is never exact. */
  lengthJitterM: number;
  calibrations: string[];
  seed: number;
  /** Trial indices (1-based) with a short sensor dropout. */
  dropouts?: number[];
  /** Extra trial appended and then excluded, with its reason. */
  excludedExtra?: { length: number; reason: string };
}

function gaussian(seed: number): number {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Math.sqrt(-2 * Math.log(Math.max(next(), 1e-12))) * Math.cos(2 * Math.PI * next());
}

function profileFor(plan: StationPlan, spec: SyntheticSpec): StationProfile {
  const p = new SyntheticAdapter(spec, { stationId: plan.stationId, label: plan.label }).describe();
  return { ...p, calibrations: [...plan.calibrations] };
}

/** Run one rehearsal station through every condition × repeat of the manifest. */
export function rehearseStation(manifest: ExperimentManifest, plan: StationPlan, now = new Date('2026-12-04T09:00:00Z')): CompareRun {
  const { record, samples } = rehearsalRecord(manifest, plan, now);
  return fromRunRecord(record, samples, 'rehearsal', `${plan.label}`);
}

/** The finished run record and its samples, exactly as the run store would hold them. */
export function rehearsalRecord(manifest: ExperimentManifest, plan: StationPlan, now = new Date('2026-12-04T09:00:00Z')): { record: RunRecord; samples: Sample[] } {
  const lengths = manifest.acquisition.trials.conditions.find((c) => c.variable === 'length')?.values ?? [0.4, 0.6, 0.8];
  const repeats = manifest.acquisition.trials.repeats;
  const durationS = manifest.acquisition.durationS;
  const report = compile(manifest, { registry: DEFAULT_MODULES });
  const baseSpec: SyntheticSpec = { kind: 'pendulum-pass', rateHz: plan.rateHz, noiseMm: plan.noiseMm, seed: plan.seed, amplitudeMm: 75, sensorMm: 80, backstopMm: 350, viewHalfWidthMm: 30 };
  const station = profileFor(plan, baseSpec);
  let clock = now.getTime();
  let ids = 0;
  const rm = new RunManager({ clock: () => new Date(clock), id: () => `${plan.stationId}-${(ids++).toString().padStart(3, '0')}` });
  rm.createRun({ manifest, report, station, source: 'synthetic-fixture' });

  let k = 0;
  const schedule: { length: number; exclude?: string }[] = [];
  for (let r = 0; r < repeats; r++) for (const L of lengths) schedule.push({ length: L });
  if (plan.excludedExtra) schedule.push({ length: plan.excludedExtra.length, exclude: plan.excludedExtra.reason });

  schedule.forEach((step, i) => {
    const trueL = step.length + plan.lengthOffsetM + plan.lengthJitterM * gaussian(plan.seed * 7919 + i);
    const spec: SyntheticSpec = { ...baseSpec, lengthM: trueL, g: 9.82, seed: plan.seed * 101 + i };
    const n = Math.round(durationS * plan.rateHz);
    // Start each trial at a different point of the swing, as a real release would.
    const phase = Math.floor(((gaussian(plan.seed * 31 + i) + 3) / 6) * plan.rateHz * 2);
    const raw = generateSynthetic(spec, k + phase, k + phase + n, plan.stationId);
    const samples: Sample[] = raw.map((s, j) => ({ ...s, seq: k + j, t: (k + j) / plan.rateHz }));
    if (plan.dropouts?.includes(i + 1)) {
      const at = Math.floor(n * 0.45);
      for (let j = at; j < at + 4; j++) samples[j] = { ...samples[j]!, value: TOF_OUT_OF_RANGE, quality: ['out-of-range', 'invalid'] };
    }
    const trial = rm.startTrial({
      conditions: { length: step.length },
      manual: { length: { value: step.length, unit: 'm', instrument: 'ruler' }, release: { value: 75, unit: 'mm', instrument: 'ruler' } },
    });
    rm.ingest(samples);
    clock += durationS * 1000;
    rm.stopTrial();
    if (step.exclude) rm.excludeTrial(trial.id, step.exclude);
    clock += 40_000;
    k += n;
  });
  const record = rm.finish();
  return { record: structuredClone(record), samples: [...rm.samples()] };
}

/** A forked copy of the package with a protocol change, to show how the workbench refuses to pool. */
export function editedPackage(m: ExperimentManifest): ExperimentManifest {
  const fork = structuredClone(m);
  const [maj, min] = m.version.split('.').map(Number);
  fork.version = `${maj}.${(min ?? 0) + 1}.0`;
  fork.acquisition.durationS = 30;
  fork.acquisition.trials.repeats = 2;
  fork.analysis = fork.analysis.map((n) => (n.op === 'threshold_events' && typeof n.params.level === 'number' ? { ...n, params: { ...n.params, level: n.params.level * 0.75 } } : n));
  fork.provenance.changelog = [...fork.provenance.changelog, { version: fork.version, note: 'Longer trials, lower pass threshold.', scope: 'protocol' }];
  return fork;
}

export interface RehearsalSet {
  runs: CompareRun[];
  manifests: Record<string, ExperimentManifest>;
}

/** Three rehearsal benches: two independent ones on the same package, and one on an edited fork. */
export const REHEARSAL_PLANS: { a: StationPlan; b: StationPlan; c: StationPlan } = {
  a: {
    stationId: 'rehearsal-a', label: 'Bench 1', rateHz: 15, noiseMm: 3, lengthOffsetM: 0, lengthJitterM: 0.003,
    calibrations: [], seed: 11, excludedExtra: { length: 0.6, reason: 'Bob touched the sensor block on release' },
  },
  b: {
    stationId: 'rehearsal-b', label: 'Bench 2', rateHz: 12, noiseMm: 4, lengthOffsetM: 0.005, lengthJitterM: 0.003,
    calibrations: ['tof-offset-2026-12-03'], seed: 23, dropouts: [5],
  },
  c: {
    stationId: 'rehearsal-c', label: 'Bench 3, edited package', rateHz: 15, noiseMm: 3, lengthOffsetM: 0, lengthJitterM: 0.003,
    calibrations: [], seed: 37,
  },
};

export function rehearsalSet(manifest: ExperimentManifest): RehearsalSet {
  const a = rehearseStation(manifest, REHEARSAL_PLANS.a);
  const b = rehearseStation(manifest, REHEARSAL_PLANS.b);
  const edited = editedPackage(manifest);
  const c = rehearseStation(edited, REHEARSAL_PLANS.c, new Date('2026-12-04T13:00:00Z'));
  return { runs: [a, b, c], manifests: { [a.key]: manifest, [b.key]: manifest, [c.key]: edited } };
}
