// The app-wide source/mode word shown in the top bar. Pure so it can be tested without a browser.
import type { SourceKind } from '@together/protocol';
import type { StatusMode } from '../design/StatusLine';
import type { StationLink } from '../state/station';

export interface StationSnapshot {
  link: StationLink;
  /** True only while real samples keep arriving. */
  streaming: boolean;
}

/**
 * Decide what the top bar may claim.
 * - A page's own report wins for recorded, theory and live (that page holds the data).
 * - "Live" from the station needs samples arriving; an open socket alone is "Waiting for data".
 * - Without an instrument: "Rehearsal" where the page shows rehearsal data, otherwise "No instrument".
 */
export function stationMode(station: StationSnapshot, reported: SourceKind | null): StatusMode {
  if (reported === 'physical-recorded') return 'recorded';
  if (reported === 'theoretical') return 'theory';
  if (reported === 'physical-live') return 'live';
  const found = station.link === 'bridge' || station.link === 'feed';
  if (found && station.streaming) return 'live';
  if (reported === 'synthetic-fixture') return 'rehearsal';
  if (found) return 'waiting';
  if (station.link === 'probing') return 'checking';
  return 'none';
}
