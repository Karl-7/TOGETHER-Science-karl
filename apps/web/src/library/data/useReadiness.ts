// Readiness for every catalog item at the current station. Asks @together/planner first; any
// experiment it does not answer for is checked locally with the same rules.
import { useEffect, useMemo, useState } from 'react';
import { Readiness, type ModuleDescriptor } from '@together/protocol';
import type { CatalogItem } from './catalog';
import { useStation as useConnection } from '../../state';
import { useInventory, useRegistry, ownedDescriptors } from './inventory';
import { assess, extraApparatus, READINESS_SEVERITY, type Assessment, type Station } from './readiness';
import { tryCall } from './optional';

function fromPlanner(raw: unknown, id: string): Partial<Assessment> | undefined {
  const pick = Array.isArray(raw)
    ? raw.find((r) => (r as { id?: string; experimentId?: string })?.id === id || (r as { experimentId?: string })?.experimentId === id)
    : (raw as Record<string, unknown> | undefined)?.[id];
  if (!pick) return undefined;
  const r = typeof pick === 'string' ? { readiness: pick } : (pick as { readiness?: unknown; why?: unknown; reasons?: unknown });
  const parsed = Readiness.safeParse(r.readiness);
  if (!parsed.success) return undefined;
  const why = (r as { why?: unknown }).why ?? (r as { reasons?: unknown }).reasons;
  return { readiness: parsed.data, why: Array.isArray(why) ? why.map(String) : typeof why === 'string' ? [why] : undefined };
}

/** The connected instrument's channels as one pseudo-module, when the shell has a station profile. */
export function useConnectedModule(): ModuleDescriptor | undefined {
  const profile = useConnection((s) => s.profile);
  return useMemo(
    () =>
      profile
        ? { id: `station:${profile.stationId}`, vendor: 'Atech', name: profile.label, ports: 1, channels: profile.channels, eventKeys: {}, status: 'tested', notes: [] }
        : undefined,
    [profile],
  );
}

export function useMyStation(): Station {
  const registry = useRegistry();
  const owned = useInventory((s) => s.owned);
  const apparatusOnHand = useInventory((s) => s.apparatus);
  const chosen = useInventory((s) => s.station);
  const connected = useConnectedModule();
  const kind = chosen === 'connected' && !connected ? 'kit' : chosen;
  return useMemo(
    () => ({ kind, modules: kind === 'connected' && connected ? [connected] : ownedDescriptors(registry, owned), apparatusOnHand }),
    [kind, registry, owned, apparatusOnHand, connected],
  );
}

export function useReadiness(items: CatalogItem[], station: Station): Map<string, Assessment> {
  const registry = useRegistry();
  const [planner, setPlanner] = useState<unknown>();
  const descriptors = useMemo(() => registry.map((r) => r.descriptor), [registry]);

  useEffect(() => {
    if (station.kind !== 'kit' || !items.length) return setPlanner(undefined);
    let live = true;
    const inventory = { modules: station.modules.map((m) => m.id), apparatus: station.apparatusOnHand };
    const catalog = items.flatMap((i) => (i.manifest ? [i.manifest] : []));
    tryCall('planner', 'coverage', inventory, catalog, descriptors).then((r) => live && setPlanner(r));
    return () => {
      live = false;
    };
  }, [items, station, descriptors]);

  return useMemo(() => {
    const out = new Map<string, Assessment>();
    for (const item of items) {
      const local = assess(item.manifest, item.entry.requires, station, descriptors);
      const p = station.kind === 'kit' ? fromPlanner(planner, item.entry.id) : undefined;
      // The planner may refine the local answer but never make it more optimistic.
      const usePlanner = p?.readiness && READINESS_SEVERITY[p.readiness] >= READINESS_SEVERITY[local.readiness];
      out.set(
        item.key,
        usePlanner && p?.readiness
          ? {
              ...local,
              readiness: p.readiness,
              why: p.why?.length ? p.why : local.why,
              apparatus: p.readiness === 'needs-apparatus' ? local.apparatus : [],
            }
          : local,
      );
    }
    return out;
  }, [items, station, descriptors, planner]);
}

export { extraApparatus };
