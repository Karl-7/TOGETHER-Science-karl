// Small presentational pieces shared by Library, Classroom, Kits and Evidence.
import type { ReactNode } from 'react';
import type { ExperimentManifest, LibraryEntry, Readiness } from '@together/protocol';
import { READINESS_LABEL } from './data/readiness';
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
export function validationText(entry: LibraryEntry, manifest?: ExperimentManifest): string {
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
      const t = manifest?.status.hardwareTested[0];
      return t ? `Hardware-tested on ${t.boardId} · ${t.configurationHash.slice(0, 8)}` : 'Hardware-tested (no record attached)';
    }
    case 'teacher-reviewed': {
      const r = manifest?.status.reviewedBy[0];
      return r ? `Teacher-reviewed (${r.role}, ${r.date})` : 'Teacher-reviewed';
    }
    case 'withdrawn':
      return 'Withdrawn';
  }
}

export function ValidationBadge({ entry, manifest }: { entry: LibraryEntry; manifest?: ExperimentManifest }) {
  return <span className={`badge v-${entry.validation}`}>{validationText(entry, manifest)}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
