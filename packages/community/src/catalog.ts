/**
 * Labs and experiences that ship with the app and can be starred by everyone: the featured labs (labs/*.json
 * plus the reference examples) and the starter-pack experiences. Their star counts live on the server under a
 * namespaced id, `featured:<id>` or `starter:<id>`, so every device sees the same count.
 * catalog.generated.json is written by scripts/sync-catalog.mjs.
 */
import { EXAMPLE_LABS } from '@together/labspec';
import generated from './catalog.generated.json';

export type SharedNamespace = 'featured' | 'starter';

const sets: Record<SharedNamespace, ReadonlySet<string>> = {
  featured: new Set([...generated.featured, ...EXAMPLE_LABS.map((l) => l.id)]),
  starter: new Set(generated.starter),
};

const SHARED_RE = /^(featured|starter):([a-z0-9][a-z0-9-]{0,79})$/;

/** The namespace and id of a shared key like `starter:magnets`, or null when it is not one. */
export function parseSharedKey(key: string): { ns: SharedNamespace; id: string } | null {
  const m = SHARED_RE.exec(key);
  return m ? { ns: m[1] as SharedNamespace, id: m[2]! } : null;
}

/** True for a shared key whose lab or experience ships with the app. */
export function isSharedKey(key: string): boolean {
  const p = parseSharedKey(key);
  return !!p && sets[p.ns].has(p.id);
}

export const isFeaturedId = (id: string): boolean => sets.featured.has(id);

/** Every shared key, featured first. */
export function sharedKeys(): string[] {
  return [...[...sets.featured].map((id) => `featured:${id}`), ...[...sets.starter].map((id) => `starter:${id}`)];
}
