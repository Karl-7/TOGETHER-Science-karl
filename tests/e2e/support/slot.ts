// Global setup: hold one browser slot for the whole run. A slot is a directory created atomically with
// mkdir under E2E_LOCK_DIR (shared with other browser work on the same machine); if every slot is taken,
// wait and try again. The returned function releases the slot.
import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LOCK_ROOT = process.env.E2E_LOCK_DIR ?? path.join(os.tmpdir(), 'together-e2e-locks');
const SLOTS = ['b1', 'b2'];
const WAIT_MS = 15_000;
const GIVE_UP_MS = 30 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function tryTake(): string | undefined {
  mkdirSync(LOCK_ROOT, { recursive: true });
  for (const slot of SLOTS) {
    const dir = path.join(LOCK_ROOT, slot);
    try {
      mkdirSync(dir); // atomic: throws EEXIST when someone else holds it
      return dir;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  return undefined;
}

export default async function globalSetup(): Promise<() => void> {
  // CI machines run one job at a time; the slot only matters on the shared development laptop.
  if (process.env.CI || process.env.E2E_NO_SLOT) return () => {};
  const started = Date.now();
  let held = tryTake();
  while (!held) {
    if (Date.now() - started > GIVE_UP_MS) throw new Error(`No browser slot free in ${LOCK_ROOT} after 30 minutes`);
    console.log(`[e2e] both browser slots busy; waiting ${WAIT_MS / 1000} s`);
    await sleep(WAIT_MS);
    held = tryTake();
  }
  console.log(`[e2e] holding browser slot ${held}`);
  const release = () => {
    try {
      rmSync(held!, { recursive: true, force: true });
    } catch {
      /* already gone */
    }
  };
  // Release even when the run is interrupted.
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { release(); process.exit(130); });
  process.once('exit', release);
  return release;
}
