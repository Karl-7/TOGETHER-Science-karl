// Draft storage in this browser. Convention shared with the Lab:
//   localStorage["together.draft.<experimentId>"] = JSON {manifest, savedAt}
// and the Lab opens a draft at /lab/<experimentId>?draft=1 (always labelled Rehearsal).
import type { ExperimentManifest } from '@together/protocol';

export const DRAFT_PREFIX = 'together.draft.';

export interface StoredDraft {
  manifest: ExperimentManifest;
  savedAt: string;
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function draftKey(id: string): string {
  return DRAFT_PREFIX + id;
}

/** Saves the draft; false when this browser refuses to store it (private mode, storage full). */
export function saveDraft(manifest: ExperimentManifest, previousId?: string): boolean {
  const s = storage();
  if (!s) return false;
  try {
    const rec: StoredDraft = { manifest, savedAt: new Date().toISOString() };
    s.setItem(draftKey(manifest.id), JSON.stringify(rec));
    if (previousId && previousId !== manifest.id) s.removeItem(draftKey(previousId));
    return true;
  } catch {
    return false;
  }
}

/**
 * An id no other saved draft uses, so starting a second copy never overwrites the first.
 * `keepFor` lets a draft keep its own id.
 */
export function uniqueDraftId(id: string, keepFor?: ExperimentManifest): string {
  const taken = (candidate: string) => {
    const d = loadDraft(candidate);
    return !!d && JSON.stringify(d.manifest) !== JSON.stringify(keepFor);
  };
  if (!taken(id)) return id;
  for (let n = 2; n < 1000; n++) if (!taken(`${id}-${n}`)) return `${id}-${n}`;
  return `${id}-${Date.now().toString(36)}`;
}

export function loadDraft(id: string): StoredDraft | undefined {
  const raw = storage()?.getItem(draftKey(id));
  if (!raw) return undefined;
  try {
    const rec = JSON.parse(raw) as StoredDraft;
    return rec && rec.manifest ? rec : undefined;
  } catch {
    return undefined;
  }
}

export function listDrafts(): StoredDraft[] {
  const s = storage();
  if (!s) return [];
  const out: StoredDraft[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (!k?.startsWith(DRAFT_PREFIX)) continue;
    const d = loadDraft(k.slice(DRAFT_PREFIX.length));
    if (d) out.push(d);
  }
  return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function deleteDraft(id: string): void {
  storage()?.removeItem(draftKey(id));
}

export function rehearsalUrl(id: string): string {
  return `/lab/${encodeURIComponent(id)}?draft=1`;
}
