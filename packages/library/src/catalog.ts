/** The library index: one LibraryEntry per packed experiment, as served to the web app. */
import { hashManifest } from '@together/compiler';
import { LibraryEntry, type CompilerDiagnostic, type ExperimentManifest } from '@together/protocol';
import { diag, type PackageFiles } from './format.js';

export interface IndexInput {
  manifest: ExperimentManifest;
  packageHash: string;
  /** Relative URL of the packed archive. */
  href: string;
  sharing?: LibraryEntry['sharing'];
  /** The package's files; when given, hardware evidence paths must exist here or in the repo evidence. */
  files?: PackageFiles;
}

export interface BadgeContext {
  /** Checks a repo-level evidence path (e.g. "evidence/hardware/run.json"); the Node build passes a file-system check. */
  repoEvidenceExists?: (path: string) => boolean;
  /** Manifests in the library by "id@version", used to verify a fork's parent hash. */
  manifests?: ReadonlyMap<string, ExperimentManifest>;
}

export interface BadgeDecision {
  hardwareTested: boolean;
  /** Why a claimed badge was not shown. */
  reason?: string;
}

const sameClaim = (a: ExperimentManifest['status']['hardwareTested'][number], b: typeof a) =>
  a.configurationHash === b.configurationHash && a.boardId === b.boardId && a.date === b.date && a.evidence === b.evidence;

/**
 * The hardware-tested badge is a claim in the manifest, so it is only shown when it can be backed:
 * every claim's evidence file exists (in the package or the repo evidence folder, when either can be
 * checked), and a fork names its parent by hash, that hash matches the parent in the library, and its
 * claims are not the parent's claims copied over.
 */
export function hardwareBadge(input: IndexInput, ctx: BadgeContext = {}): BadgeDecision {
  const m = input.manifest;
  const claims = m.status.hardwareTested;
  if (claims.length === 0) return { hardwareTested: false };

  const canCheckEvidence = input.files !== undefined || ctx.repoEvidenceExists !== undefined;
  if (canCheckEvidence) {
    for (const c of claims) {
      const inPackage = input.files !== undefined && Object.prototype.hasOwnProperty.call(input.files, c.evidence);
      const inRepo = ctx.repoEvidenceExists?.(c.evidence) ?? false;
      if (!inPackage && !inRepo) return { hardwareTested: false, reason: `its evidence file "${c.evidence}" is not in the package or the evidence folder` };
    }
  }

  const parent = m.provenance.parent;
  if (parent) {
    if (!parent.hash) return { hardwareTested: false, reason: `it is a fork of ${parent.id}@${parent.version} with no parent hash, so the claim cannot be traced` };
    if (ctx.manifests) {
      const p = ctx.manifests.get(`${parent.id}@${parent.version}`);
      if (!p) return { hardwareTested: false, reason: `its parent ${parent.id}@${parent.version} is not in the library, so the parent hash cannot be checked` };
      if (hashManifest(p) !== parent.hash) return { hardwareTested: false, reason: `the parent hash does not match ${parent.id}@${parent.version}` };
      if (claims.every((c) => p.status.hardwareTested.some((pc) => sameClaim(c, pc)))) {
        return { hardwareTested: false, reason: `its hardware claims are copied from ${parent.id}@${parent.version}` };
      }
    }
  }
  return { hardwareTested: true };
}

export function toLibraryEntry(input: IndexInput, ctx: BadgeContext = {}): LibraryEntry {
  const { manifest: m, packageHash, href, sharing = 'public' } = input;
  const requires = [...new Set(m.apparatus.requires.flatMap((r) => r.accepts))];
  return LibraryEntry.parse({
    id: m.id,
    version: m.version,
    title: m.title,
    summary: m.summary,
    family: m.family,
    question: m.learning.question,
    mode: m.learning.mode,
    ...(m.learning.durationMin ? { durationMin: m.learning.durationMin.value } : {}),
    requires,
    validation: m.status.validation,
    hardwareTested: hardwareBadge(input, ctx).hardwareTested,
    authors: m.provenance.authors,
    license: m.provenance.license,
    ...(m.provenance.parent ? { parent: `${m.provenance.parent.id}@${m.provenance.parent.version}` } : {}),
    packageHash,
    manifestHash: hashManifest(m),
    href,
    sharing,
  });
}

/** Builds the index plus warnings for badges that were claimed but not shown. */
export function buildIndexReport(
  entries: readonly IndexInput[],
  ctx: Omit<BadgeContext, 'manifests'> = {},
): { entries: LibraryEntry[]; warnings: CompilerDiagnostic[] } {
  const manifests = new Map<string, ExperimentManifest>();
  for (const e of entries) {
    const key = `${e.manifest.id}@${e.manifest.version}`;
    if (manifests.has(key)) throw new Error(`${key} appears twice in the library.`);
    manifests.set(key, e.manifest);
  }
  const warnings: CompilerDiagnostic[] = [];
  const out = entries.map((e) => {
    const badge = hardwareBadge(e, { ...ctx, manifests });
    if (badge.reason) {
      warnings.push(diag('warning', 'BADGE_NOT_SHOWN', '/status/hardwareTested', `${e.manifest.id}@${e.manifest.version} claims hardware testing, but the badge is not shown: ${badge.reason}.`, 'Record a new hardware run for this version with its evidence file, or remove the claim.'));
    }
    return toLibraryEntry(e, { ...ctx, manifests });
  });
  out.sort(
    (a, b) =>
      a.family.localeCompare(b.family) ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id) ||
      compareVersions(b.version, a.version),
  );
  return { entries: out, warnings };
}

/** Builds the index, sorted by family then title, newest version first. Duplicate id@version is an error. */
export function buildIndex(entries: readonly IndexInput[], ctx: Omit<BadgeContext, 'manifests'> = {}): LibraryEntry[] {
  return buildIndexReport(entries, ctx).entries;
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
