/** Shared, independent fixtures for the referee suite. Reads real repo data; never imports package test kits. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChannelCapability, ExperimentManifest, ModuleDescriptor, StationProfile } from '@together/protocol';
import { ModuleDescriptor as ModuleSchema } from '@together/protocol';
import { parseManifest } from '@together/compiler';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
export const exists = (rel: string) => existsSync(join(ROOT, rel));

export function loadRegistry(): ModuleDescriptor[] {
  const dir = join(ROOT, 'registry/modules');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ModuleSchema.parse(JSON.parse(readFileSync(join(dir, f), 'utf8'))));
}

export const REGISTRY = loadRegistry();

export function channel(id: string): ChannelCapability {
  for (const m of REGISTRY) for (const c of m.channels) if (c.id === id) return structuredClone(c);
  throw new Error(`no registry channel ${id}`);
}

/** A physical station (bridge transport) carrying exactly the given registry channels. */
export function station(channelIds: string[], over: Partial<StationProfile> = {}): StationProfile {
  return {
    stationId: 'ref-station', label: 'Referee bench', boardId: 'atech-10-medium',
    firmware: { name: 'tester', version: '0.1' }, transport: 'bridge-ws',
    modules: [{ moduleId: 'distance_sensor', instance: 'distance', ports: [4] }],
    channels: channelIds.map(channel), calibrations: [], configurationHash: `cfg-${channelIds.join('+')}`,
    ...over,
  };
}

export function experimentDirs(): string[] {
  return readdirSync(join(ROOT, 'experiments')).filter((d) => !d.startsWith('_') && exists(`experiments/${d}/experiment.yaml`));
}

export function loadExperiment(dir: string): ExperimentManifest {
  const r = parseManifest(read(`experiments/${dir}/experiment.yaml`));
  if (!r.manifest) throw new Error(`${dir} does not parse: ${JSON.stringify(r.diagnostics)}`);
  return r.manifest;
}

export const HERO = 'mechanics.pendulum-period';

/** Deterministic PRNG (independent of the product's). */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** Raw-object clone of a parsed manifest for patching before re-parse. */
export function raw(m: ExperimentManifest): Record<string, any> {
  return JSON.parse(JSON.stringify(m));
}

export function reparse(obj: unknown): ExperimentManifest {
  const r = parseManifest(obj as object);
  if (!r.manifest) throw new Error(`patched manifest invalid: ${JSON.stringify(r.diagnostics)}`);
  return r.manifest;
}

/**
 * The development-board configuration recorded in fixtures/recorded/2026-12-04-distance-min-devboard-15s.ndjson:
 * sensor-tester firmware with a fast loop. Rate computed independently by the referee from that file:
 * 469 timed events over 14.92 s = 31.4 Hz (median interval 30 ms); 30 Hz is used here.
 */
export function devStation(extra: string[] = []): StationProfile {
  const st = station(['tof.min_distance', ...extra], { firmware: { name: 'sensor_tester', version: '2026-12-04' }, configurationHash: 'cfg-devboard' });
  st.channels[0]!.rateHz = 30;
  return st;
}
