// Manifests for the Atlas: every catalog item the shared resolver could load (built library,
// installed and forked packages). Items whose manifest failed are left out, not guessed.
import { useMemo } from 'react';
import type { ExperimentManifest } from '@together/protocol';
import { useCatalog } from '../library/data/catalog';

export function useAtlasManifests(): { manifests: ExperimentManifest[]; loading: boolean } {
  const catalog = useCatalog();
  return useMemo(
    () => ({ manifests: catalog.items.map((it) => it.manifest).filter((m): m is ExperimentManifest => Boolean(m)), loading: catalog.loading }),
    [catalog],
  );
}
