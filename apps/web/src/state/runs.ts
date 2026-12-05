// Runs saved on this device. The Lab saves a run when it is finished; Compare's "On this device"
// reads the same store. Everything stays in this browser's IndexedDB ("together-runs"): nothing is
// uploaded. Export writes a checksummed run file, which is also the way to back runs up or move them.
import { useEffect, useState } from 'react';
import type { RunRecord, Sample } from '@together/protocol';
import {
  IndexedDbRunStore, MemoryRunStore, RUN_FILE_LIMITS, RunSaveError, checkRunBundle, createRunBundle, runFileName, saveFinishedRun,
  type RunSaveResult, type RunStore, type RunSummary,
} from '@together/runtime';
import { parseJsonSafely } from '@together/library';

/** IndexedDB database the device store uses (the runtime default, which Compare also opens). */
export const DEVICE_RUN_DB = 'together-runs';

let store: RunStore | undefined;
let persistent = false;

/** The device run store: IndexedDB when available, otherwise memory for this tab only. */
export function deviceRunStore(): RunStore {
  if (!store) {
    persistent = IndexedDbRunStore.isSupported();
    store = persistent ? new IndexedDbRunStore(DEVICE_RUN_DB) : new MemoryRunStore();
  }
  return store;
}

/** False when runs only last until the tab closes (no IndexedDB, e.g. some private modes). */
export function runsPersist(): boolean {
  deviceRunStore();
  return persistent;
}

/** For tests: use another store. */
export function setDeviceRunStore(s: RunStore, isPersistent = false): void {
  store = s;
  persistent = isPersistent;
  notify();
}

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((l) => l());
}
export function onRunsChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

/**
 * Saves a finished run (state completed or interrupted) with all its samples. Idempotent: calling it
 * again with the same run is a no-op, and a later state of the same run (annotation, exclusion with a
 * revision) appends. Throws RunSaveError ('not-final' | 'invalid' | 'conflict') otherwise.
 *
 * Lab: `rm.finish(); await saveRun(rm.record!, rm.samples());`
 */
export async function saveRun(record: RunRecord, samples: readonly Sample[]): Promise<RunSaveResult> {
  const result = await saveFinishedRun(deviceRunStore(), record, samples);
  if (result.status !== 'unchanged') notify();
  return result;
}

/** Newest first. Optional filter by experiment id. */
export async function listRuns(filter: { experimentId?: string } = {}): Promise<RunSummary[]> {
  try {
    const all = await deviceRunStore().listRuns();
    return filter.experimentId ? all.filter((r) => r.experimentId === filter.experimentId) : all;
  } catch {
    return [];
  }
}

export async function getRun(runId: string): Promise<{ run: RunRecord; samples: Sample[] } | undefined> {
  const s = deviceRunStore();
  const run = await s.getRun(runId);
  if (!run) return undefined;
  return { run, samples: await s.getSamples(runId) };
}

export interface RunsState { runs: RunSummary[]; loading: boolean; persistent: boolean }

/** Saved runs, kept current as runs are saved or imported. */
export function useRuns(filter: { experimentId?: string } = {}): RunsState {
  const [state, setState] = useState<RunsState>({ runs: [], loading: true, persistent: true });
  const [tick, setTick] = useState(0);
  useEffect(() => onRunsChange(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    let live = true;
    void listRuns(filter).then((runs) => live && setState({ runs, loading: false, persistent: runsPersist() }));
    return () => {
      live = false;
    };
  }, [tick, filter.experimentId]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

// ---- Files -----------------------------------------------------------------------------------------

export interface RunFile { fileName: string; text: string; blob: Blob }

/** A checksummed `together.run/0.1` file for one saved run, with a safe file name. */
export async function exportRunFile(runId: string, now: () => Date = () => new Date()): Promise<RunFile> {
  const saved = await getRun(runId);
  if (!saved) throw new Error('That run is not saved on this device.');
  const text = JSON.stringify(createRunBundle(saved.run, saved.samples, now().toISOString()), null, 1);
  return { fileName: runFileName(saved.run), text, blob: new Blob([text], { type: 'application/json' }) };
}

/** Starts a browser download of a run file. */
export function downloadRunFile(file: RunFile): void {
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export type ImportRunResult =
  | { ok: true; status: RunSaveResult['status']; run: RunRecord; samples: number }
  | { ok: false; code: 'too-large' | 'unreadable' | 'format' | 'schema' | 'limits' | 'checksum' | 'unsafe-id' | 'conflict'; reason: string };

/**
 * Imports a run file: size limit, prototype-safe JSON, schema, limits and checksum, then the same
 * idempotent append-only save as the Lab uses. Importing the same file twice keeps one run.
 */
export async function importRunFile(input: Blob | string | Uint8Array): Promise<ImportRunResult> {
  const size = typeof input === 'string' ? input.length : input instanceof Uint8Array ? input.length : input.size;
  if (size > RUN_FILE_LIMITS.bytes) return { ok: false, code: 'too-large', reason: `Run files are limited to ${RUN_FILE_LIMITS.bytes / (1024 * 1024)} MiB.` };
  let data: string | Uint8Array;
  try {
    data = typeof input === 'string' || input instanceof Uint8Array ? input : new Uint8Array(await input.arrayBuffer());
  } catch {
    return { ok: false, code: 'unreadable', reason: 'The file could not be read.' };
  }
  const parsed = parseJsonSafely(data, { maxBytes: RUN_FILE_LIMITS.bytes });
  if (!parsed.ok) return { ok: false, code: parsed.code === 'TOO_LARGE' ? 'too-large' : 'unreadable', reason: parsed.reason };
  const checked = checkRunBundle(parsed.value);
  if (!checked.ok) return { ok: false, code: checked.code, reason: checked.reason };
  try {
    const saved = await saveRun(checked.run, checked.samples);
    return { ok: true, status: saved.status, run: checked.run, samples: saved.samples };
  } catch (e) {
    if (e instanceof RunSaveError) return { ok: false, code: e.code === 'conflict' ? 'conflict' : 'schema', reason: e.message };
    throw e;
  }
}

export { RunSaveError };
export type { RunSaveResult, RunSummary };
