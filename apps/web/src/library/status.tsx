// How a catalog item is described at a glance: topic, age, duration, evidence and kit fit.
// Evidence is honest by construction: "Hardware-tested" needs a record with evidence that matches the
// station in use, and a fork never inherits its parent's hardware records.
import type { ReactNode } from 'react';
import type { ExperimentManifest, LibraryEntry, Readiness } from '@together/protocol';
import type { CatalogItem, InstallSource } from './data/catalog';
import type { PublishedPackage } from './data/shared';
import type { Assessment, StationKind } from './data/readiness';
import { hardwareRecord } from './data/validation';

export type Tone = 'ok' | 'neutral' | 'warn' | 'bad';

const TOPIC: Record<string, string> = {
  mechanics: 'Mechanics',
  kinematics: 'Kinematics',
  'optics-sensing': 'Optics and sensing',
  acoustics: 'Acoustics',
  thermal: 'Thermal',
  environment: 'Environment',
  computing: 'Computing',
  engineering: 'Engineering',
  other: 'Other',
};

export function topicLabel(family: string): string {
  return TOPIC[family] ?? family.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export const MODE_LABEL: Record<string, string> = {
  guided: 'Guided',
  inquiry: 'Inquiry',
  mystery: 'Mystery',
  demonstration: 'Demonstration',
};

/** "50 min", or "about 50 min" when the duration is an estimate rather than a timed trial. */
export function durationText(entry: LibraryEntry, manifest?: ExperimentManifest, long = false): string | undefined {
  const d = manifest?.learning.durationMin;
  const value = d?.value ?? entry.durationMin;
  if (value === undefined) return undefined;
  if (long && d?.basis === 'estimated') return `About ${value} min (estimate)`;
  return `${value} min`;
}

export function ageText(manifest?: ExperimentManifest): string | undefined {
  const a = manifest?.learning.ageBand?.trim();
  return a ? `Ages ${a}` : undefined;
}

/** Topic · Ages · Duration, skipping anything that was not authored. */
export function metaLine(item: CatalogItem): string {
  return [topicLabel(item.entry.family), ageText(item.manifest), durationText(item.entry, item.manifest)].filter(Boolean).join(' · ');
}

export interface Evidence {
  tone: Tone;
  /** Short label for rows. */
  label: string;
  /** One sentence for the detail view. */
  detail: string;
  href?: string;
}

/**
 * True when every hardware record on a fork also appears on its parent: the claim was copied, not earned.
 * Parents are looked up among local items and packages shared in this browser.
 */
export function inheritsHardwareClaim(item: CatalogItem, items: CatalogItem[], published: PublishedPackage[]): boolean {
  const m = item.manifest;
  const parent = m?.provenance.parent;
  if (!m || !parent || !m.status.hardwareTested.length) return false;
  const pm =
    items.find((i) => i.entry.id === parent.id && i.entry.version === parent.version && i.manifest)?.manifest ??
    published.find((p) => p.key === `${parent.id}@${parent.version}`)?.manifest;
  // Unknown parent: the claim cannot be shown to be its own, so it is not shown as earned.
  if (!pm) return true;
  const sig = (t: { configurationHash: string; evidence: string }) => `${t.configurationHash}|${t.evidence}`;
  const own = new Set(pm.status.hardwareTested.map(sig));
  return m.status.hardwareTested.every((t) => own.has(sig(t)));
}

export function evidenceOf(entry: LibraryEntry, manifest: ExperimentManifest | undefined, stationHash: string | undefined, inherited = false): Evidence {
  switch (entry.validation) {
    case 'withdrawn':
      return { tone: 'bad', label: 'Withdrawn', detail: 'Withdrawn by its authors.' };
    case 'hardware-tested': {
      if (inherited) return { tone: 'neutral', label: 'Untested on hardware', detail: 'A fork starts without its parent’s hardware evidence. Rehearse it, then test it on your instrument.' };
      const { record, matches } = hardwareRecord(manifest, stationHash);
      if (!record) return { tone: 'warn', label: 'Hardware claim without evidence', detail: 'The package says it was tested on hardware but links no evidence, so the claim is not shown as verified.' };
      const config = record.configurationHash.slice(0, 12);
      return matches
        ? { tone: 'ok', label: 'Hardware-tested', detail: `Tested on this instrument configuration (${config}) on ${record.date}.`, href: record.evidence }
        : { tone: 'warn', label: 'Tested on another setup', detail: `Tested on configuration ${config} on ${record.date}. Your instrument has not been checked against it.`, href: record.evidence };
    }
    case 'teacher-reviewed': {
      const r = manifest?.status.reviewedBy[0];
      return { tone: 'neutral', label: 'Teacher-reviewed', detail: r ? `Reviewed by a ${r.role} on ${r.date}. Not tested on hardware.` : 'Reviewed by a teacher. Not tested on hardware.' };
    }
    case 'rehearsal-tested':
      return { tone: 'neutral', label: 'Rehearsal-tested', detail: 'Runs end to end on labelled rehearsal data. Not yet run on a physical instrument.' };
    case 'compiled':
      return { tone: 'neutral', label: 'Untested on hardware', detail: 'Passes the experiment checks.' };
    case 'schema-valid':
      return { tone: 'neutral', label: 'Untested on hardware', detail: 'The package is well formed.' };
    case 'draft':
    default:
      return { tone: 'neutral', label: 'Untested on hardware', detail: 'Draft. Try it first with labelled rehearsal data.' };
  }
}

export interface Fit { tone: Tone; label: string }

/** How the item fits the station being checked against. Rows show nothing for a rehearsal station. */
export function fitOf(a: Assessment | undefined, station: StationKind, moduleName: (id: string) => string): Fit | undefined {
  if (!a) return undefined;
  const r: Readiness = a.readiness;
  if (r === 'rehearsal-only') return station === 'rehearsal' ? undefined : { tone: 'neutral', label: 'Rehearsal only' };
  if (r === 'invalid') return { tone: 'bad', label: 'Cannot run' };
  if (r === 'missing-module') {
    const first = a.missingModules[0];
    if (first) return { tone: 'warn', label: `Needs ${moduleName(first)}` };
    if (a.why.some((w) => / Hz;/.test(w))) return { tone: 'warn', label: 'Sensor rate too low' };
    return { tone: 'warn', label: 'Needs a module you do not have' };
  }
  const where = station === 'connected' ? 'this instrument' : 'your kit';
  if (r === 'needs-calibration') return { tone: 'warn', label: 'Needs calibration' };
  if (r === 'compatible-alternative') return { tone: 'ok', label: `Fits ${where} (alternative sensor)` };
  return { tone: 'ok', label: `Fits ${where}` };
}

const SOURCE: Record<InstallSource, string> = {
  file: 'Installed from file',
  catalog: 'Installed from this browser',
  link: 'Installed from link',
  fork: 'Fork',
  version: 'New version',
  studio: 'Installed from Studio',
};

export function originText(item: CatalogItem): string {
  if (item.origin === 'project') return 'Included';
  return SOURCE[item.installed?.source ?? 'file'];
}

/** A small status word with a non-colour mark, so tone is never the only signal. */
export function StatusMark({ tone, children }: { tone: Tone; children: ReactNode }) {
  const mark = tone === 'ok' ? '●' : tone === 'warn' ? '◐' : tone === 'bad' ? '×' : '○';
  return (
    <span className={`lib-mark lib-mark--${tone}`}>
      <span aria-hidden="true" className="lib-mark__dot">{mark}</span>
      {children}
    </span>
  );
}
