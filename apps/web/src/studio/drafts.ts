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

export function saveDraft(manifest: ExperimentManifest, previousId?: string): void {
  const s = storage();
  if (!s) return;
  if (previousId && previousId !== manifest.id) s.removeItem(draftKey(previousId));
  const rec: StoredDraft = { manifest, savedAt: new Date().toISOString() };
  s.setItem(draftKey(manifest.id), JSON.stringify(rec));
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
