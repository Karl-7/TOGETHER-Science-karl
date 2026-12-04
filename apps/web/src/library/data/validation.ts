// Which hardware-test record, if any, backs a "hardware-tested" claim at the current station.
import type { ExperimentManifest } from '@together/protocol';

export type HardwareRecord = ExperimentManifest['status']['hardwareTested'][number];

/** A hardware claim counts only when it names a configuration and links its evidence. */
export function hardwareRecord(manifest: ExperimentManifest | undefined, stationHash?: string): { record?: HardwareRecord; matches: boolean } {
  const usable = (manifest?.status.hardwareTested ?? []).filter((t) => t.configurationHash.trim() && t.evidence.trim());
  const match = stationHash ? usable.find((t) => t.configurationHash === stationHash) : undefined;
  return { record: match ?? usable[0], matches: Boolean(match) };
}
