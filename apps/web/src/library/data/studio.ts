// Experiments that Studio's "Install in this browser" saved (localStorage), and handing manifests
// back to Studio and the Lab as drafts. Read-only use of the formats those spaces write.
import { ExperimentManifest } from '@together/protocol';
import { saveDraft } from '../../studio/drafts';

const STUDIO_INSTALLED_KEY = 'together.library.installed';

export function listStudioPublished(): ExperimentManifest[] {
  try {
    const list = JSON.parse(localStorage.getItem(STUDIO_INSTALLED_KEY) ?? '[]') as { manifest?: unknown }[];
    return list.flatMap((e) => {
      const p = ExperimentManifest.safeParse(e?.manifest);
      return p.success ? [p.data] : [];
    });
  } catch {
    return [];
  }
}

/** Saves a manifest where Studio looks for drafts, and returns the Studio route for it. */
export function studioDraftUrl(m: ExperimentManifest): string {
  saveDraft(m);
  return `/studio/${encodeURIComponent(m.id)}`;
}
