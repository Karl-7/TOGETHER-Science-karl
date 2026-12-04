// Manifests for the Atlas: every catalog item, with the full manifest fetched from the built
// library when the catalog entry arrived without one.
import { useEffect, useState } from 'react';
import { ExperimentManifest } from '@together/protocol';
import { useCatalog } from '../library/data/catalog';

async function fetchManifest(id: string, version: string): Promise<ExperimentManifest | undefined> {
  try {
    const res = await fetch(`/library/${id}-${version}.json`);
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return undefined;
    const raw = (await res.json()) as { manifest?: unknown };
    const parsed = ExperimentManifest.safeParse(raw?.manifest ?? raw);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function useAtlasManifests(): { manifests: ExperimentManifest[]; loading: boolean } {
  const catalog = useCatalog();
  const [state, setState] = useState<{ manifests: ExperimentManifest[]; loading: boolean }>({ manifests: [], loading: true });
  useEffect(() => {
    if (catalog.loading) return;
    let live = true;
    Promise.all(catalog.items.map(async (it) => it.manifest ?? (await fetchManifest(it.entry.id, it.entry.version)))).then((list) => {
      if (live) setState({ manifests: list.filter((m): m is ExperimentManifest => Boolean(m)), loading: false });
    });
    return () => {
      live = false;
    };
  }, [catalog]);
  return state;
}
