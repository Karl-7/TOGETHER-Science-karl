import { create } from 'zustand';
import { LibraryEntry } from '@together/protocol';

export const LIBRARY_INDEX_URL = '/library/index.json';

export interface ParsedIndex {
  entries: LibraryEntry[];
  /** Entries that failed the LibraryEntry schema (skipped, not shown). */
  rejected: number;
}

/** Accepts `[...]` or `{ entries: [...] }`; validates each entry and drops invalid ones. */
export function parseLibraryIndex(json: unknown): ParsedIndex {
  const list: unknown[] = Array.isArray(json)
    ? json
    : json && typeof json === 'object' && Array.isArray((json as { entries?: unknown }).entries)
      ? (json as { entries: unknown[] }).entries
      : [];
  const entries: LibraryEntry[] = [];
  let rejected = 0;
  for (const item of list) {
    const r = LibraryEntry.safeParse(item);
    if (r.success) entries.push(r.data);
    else rejected += 1;
  }
  return { entries, rejected };
}

/** `empty` = no index published yet (not an error); `error` = the index exists but could not be read. */
export type LibraryStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

interface LibraryStore {
  status: LibraryStatus;
  entries: LibraryEntry[];
  rejected: number;
  error?: string;
  /** Load the index once; pass `force` to reload. */
  load: (force?: boolean) => Promise<void>;
  byId: (id: string) => LibraryEntry | undefined;
}

/** The installed experiment library, read from the static catalog the build writes. */
export const useLibrary = create<LibraryStore>()((set, get) => ({
  status: 'idle',
  entries: [],
  rejected: 0,
  load: async (force = false) => {
    const { status } = get();
    if (!force && (status === 'loading' || status === 'ready' || status === 'empty')) return;
    set({ status: 'loading', error: undefined });
    try {
      const res = await fetch(LIBRARY_INDEX_URL, { cache: 'no-cache' });
      // A missing file may come back as 404 or as the SPA's index.html.
      if (res.status === 404 || !(res.headers.get('content-type') ?? '').includes('json')) {
        set({ status: 'empty', entries: [], rejected: 0 });
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { entries, rejected } = parseLibraryIndex(await res.json());
      set({ status: entries.length ? 'ready' : 'empty', entries, rejected });
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  },
  byId: (id) => get().entries.find((e) => e.id === id),
}));
