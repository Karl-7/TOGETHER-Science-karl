// Package operations the Library performs: verify an archive, repack a changed manifest with the
// original files, fork, and cut a new version. Every archive that enters a workspace has been
// through unpackExperiment (paths, sizes, file types, checksums, schema) first.
import { stringify } from 'yaml';
import { ExperimentManifest } from '@together/protocol';
import {
  bumpVersion, compareVersions, diffManifests, forkManifest, packExperiment, unpackExperiment,
  type BumpLevel, type ManifestDiff,
} from '@together/library';

export type Verified =
  | { ok: true; manifest: ExperimentManifest; bytes: Uint8Array; packageHash: string; warnings: string[] }
  | { ok: false; reasons: string[] };

export function describeDiagnostic(d: unknown): string {
  if (typeof d === 'string') return d;
  const o = d as { message?: string; code?: string; path?: string };
  return [o.message ?? o.code, o.path && `(${o.path})`].filter(Boolean).join(' ') || JSON.stringify(d);
}

/** Opens and checks an archive. Nothing is installed from an archive that fails here. */
export async function verifyPackage(bytes: Uint8Array): Promise<Verified> {
  let out: Awaited<ReturnType<typeof unpackExperiment>>;
  try {
    out = await unpackExperiment(bytes);
  } catch (err) {
    return { ok: false, reasons: [err instanceof Error ? err.message : String(err)] };
  }
  const errors = out.diagnostics.filter((d) => d.severity === 'error');
  const parsed = ExperimentManifest.safeParse(out.manifest);
  if (!out.ok || errors.length || !parsed.success || !out.meta) {
    const reasons = errors.map(describeDiagnostic);
    if (out.manifest && !parsed.success) reasons.push(...parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('/') || 'manifest'}: ${i.message}`));
    return { ok: false, reasons: reasons.length ? reasons : ['The archive could not be read as an experiment package.'] };
  }
  const warnings = out.diagnostics.filter((d) => d.severity === 'warning').map(describeDiagnostic);
  return { ok: true, manifest: parsed.data, bytes, packageHash: out.meta.packageHash, warnings };
}

/** Packs a manifest, keeping the content and fixture files of the archive it came from. */
export async function repack(m: ExperimentManifest, base?: Uint8Array): Promise<{ bytes: Uint8Array; packageHash: string }> {
  const files: Record<string, Uint8Array | string> = {};
  if (base) {
    const old = await unpackExperiment(base);
    if (old.ok) Object.assign(files, old.files);
  }
  files['experiment.yaml'] = stringify(m);
  const packed = await packExperiment(files);
  return { bytes: packed.archive, packageHash: packed.hash };
}

/** The two things a teacher most often adapts without opening Studio. */
export interface QuickEdits { question?: string; repeats?: number }

export function applyEdits(m: ExperimentManifest, edits: QuickEdits): ExperimentManifest {
  const out = structuredClone(m);
  const q = edits.question?.trim();
  if (q && q !== m.learning.question) out.learning.question = q;
  if (edits.repeats && edits.repeats > 0 && edits.repeats !== m.acquisition.trials.repeats) out.acquisition.trials.repeats = Math.round(edits.repeats);
  return out;
}

const scopeOf = (d: ManifestDiff): 'content' | 'protocol' | 'analysis' | 'visual' => {
  const s = d.scopes.find((x) => x !== 'apparatus') ?? (d.scopes.includes('apparatus') ? 'protocol' : 'content');
  return s as 'content' | 'protocol' | 'analysis' | 'visual';
};

/**
 * Forks a package for a new author. forkManifest restarts validation at draft and drops the parent's
 * hardware and review evidence; the changelog keeps who the parent came from, so attribution travels
 * inside the package.
 */
export async function forkPackage(
  parent: ExperimentManifest,
  parentBytes: Uint8Array | undefined,
  author: string,
  publisher: string | undefined,
  edits: QuickEdits,
): Promise<{ manifest: ExperimentManifest; bytes: Uint8Array; packageHash: string }> {
  const fork = applyEdits(await forkManifest(parent, author), edits);
  const credit = `Forked from ${parent.id}@${parent.version} by ${parent.provenance.authors.join(', ')}${publisher ? `, as published by ${publisher}` : ''}.`;
  const diff = diffManifests(parent, fork);
  fork.provenance.changelog = [{ version: fork.version, note: credit, scope: scopeOf(diff) }];
  const packed = await repack(fork, parentBytes);
  return { manifest: fork, ...packed };
}

/** Next version of an existing package with the smallest honest bump for what changed. */
export async function nextVersion(
  m: ExperimentManifest,
  bytes: Uint8Array | undefined,
  author: string,
  edits: QuickEdits,
  note: string,
): Promise<{ manifest: ExperimentManifest; bytes: Uint8Array; packageHash: string; diff: ManifestDiff }> {
  const edited = applyEdits(m, edits);
  const diff = diffManifests(m, edited);
  if (!diff.changes.length) throw new Error('Nothing changed, so there is no new version to publish.');
  const level: BumpLevel = diff.suggestedBump ?? 'patch';
  edited.version = bumpVersion(m.version, level);
  if (!edited.provenance.authors.includes(author)) edited.provenance.authors = [...edited.provenance.authors, author];
  edited.provenance.changelog = [...edited.provenance.changelog, { version: edited.version, note: note.trim() || diff.changes.map((c) => c.summary).join('; '), scope: scopeOf(diff) }];
  // Evidence belongs to the version it was gathered on, so a new version starts without it. The archive
  // has passed the schema check when packed, which is all that can honestly be claimed for it now.
  edited.status = { validation: diff.invalidatesCompatibility || m.status.validation === 'draft' ? 'draft' : 'schema-valid', hardwareTested: [], reviewedBy: [] };
  const packed = await repack(edited, bytes);
  return { manifest: edited, ...packed, diff };
}

export { compareVersions, diffManifests };
export type { ManifestDiff };
