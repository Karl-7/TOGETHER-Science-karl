/** The library index: one LibraryEntry per packed experiment, as served to the web app. */
import { LibraryEntry, type ExperimentManifest } from '@together/protocol';

export interface IndexInput {
  manifest: ExperimentManifest;
  packageHash: string;
  /** Relative URL of the packed archive. */
  href: string;
  sharing?: LibraryEntry['sharing'];
}

export function toLibraryEntry({ manifest: m, packageHash, href, sharing = 'public' }: IndexInput): LibraryEntry {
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
    hardwareTested: m.status.hardwareTested.length > 0,
    authors: m.provenance.authors,
    license: m.provenance.license,
    ...(m.provenance.parent ? { parent: `${m.provenance.parent.id}@${m.provenance.parent.version}` } : {}),
    packageHash,
    href,
    sharing,
  });
}

/** Builds the index, newest version per id first, sorted by family then title. Duplicate id@version is an error. */
export function buildIndex(entries: readonly IndexInput[]): LibraryEntry[] {
  const seen = new Set<string>();
  const out = entries.map((e) => {
    const key = `${e.manifest.id}@${e.manifest.version}`;
    if (seen.has(key)) throw new Error(`${key} appears twice in the library.`);
    seen.add(key);
    return toLibraryEntry(e);
  });
  return out.sort(
    (a, b) =>
      a.family.localeCompare(b.family) ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id) ||
      compareVersions(b.version, a.version),
  );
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
