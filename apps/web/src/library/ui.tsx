// Small presentational pieces shared by Library, Classroom, Kits and Evidence.
import type { ReactNode } from 'react';
import type { ExperimentManifest, LibraryEntry, Readiness } from '@together/protocol';
import { READINESS_LABEL } from './data/readiness';
import { useStation as useConnection } from '../state';
import { hardwareRecord } from './data/validation';
import './spaces.css';

export function Space({ title, lede, children, wide }: { title: string; lede?: string; children: ReactNode; wide?: boolean }) {
  return (
    <main className={`sp${wide ? ' sp-wide' : ''}`}>
      <header className="sp-head">
        <h1>{title}</h1>
        {lede && <p className="sp-lede">{lede}</p>}
      </header>
      {children}
    </main>
  );
}

const READINESS_MARK: Record<Readiness, string> = {
  ready: '●',
  'needs-calibration': '◐',
  'needs-apparatus': '◐',
  'compatible-alternative': '◑',
  'missing-module': '○',
  'rehearsal-only': '◌',
  invalid: '×',
};

export function ReadinessPill({ readiness }: { readiness: Readiness }) {
  return (
    <span className={`pill r-${readiness}`}>
      <span aria-hidden="true">{READINESS_MARK[readiness]}</span> {READINESS_LABEL[readiness]}
    </span>
  );
}

/** Honest validation label; hardware claims name the configuration they ran on. */
export function validationText(entry: LibraryEntry, manifest?: ExperimentManifest, stationHash?: string): string {
  switch (entry.validation) {
    case 'draft':
      return 'Draft';
    case 'schema-valid':
      return 'Schema-valid';
    case 'compiled':
      return 'Compiled';
    case 'rehearsal-tested':
      return 'Rehearsal-tested';
    case 'hardware-tested': {
      const { record, matches } = hardwareRecord(manifest, stationHash);
      if (!record) return 'Hardware claim without evidence';
      return matches
        ? `Hardware-tested on this configuration · ${record.configurationHash.slice(0, 12)}`
        : `Tested on another configuration · ${record.configurationHash.slice(0, 12)}`;
    }
    case 'teacher-reviewed': {
      const r = manifest?.status.reviewedBy[0];
      return r ? `Teacher-reviewed (${r.role}, ${r.date})` : 'Teacher-reviewed';
    }
    case 'withdrawn':
      return 'Withdrawn';
  }
}

/**
 * Validation badge. "Hardware-tested" is shown as such only when a test record carries an evidence
 * link and its configuration hash matches the station in use; otherwise the badge says what is missing.
 */
export function ValidationBadge({ entry, manifest }: { entry: LibraryEntry; manifest?: ExperimentManifest }) {
  const stationHash = useConnection((s) => s.profile?.configurationHash);
  const text = validationText(entry, manifest, stationHash);
  const { record, matches } = entry.validation === 'hardware-tested' ? hardwareRecord(manifest, stationHash) : { record: undefined, matches: false };
  const cls = entry.validation === 'hardware-tested' && !matches ? 'v-unverified' : `v-${entry.validation}`;
  if (record) {
    return (
      <a className={`badge ${cls}`} href={record.evidence} target="_blank" rel="noreferrer" title={`Evidence for ${record.boardId}, ${record.date}`}>
        {text}
      </a>
    );
  }
  return <span className={`badge ${cls}`}>{text}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
