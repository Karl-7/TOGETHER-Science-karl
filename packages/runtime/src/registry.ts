import { ModuleDescriptor, type ChannelCapability } from '@together/protocol';

/** VL53L5CX sentinel for "nothing in range" (documented by the module and observed on the wire). */
export const TOF_OUT_OF_RANGE = 32767;

const TOF_MIN: ChannelCapability = {
  id: 'tof.min_distance',
  label: 'Nearest distance',
  quantity: { kind: 'length', unit: 'mm', frame: 'sensor', semantics: 'distance from sensor window to the nearest target across all 64 zones' },
  shape: 'scalar',
  range: [0, 4000],
  resolution: 1,
  rateHz: 2,
  calibrationRequired: false,
  evidence: 'documented',
  cautions: [`${TOF_OUT_OF_RANGE} means nothing in range; it is flagged, never plotted as a distance.`],
};

const TOF_ZONES: ChannelCapability = {
  id: 'tof.zones',
  label: 'Depth zones (8x8)',
  quantity: { kind: 'length', unit: 'mm', frame: 'sensor', semantics: 'distance to target in each of 64 zones, row-major' },
  shape: 'grid',
  gridShape: [8, 8],
  range: [0, 4000],
  resolution: 1,
  rateHz: 15,
  calibrationRequired: false,
  evidence: 'documented',
  cautions: ['Zones with no target are null.'],
};

/**
 * Built-in descriptor for the distance sensor, used when the registry has not been loaded.
 * `<instance>` matches the firmware instance prefix (e.g. "distance" or "distance_sensor").
 */
export const DEFAULT_DISTANCE_SENSOR: ModuleDescriptor = {
  id: 'distance_sensor',
  vendor: 'Atech',
  name: 'Distance Sensor (VL53L5CX 8x8 ToF)',
  ports: 1,
  channels: [TOF_MIN, TOF_ZONES],
  eventKeys: { 'tof.min_distance': '<instance>_min_distance', 'tof.zones': '<instance>_zones' },
  status: 'tested',
  notes: [],
};

export const DEFAULT_MODULES: ModuleDescriptor[] = [DEFAULT_DISTANCE_SENSOR];

/** Parse registry JSON documents (registry/modules/*.json); invalid ones are reported, not thrown. */
export function loadModuleDescriptors(docs: unknown[]): { modules: ModuleDescriptor[]; errors: string[] } {
  const modules: ModuleDescriptor[] = [];
  const errors: string[] = [];
  docs.forEach((doc, i) => {
    const r = ModuleDescriptor.safeParse(doc);
    if (r.success) modules.push(r.data);
    else errors.push(`module ${i}: ${r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
  });
  return { modules, errors };
}

export interface KeyMatch {
  channelId: string;
  moduleId: string;
  instance: string;
  capability?: ChannelCapability;
}

export interface KeyMapping {
  resolve(key: string, source?: string): KeyMatch | undefined;
  modules: ModuleDescriptor[];
}

interface Rule { re: RegExp; channelId: string; module: ModuleDescriptor; capability?: ChannelCapability }

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build the event-key -> channel resolver. Descriptors given here override the built-in default
 * for the same module id. When several modules match a key, the one whose id equals the packet's
 * `source` wins.
 */
export function buildKeyMapping(descriptors: ModuleDescriptor[] = []): KeyMapping {
  const byId = new Map<string, ModuleDescriptor>();
  for (const m of DEFAULT_MODULES) byId.set(m.id, m);
  for (const m of descriptors) byId.set(m.id, m);
  const modules = [...byId.values()];
  const rules: Rule[] = [];
  for (const module of modules) {
    for (const [channelId, pattern] of Object.entries(module.eventKeys ?? {})) {
      const re = new RegExp('^' + escapeRe(pattern).replace(escapeRe('<instance>'), '([A-Za-z0-9_]+?)') + '$');
      rules.push({ re, channelId, module, capability: module.channels.find((c) => c.id === channelId) });
    }
  }
  const cache = new Map<string, KeyMatch | null>();
  return {
    modules,
    resolve(key, source) {
      const ck = `${source ?? ''}\u0000${key}`;
      const hit = cache.get(ck);
      if (hit !== undefined) return hit ?? undefined;
      let best: KeyMatch | undefined;
      for (const rule of rules) {
        const m = rule.re.exec(key);
        if (!m) continue;
        const match: KeyMatch = { channelId: rule.channelId, moduleId: rule.module.id, instance: m[1] ?? rule.module.id, capability: rule.capability };
        if (rule.module.id === source) { best = match; break; }
        best ??= match;
      }
      cache.set(ck, best ?? null);
      return best;
    },
  };
}
