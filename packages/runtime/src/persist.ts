/**
 * Saving finished runs, and moving them between devices as files.
 *
 * Runs are evidence, so a store only ever grows. Saving the same run again is a no-op; saving a later
 * state of it (a revision, an annotation, a trial excluded with a reason, more samples) appends; any
 * attempt to change what was already recorded is refused. Corrections are revisions, never edits.
 */
import { PROTOCOL_VERSION, RunRecord, Sample } from '@together/protocol';
import { canonicalJson, sha256Hex } from '@together/compiler';
import type { RunStore } from './store';

export const RUN_FILE_FORMAT = 'together.run/0.1';
/** Bounds for one imported run file. A 10 minute 8x8 recording at 15 Hz is about 9 000 samples. */
export const RUN_FILE_LIMITS = { bytes: 64 * 1024 * 1024, samples: 250_000, trials: 1_000 } as const;

export type RunSaveStatus = 'saved' | 'unchanged' | 'extended';
export interface RunSaveResult { status: RunSaveStatus; runId: string; samples: number }

export type RunSaveErrorCode = 'not-final' | 'invalid' | 'conflict';
export class RunSaveError extends Error {
  constructor(readonly code: RunSaveErrorCode, message: string) {
    super(message);
    this.name = 'RunSaveError';
  }
}

/** SHA-256 over the canonical JSON of a run record and its samples. */
export function runChecksum(run: RunRecord, samples: readonly Sample[]): string {
  return sha256Hex(new TextEncoder().encode(canonicalJson({ run, samples })));
}

/** Schema-validated copies with defaults filled, so a run hashes and compares the same before and after a round trip. */
export function normalizeRun(record: RunRecord, input: readonly Sample[]): { run: RunRecord; samples: Sample[] } {
  const parsed = RunRecord.safeParse(record);
  if (!parsed.success) throw new RunSaveError('invalid', `The run record is not valid: ${parsed.error.issues[0]?.path.join('/') ?? ''} ${parsed.error.issues[0]?.message ?? ''}`.trim());
  const samples: Sample[] = [];
  for (let i = 0; i < input.length; i++) {
    const s = Sample.safeParse(input[i]);
    if (!s.success) throw new RunSaveError('invalid', `Sample ${i} is not valid: ${s.error.issues[0]?.path.join('/') ?? ''} ${s.error.issues[0]?.message ?? ''}`.trim());
    if (s.data.source !== parsed.data.source) throw new RunSaveError('invalid', `Sample ${i} has source ${s.data.source} but the run is ${parsed.data.source}.`);
    samples.push(s.data);
  }
  return { run: parsed.data, samples };
}

const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

/** True when `prefix` is the first `prefix.length` items of `list`. */
const isPrefix = (prefix: readonly unknown[], list: readonly unknown[]) =>
  prefix.length <= list.length && prefix.every((x, i) => same(x, list[i]));

/**
 * Why `next` is not an append-only continuation of `prev`, or null when it is. Identity fields are
 * fixed; trials, annotations and revisions may only grow; a trial may only change by being excluded,
 * and only alongside a new revision; derived values may change only alongside a new revision.
 */
export function appendOnlyProblem(prev: RunRecord, next: RunRecord): string | null {
  for (const k of ['runId', 'experiment', 'station', 'source', 'createdAt', 'analysisVersion', 'calibrations'] as const) {
    if (!same(prev[k], next[k])) return `the run's ${k} cannot change after recording`;
  }
  if (prev.state === 'completed' && next.state !== 'completed') return 'a completed run cannot be reopened';
  if (!isPrefix(prev.annotations, next.annotations)) return 'annotations can be added but not edited or removed';
  if (!isPrefix(prev.revisions, next.revisions)) return 'revisions can be added but not edited or removed';
  const revised = next.revisions.length > prev.revisions.length;
  if (next.trials.length < prev.trials.length) return 'trials cannot be removed';
  for (let i = 0; i < prev.trials.length; i++) {
    const a = prev.trials[i]!;
    const b = next.trials[i]!;
    const { state: sa, exclusionReason: ea, endedAt: _ea, sampleRange: ra, manual: ma, ...fixedA } = a;
    const { state: sb, exclusionReason: eb, endedAt: _eb, sampleRange: rb, manual: mb, ...fixedB } = b;
    if (!same(fixedA, fixedB)) return `trial ${a.index} cannot be edited`;
    if (sa !== 'recording') {
      if (!same(ra, rb) || !same(ma, mb)) return `trial ${a.index}'s samples and manual readings are fixed once it ended`;
      if (sa !== sb) {
        if (sb !== 'excluded' || !eb || !revised) return `trial ${a.index} can only change by being excluded with a reason and a revision`;
      } else if (ea !== eb) return `trial ${a.index}'s exclusion reason cannot change`;
    }
  }
  if (!same(prev.derived, next.derived) && !revised) return 'derived values can only change with a revision that says why';
  return null;
}

/** Runs that have stopped recording: completed, or interrupted and kept as they are. */
export const isFinalRun = (run: RunRecord): boolean => run.state !== 'recording';

/**
 * Saves a finished run and its samples. Idempotent: saving the same run again changes nothing, and a
 * later append-only state of the same run adds only what is new. Throws RunSaveError otherwise.
 */
export async function saveFinishedRun(store: RunStore, record: RunRecord, input: readonly Sample[]): Promise<RunSaveResult> {
  const { run, samples } = normalizeRun(record, input);
  if (!isFinalRun(run)) throw new RunSaveError('not-final', 'Finish the run before saving it.');
  for (const t of run.trials) {
    if (t.sampleRange && (t.sampleRange[0] < 0 || t.sampleRange[1] > samples.length || t.sampleRange[0] > t.sampleRange[1])) {
      throw new RunSaveError('invalid', `Trial ${t.index} points at samples that are not in the run.`);
    }
  }
  const existing = await store.getRun(run.runId);
  if (!existing) {
    await store.appendSamples(run.runId, 0, samples);
    await store.putRun(run);
    return { status: 'saved', runId: run.runId, samples: samples.length };
  }
  const problem = appendOnlyProblem(existing, run);
  if (problem) throw new RunSaveError('conflict', `This run is already saved and ${problem}. Record a correction as a revision instead.`);
  const stored = await store.getSamples(run.runId);
  if (samples.length < stored.length || !isPrefix(stored, samples.slice(0, stored.length))) {
    throw new RunSaveError('conflict', 'This run is already saved with different samples. Recorded samples cannot be replaced.');
  }
  const added = samples.slice(stored.length);
  if (!added.length && same(existing, run)) return { status: 'unchanged', runId: run.runId, samples: stored.length };
  if (added.length) await store.appendSamples(run.runId, stored.length, added);
  await store.putRun(run);
  return { status: 'extended', runId: run.runId, samples: samples.length };
}

// ---- Run files -----------------------------------------------------------------------------------

export interface RunBundle {
  format: typeof RUN_FILE_FORMAT;
  protocol: string;
  run: RunRecord;
  samples: Sample[];
  /** runChecksum(run, samples) */
  checksum: string;
  exportedAt?: string;
}

export function createRunBundle(record: RunRecord, input: readonly Sample[], exportedAt?: string): RunBundle {
  const { run, samples } = normalizeRun(record, input);
  return { format: RUN_FILE_FORMAT, protocol: PROTOCOL_VERSION, run, samples, checksum: runChecksum(run, samples), ...(exportedAt ? { exportedAt } : {}) };
}

export type RunBundleCheck =
  | { ok: true; run: RunRecord; samples: Sample[]; checksum: string }
  | { ok: false; code: 'format' | 'schema' | 'limits' | 'checksum' | 'unsafe-id'; reason: string };

const SAFE_RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Checks an already-parsed run file (parse untrusted text with a prototype-safe parser first): format,
 * limits, schema of the record and every sample, a run id that is safe to use as a key and in file
 * names, sample ranges inside the file, and the checksum over the validated content.
 */
export function checkRunBundle(value: unknown): RunBundleCheck {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, code: 'format', reason: 'This is not a run file.' };
  const v = value as Partial<RunBundle>;
  if (v.format !== RUN_FILE_FORMAT) return { ok: false, code: 'format', reason: `This is not a ${RUN_FILE_FORMAT} run file.` };
  if (!Array.isArray(v.samples) || v.samples.length > RUN_FILE_LIMITS.samples) return { ok: false, code: 'limits', reason: `A run file holds at most ${RUN_FILE_LIMITS.samples} samples.` };
  const run = RunRecord.safeParse(v.run);
  if (!run.success) return { ok: false, code: 'schema', reason: `The run record is not valid (${run.error.issues[0]?.path.join('/') || 'run'}: ${run.error.issues[0]?.message}).` };
  if (run.data.trials.length > RUN_FILE_LIMITS.trials) return { ok: false, code: 'limits', reason: `A run file holds at most ${RUN_FILE_LIMITS.trials} trials.` };
  if (!SAFE_RUN_ID.test(run.data.runId)) return { ok: false, code: 'unsafe-id', reason: 'The run id contains characters that are not allowed.' };
  const samples: Sample[] = [];
  for (let i = 0; i < v.samples.length; i++) {
    const s = Sample.safeParse(v.samples[i]);
    if (!s.success) return { ok: false, code: 'schema', reason: `Sample ${i} is not valid (${s.error.issues[0]?.path.join('/') || 'sample'}: ${s.error.issues[0]?.message}).` };
    if (s.data.source !== run.data.source) return { ok: false, code: 'schema', reason: `Sample ${i} has source ${s.data.source} but the run is ${run.data.source}.` };
    samples.push(s.data);
  }
  for (const t of run.data.trials) {
    if (t.sampleRange && (t.sampleRange[0] < 0 || t.sampleRange[1] > samples.length || t.sampleRange[0] > t.sampleRange[1])) {
      return { ok: false, code: 'schema', reason: `Trial ${t.index} points at samples that are not in the file.` };
    }
  }
  if (typeof v.checksum !== 'string') return { ok: false, code: 'checksum', reason: 'The run file has no checksum.' };
  const checksum = runChecksum(run.data, samples);
  if (checksum !== v.checksum) return { ok: false, code: 'checksum', reason: 'The run file does not match its checksum; it was changed or damaged after export.' };
  return { ok: true, run: run.data, samples, checksum };
}

/** A file name that is safe on every system: `together-run_<experiment>_<version>_<date>_<id8>.json`. */
export function runFileName(run: Pick<RunRecord, 'runId' | 'createdAt' | 'experiment'>): string {
  const clean = (s: string, max: number) => s.replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, max) || 'x';
  const date = /^\d{4}-\d{2}-\d{2}/.exec(run.createdAt)?.[0] ?? 'undated';
  return `together-run_${clean(run.experiment.id, 64)}_${clean(run.experiment.version, 16)}_${date}_${clean(run.runId, 8)}.json`;
}
