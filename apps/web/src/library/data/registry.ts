// Module capability registry: described modules from registry/modules/*.json, plus the raw Atech
// module list so undescribed modules can still be named (with no capabilities claimed).
import { ModuleDescriptor } from '@together/protocol';

const described = import.meta.glob('../../../../../registry/modules/*.json', { eager: true, import: 'default' });
const rawList = import.meta.glob('../../../../../registry/raw/list-modules.json', { eager: true, import: 'default' });
const rawBoards = import.meta.glob('../../../../../registry/raw/list-boards.json', { eager: true, import: 'default' });

export interface RegistryModule {
  descriptor: ModuleDescriptor;
  /** False when only the raw Atech listing exists: no channels are claimed. */
  described: boolean;
}

export interface RawBoard { id: string; name: string; notes?: string; module_ports?: number[] }

function loadDescribed(): ModuleDescriptor[] {
  const out: ModuleDescriptor[] = [];
  for (const [path, json] of Object.entries(described)) {
    const parsed = ModuleDescriptor.safeParse(json);
    if (parsed.success) out.push(parsed.data);
    else console.warn('[registry] invalid descriptor', path, parsed.error.issues[0]);
  }
  return out;
}

export function loadRegistry(extra: ModuleDescriptor[] = []): RegistryModule[] {
  const byId = new Map<string, RegistryModule>();
  const raw = (Object.values(rawList)[0] ?? []) as Array<{ id: string; name: string; description?: string }>;
  for (const m of raw) {
    byId.set(m.id, {
      descriptor: { id: m.id, vendor: 'Atech', name: m.name, ports: 1, channels: [], eventKeys: {}, status: 'planned', notes: [] },
      described: false,
    });
  }
  for (const d of [...loadDescribed(), ...extra]) byId.set(d.id, { descriptor: d, described: true });
  return [...byId.values()].sort((a, b) => Number(b.described) - Number(a.described) || a.descriptor.name.localeCompare(b.descriptor.name));
}

export function rawBoardList(): RawBoard[] {
  return (Object.values(rawBoards)[0] ?? []) as RawBoard[];
}

/** Module that provides a capability id, if any described module does. */
export function modulesProviding(registry: RegistryModule[], capability: string): ModuleDescriptor[] {
  return registry.filter((m) => m.descriptor.channels.some((c) => c.id === capability)).map((m) => m.descriptor);
}
