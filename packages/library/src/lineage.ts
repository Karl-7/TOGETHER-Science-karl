/** Versions and forks. A fork records exactly what it came from and starts its own evidence from zero. */
import { hashManifest } from '@together/compiler';
import type { ExperimentManifest } from '@together/protocol';

export type BumpLevel = 'major' | 'minor' | 'patch';

export function bumpVersion(version: string, level: BumpLevel = 'patch'): string {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) throw new Error(`"${version}" is not a version like 1.2.3`);
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (level === 'major') return `${major + 1}.0.0`;
  if (level === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/** Lower-case, hyphenated id segment from free text ("Ms. Ek" -> "ms-ek"). */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/, '');
  return slug || 'fork';
}

export interface ForkOptions {
  /** "id" (default): a new experiment `<id>-<suffix>` at 0.1.0. "version": same id, next minor version. */
  mode?: 'id' | 'version';
  /** Explicit new id; overrides the generated suffix. */
  id?: string;
  /** Id suffix; defaults to a slug of the author's name. */
  suffix?: string;
}

/**
 * Forks a manifest for a new author. The fork points at its parent by id, version and manifest hash,
 * restarts at draft, and never inherits hardware-tested or review evidence: those belong to the parent.
 */
export async function forkManifest(
  m: ExperimentManifest,
  author: string,
  options: ForkOptions = {},
): Promise<ExperimentManifest> {
  const parentHash = await hashManifest(m);
  const fork = structuredClone(m);
  const mode = options.mode ?? 'id';
  if (mode === 'version') {
    fork.version = bumpVersion(m.version, 'minor');
  } else {
    fork.id = options.id ?? `${m.id}-${slugify(options.suffix ?? author)}`;
    fork.version = '0.1.0';
  }
  if (fork.id === m.id && fork.version === m.version) throw new Error('A fork needs a new id or version.');
  fork.provenance = {
    ...fork.provenance,
    authors: [author],
    parent: { id: m.id, version: m.version, hash: parentHash },
    changelog: [{ version: fork.version, note: `Forked from ${m.id}@${m.version}.`, scope: 'content' }],
  };
  fork.status = { validation: 'draft', hardwareTested: [], reviewedBy: [] };
  return fork;
}
