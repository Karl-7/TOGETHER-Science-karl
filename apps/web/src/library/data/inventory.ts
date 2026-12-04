// What this school owns: module counts and apparatus on hand. Kept on this device only.
import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ModuleDescriptor } from '@together/protocol';
import type { StationKind } from './readiness';
import { loadRegistry, type RegistryModule } from './registry';

interface InventoryState {
  /** Module id -> units owned. Starts with the distance sensor confirmed on the bench. */
  owned: Record<string, number>;
  apparatus: string[];
  /** Descriptors added in the partner view (this device only). */
  partnerModules: ModuleDescriptor[];
  station: StationKind;
  setOwned: (id: string, n: number) => void;
  toggleApparatus: (item: string) => void;
  addPartnerModule: (m: ModuleDescriptor) => void;
  removePartnerModule: (id: string) => void;
  setStation: (s: StationKind) => void;
}

export const useInventory = create<InventoryState>()(
  persist(
    (set) => ({
      owned: { distance_sensor: 1 },
      apparatus: [],
      partnerModules: [],
      station: 'kit',
      setOwned: (id, n) =>
        set((s) => {
          const owned = { ...s.owned };
          if (n > 0) owned[id] = n;
          else delete owned[id];
          return { owned };
        }),
      toggleApparatus: (item) =>
        set((s) => {
          const k = item.toLowerCase();
          return { apparatus: s.apparatus.includes(k) ? s.apparatus.filter((a) => a !== k) : [...s.apparatus, k] };
        }),
      addPartnerModule: (m) => set((s) => ({ partnerModules: [...s.partnerModules.filter((p) => p.id !== m.id), m] })),
      removePartnerModule: (id) => set((s) => ({ partnerModules: s.partnerModules.filter((p) => p.id !== id) })),
      setStation: (station) => set({ station }),
    }),
    { name: 'together.inventory' },
  ),
);

/** Registry including partner-added modules. */
export function useRegistry(): RegistryModule[] {
  const partner = useInventory((s) => s.partnerModules);
  return useMemo(() => loadRegistry(partner), [partner]);
}

export function ownedDescriptors(registry: RegistryModule[], owned: Record<string, number>): ModuleDescriptor[] {
  return registry.filter((m) => (owned[m.descriptor.id] ?? 0) > 0).map((m) => m.descriptor);
}
