import { useEffect, type ReactNode } from 'react';
import { create } from 'zustand';
import type { SourceKind } from '@together/protocol';
import { defineDictionary, useT } from '../i18n';
import { cx } from './cx';

/**
 * What the data on screen is, in one word a novice understands.
 * - live: real samples are arriving from an instrument right now (never on a socket alone)
 * - recorded: a saved physical run is being shown
 * - rehearsal: synthetic data (always labelled)
 * - theory: model output only
 * - waiting: an instrument answered but no sample has arrived yet
 * - checking: looking for an instrument
 * - none: no instrument and nothing to show
 */
export type StatusMode = 'live' | 'recorded' | 'rehearsal' | 'theory' | 'waiting' | 'checking' | 'none';

export const statusMessages = defineDictionary(
  {
    'status.live': 'Live',
    'status.recorded': 'Recorded',
    'status.rehearsal': 'Rehearsal',
    'status.theory': 'Theory',
    'status.waiting': 'Waiting for data',
    'status.checking': 'Checking',
    'status.none': 'No instrument',
    'status.liveLong': 'Live data from the instrument',
    'status.recordedLong': 'A recorded physical run',
    'status.rehearsalLong': 'Rehearsal data, not a measurement',
    'status.theoryLong': 'Model values, not a measurement',
    'status.waitingLong': 'Instrument found, waiting for the first reading',
    'status.checkingLong': 'Looking for an instrument',
    'status.noneLong': 'No instrument connected',
  },
  {
    'status.live': 'Live',
    'status.recorded': 'Inspelad',
    'status.rehearsal': 'Övning',
    'status.theory': 'Teori',
    'status.waiting': 'Väntar på data',
    'status.checking': 'Söker',
    'status.none': 'Inget instrument',
    'status.liveLong': 'Livedata från instrumentet',
    'status.recordedLong': 'En inspelad fysisk mätning',
    'status.rehearsalLong': 'Övningsdata, inte en mätning',
    'status.theoryLong': 'Modellvärden, inte en mätning',
    'status.waitingLong': 'Instrument hittat, väntar på första avläsningen',
    'status.checkingLong': 'Letar efter ett instrument',
    'status.noneLong': 'Inget instrument anslutet',
  },
);

/** Map a data source kind to its status mode. */
export function modeFromSource(source: SourceKind): StatusMode {
  switch (source) {
    case 'physical-live':
      return 'live';
    case 'physical-recorded':
      return 'recorded';
    case 'theoretical':
      return 'theory';
    default:
      return 'rehearsal';
  }
}

/** Line pattern per mode: the same vocabulary as evidence lines (solid = physical, dashed = synthetic, dotted = model). */
function Glyph({ mode }: { mode: StatusMode }) {
  if (mode === 'checking' || mode === 'waiting') {
    return (
      <svg className="ts-status__glyph" width="18" height="10" viewBox="0 0 18 10" aria-hidden="true" focusable="false">
        <circle cx="3" cy="5" r="1.6" /><circle cx="9" cy="5" r="1.6" /><circle cx="15" cy="5" r="1.6" />
      </svg>
    );
  }
  if (mode === 'none') {
    return (
      <svg className="ts-status__glyph" width="18" height="10" viewBox="0 0 18 10" aria-hidden="true" focusable="false">
        <circle cx="9" cy="5" r="3.6" fill="none" strokeWidth="1.5" />
        <line x1="5.5" y1="8.5" x2="12.5" y2="1.5" strokeWidth="1.5" />
      </svg>
    );
  }
  const dash = mode === 'rehearsal' ? '4 3' : mode === 'theory' ? '1.5 2.5' : undefined;
  return (
    <svg className="ts-status__glyph" width="18" height="10" viewBox="0 0 18 10" aria-hidden="true" focusable="false">
      <line x1="1" y1="5" x2="17" y2="5" strokeWidth={mode === 'live' ? 3 : 2} strokeDasharray={dash} strokeLinecap="butt" />
    </svg>
  );
}

export interface StatusLineProps {
  mode: StatusMode;
  /** Short detail after the word, e.g. "Pendulum, 3 Dec" or a station name. */
  detail?: ReactNode;
  /** Replace the default word (keep it honest; never relabel a source). */
  label?: string;
  /** One contextual action, e.g. a quiet "Connect instrument" button. */
  action?: ReactNode;
  size?: 'sm' | 'md';
  /** Announce changes politely (default true). Turn off when several lines share a screen. */
  announce?: boolean;
  className?: string;
}

/**
 * The single honest source/mode readout for a screen: a line-pattern glyph + one word + optional detail.
 * Meaning never relies on colour. Put exactly one near the data it describes.
 */
export function StatusLine({ mode, detail, label, action, size = 'md', announce = true, className }: StatusLineProps) {
  const t = useT(statusMessages);
  const word = label ?? t(`status.${mode}` as const);
  const long = t(`status.${mode}Long` as const);
  return (
    <div className={cx('ts-status', `ts-status--${mode}`, `ts-status--${size}`, className)} data-mode={mode}>
      <span role={announce ? 'status' : undefined} className="ts-status__text" title={long}>
        <Glyph mode={mode} />
        <span className="ts-status__word">{word}</span>
        <span className="sr-only">. {long}</span>
        {detail && <span className="ts-status__detail">{detail}</span>}
      </span>
      {action && <span className="ts-status__action">{action}</span>}
    </div>
  );
}

/* ---------- Page source report ---------- */

interface PageSourceStore {
  source: SourceKind | null;
  set: (s: SourceKind | null) => void;
}

const usePageSourceStore = create<PageSourceStore>()((set) => ({ source: null, set: (source) => set({ source }) }));

/**
 * A page tells the app frame which source its main data currently comes from (e.g. the Lab showing a recorded run),
 * so the top-bar status agrees with the page. Pass null when the page shows no data. Cleared on unmount.
 */
export function useReportSource(source: SourceKind | null | undefined): void {
  const set = usePageSourceStore((s) => s.set);
  useEffect(() => {
    set(source ?? null);
    return () => set(null);
  }, [source, set]);
}

/** The source the current page reported, or null. Used by the shell's status readout. */
export function useReportedSource(): SourceKind | null {
  return usePageSourceStore((s) => s.source);
}
