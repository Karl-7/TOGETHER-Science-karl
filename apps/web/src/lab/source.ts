// What the Lab says about its data source. Words come from the samples themselves: nothing reads as
// connected until samples arrive, a silent source visibly ages, and a lost source freezes its last value.
import type { SourceKind } from '@together/protocol';
import type { ConnectChoice } from './adapters';

export type SourceStatus =
  /** No source chosen. */
  | 'none'
  /** Opening the connection; no samples yet. */
  | 'connecting'
  /** Connection open, no sample has arrived yet. */
  | 'waiting'
  /** Samples are arriving at the expected pace. */
  | 'receiving'
  /** Connection open but samples stopped; the last value is ageing. */
  | 'stale'
  /** The connection ended after samples arrived; the last value is frozen. */
  | 'lost'
  /** The connection could not be opened. */
  | 'failed'
  /** A recorded capture finished playing. */
  | 'ended';

export type SourceMode = 'live' | 'recorded' | 'rehearsal';

export interface SourceInput {
  choice: ConnectChoice | null;
  /** Source label carried by the most recent sample (null before the first sample). */
  observed: SourceKind | null;
  /** Adapter-level state: open while connecting or connected; closed after an error or a drop. */
  link: 'idle' | 'opening' | 'open' | 'closed' | 'failed';
  /** performance.now() of the last arriving sample, or null. */
  lastSampleAt: number | null;
  /** Arrival rate over the last few seconds. */
  rateHz: number;
  /** Nominal rate of the channel when known (2 Hz stock firmware, 10 Hz rehearsal). */
  nominalHz?: number;
  now: number;
}

export interface SourceView {
  status: SourceStatus;
  /** Mode from the samples; before the first sample, the mode the chosen source will deliver. */
  mode: SourceMode | null;
  /** True once at least one sample has been seen on this connection. */
  hasSamples: boolean;
  /** Seconds since the last sample (null without samples). */
  ageS: number | null;
}

export function modeOf(source: SourceKind | null | undefined): SourceMode | null {
  if (source === 'physical-live') return 'live';
  if (source === 'physical-recorded') return 'recorded';
  if (source === 'synthetic-fixture' || source === 'theoretical') return 'rehearsal';
  return null;
}

const CHOICE_MODE: Record<ConnectChoice, SourceMode> = {
  bridge: 'live', serial: 'live', recorded: 'recorded', rehearsal: 'rehearsal', sandbox: 'rehearsal',
};

/** A source is stale after this many seconds of silence: three missed samples, never less than 2 s. */
export function staleAfterS(nominalHz?: number, rateHz?: number): number {
  const hz = nominalHz && nominalHz > 0 ? nominalHz : rateHz && rateHz > 0 ? rateHz : 2;
  return Math.max(2, 3 / hz);
}

export function sourceView(i: SourceInput): SourceView {
  const ageS = i.lastSampleAt === null ? null : Math.max(0, (i.now - i.lastSampleAt) / 1000);
  const hasSamples = i.lastSampleAt !== null;
  const mode = modeOf(i.observed) ?? (i.choice ? CHOICE_MODE[i.choice] : null);
  if (!i.choice) return { status: 'none', mode: null, hasSamples: false, ageS: null };
  if (i.link === 'failed') return { status: 'failed', mode, hasSamples, ageS };
  if (i.link === 'closed') return { status: hasSamples ? (i.choice === 'recorded' ? 'ended' : 'lost') : 'failed', mode, hasSamples, ageS };
  if (i.link === 'opening' || i.link === 'idle') return { status: hasSamples ? 'stale' : 'connecting', mode, hasSamples, ageS };
  if (!hasSamples) return { status: 'waiting', mode, hasSamples, ageS };
  if (ageS !== null && ageS > staleAfterS(i.nominalHz, i.rateHz)) {
    return { status: i.choice === 'recorded' ? 'ended' : 'stale', mode, hasSamples, ageS };
  }
  return { status: 'receiving', mode, hasSamples, ageS };
}

/** True only while fresh samples arrive. The only state in which a reading counts as current. */
export const isFresh = (v: SourceView) => v.status === 'receiving';

/** Seconds as a short age: "4 s", "2 min". */
export function ageText(s: number): string {
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.round(s / 3600)} h`;
}
