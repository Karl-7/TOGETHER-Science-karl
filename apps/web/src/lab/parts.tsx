// Small Lab pieces: the persistent source line, the reading, the throttled announcer, the compact hook.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SourceKind } from '@together/protocol';
import { modeFromSource, StatusLine, type StatusMode } from '../design';
import { useLocale, useT, type TFunction } from '../i18n';
import { labMessages } from './messages';
import { ageText, type SourceView } from './source';

export type T = TFunction<typeof labMessages>;
export const useLabT = () => useT(labMessages);

const SOURCE_OF_MODE: Record<NonNullable<SourceView['mode']>, SourceKind> = {
  live: 'physical-live', recorded: 'physical-recorded', rehearsal: 'synthetic-fixture',
};
const MODE_KEY = { live: 'mode.live', recorded: 'mode.recorded', rehearsal: 'mode.rehearsal' } as const;

/** The status words for a source view, e.g. "10 readings/s" or "No new readings for 6 s". */
export function statusWords(t: T, view: SourceView, rateHz: number, fmt: (n: number) => string): string {
  const age = view.ageS !== null ? ageText(view.ageS) : '';
  switch (view.status) {
    case 'none': return t('status.none');
    case 'connecting': return t('status.connecting');
    case 'waiting': return t('status.waiting');
    case 'receiving': return t('status.receiving', { rate: fmt(rateHz) });
    case 'stale': return t('status.stale', { age });
    case 'lost': return t('status.lost', { age });
    case 'ended': return t('status.ended', { age });
    case 'failed': return t('status.failed');
  }
}

/** The shared status mode for a source view. Only arriving samples give live/recorded/rehearsal. */
export function statusMode(view: SourceView): StatusMode {
  switch (view.status) {
    case 'none': case 'failed': case 'lost': return 'none';
    case 'connecting': return 'checking';
    case 'waiting': return 'waiting';
    default: return view.mode ? modeFromSource(SOURCE_OF_MODE[view.mode]) : 'none';
  }
}

/**
 * One persistent line: the mode (words + line pattern, from the samples), what the source is doing now,
 * and the latest reading. Nothing reads as connected before samples arrive.
 */
export function SourceLine({ view, rateHz, value, unit, compact, action, review }: {
  view: SourceView; rateHz: number; value: number | undefined; unit: string; compact?: boolean;
  /** One contextual action, e.g. "Choose a source" or "Change". */
  action?: ReactNode;
  /** When reviewing a recorded trial: that trial's source and label instead of the live one. */
  review?: { source: SourceKind; label: string };
}) {
  const t = useLabT();
  const { formatNumber } = useLocale();
  const fmtRate = (n: number) => formatNumber(n, { maximumFractionDigits: n < 10 ? 1 : 0 });
  if (review) {
    return (
      <div className="lab-sourceline" data-status="review" data-compact={compact || undefined}>
        <StatusLine mode={modeFromSource(review.source)} detail={review.label || undefined} size="sm" action={action} announce={false} />
      </div>
    );
  }
  const mode = statusMode(view);
  const words = statusWords(t, view, rateHz, fmtRate);
  const modeWord = view.mode ? t(MODE_KEY[view.mode]) : '';
  // Rehearsal and recorded files have no instrument to find: while they start, keep their own mode (and its
  // screen-reader description) and say in words that the first reading has not arrived.
  const ownMode = (view.status === 'waiting' || view.status === 'connecting') && view.mode && view.mode !== 'live';
  const label = view.status === 'lost' ? t('status.disconnected') : view.status === 'failed' ? t('status.failed')
    : ownMode ? t('status.waiting') : undefined;
  const detail = view.status === 'receiving' || view.status === 'stale' || view.status === 'ended' ? words
    : view.status === 'lost' ? `${modeWord} · ${t('readout.frozen')} ${view.ageS !== null ? t('readout.old', { age: ageText(view.ageS) }) : ''}`
      : view.status === 'waiting' || view.status === 'connecting' ? modeWord : undefined;
  return (
    <div className="lab-sourceline" data-status={view.status} data-mode={view.mode ?? undefined} data-compact={compact || undefined}>
      <StatusLine mode={ownMode ? modeFromSource(SOURCE_OF_MODE[view.mode!]) : mode} label={label} detail={detail} size="sm" action={action} announce={false} />
      {view.hasSamples && <Reading view={view} value={value} unit={unit} />}
    </div>
  );
}

/** The latest reading. Stale values fade and say their age; a lost source shows its frozen last value. */
export function Reading({ view, value, unit, large }: { view: SourceView; value: number | undefined; unit: string; large?: boolean }) {
  const t = useLabT();
  const { formatNumber } = useLocale();
  if (value === undefined || !view.hasSamples) return <span className="lab-reading" data-large={large || undefined} data-empty="true">{view.hasSamples ? t('readout.none') : '–'}</span>;
  const old = view.status !== 'receiving';
  return (
    <span className="lab-reading" data-large={large || undefined} data-old={old || undefined}>
      <span className="lab-reading-value">{formatNumber(value)}</span>
      <span className="lab-reading-unit">{unit}</span>
      {old && view.ageS !== null && (
        <span className="lab-reading-age">{view.status === 'lost' || view.status === 'ended' ? t('readout.frozen') : t('readout.old', { age: ageText(view.ageS) })}</span>
      )}
    </span>
  );
}

/**
 * A polite live region that speaks at most once per `everyMs` for routine updates; `urgent` text (start,
 * stop, lost source) is spoken at once.
 */
export function Announcer({ routine, urgent, everyMs = 10_000 }: { routine: string; urgent: string; everyMs?: number }) {
  const [text, setText] = useState('');
  const last = useRef(0);
  const lastUrgent = useRef('');
  useEffect(() => {
    if (urgent && urgent !== lastUrgent.current) {
      lastUrgent.current = urgent;
      last.current = Date.now();
      setText(urgent);
    }
  }, [urgent]);
  useEffect(() => {
    if (!routine) return;
    const now = Date.now();
    if (now - last.current < everyMs) return;
    last.current = now;
    setText(routine);
  }, [routine, everyMs]);
  return <p className="sr-only" aria-live="polite" aria-atomic="true">{text}</p>;
}
