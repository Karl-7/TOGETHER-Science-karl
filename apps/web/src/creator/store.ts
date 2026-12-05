// Creator state on this device: role, my labs, published labs and stars, saved to localStorage, plus the shared
// community labs loaded from the server.
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { slugify, type InputKind, type LabSpec, type LabTopic } from './spec';
import { FEATURED_LABS } from './featured';
import {
  cachedLab,
  deleteLab as deleteServerLab,
  fetchAllLabs,
  fetchSharedStars,
  publishLab,
  reportLab,
  sharedStarKey,
  starLab,
  CommunityError,
  type ServerLab,
} from './community';

export type Role = 'explorer' | 'creator';

export interface LabSource {
  title: string;
  url: string;
}

export interface SavedLab {
  spec: LabSpec;
  sources: LabSource[];
  createdAt: number;
  updatedAt: number;
  /** Id of the lab this one was copied from. */
  remixOf?: string;
}

export interface PublishedLab extends SavedLab {
  publishedAt: number;
}

interface CreatorState {
  role: Role;
  mine: SavedLab[];
  published: PublishedLab[];
  votes: Record<string, true>;
  /** Server id of each of my labs published to the shared community, by local id. */
  remote: Record<string, string>;
  /** Community labs from the server (not saved on the device). */
  server: ServerLab[];
  serverStatus: 'idle' | 'loading' | 'ready' | 'offline';
  /** Shared star counts for featured and starter labs, by star key (featured:<id>, starter:<id>). */
  shared: Record<string, number>;
  /** Load the shared community labs and the shared star counts. */
  loadServer: () => Promise<void>;
  /** Take one of my shared labs out of the community. It stays saved on this device. */
  deleteShared: (id: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  /** Flag a shared lab for review. */
  reportShared: (id: string) => Promise<boolean>;
  /** Publish one of my saved labs to the shared community. The lab stays saved here either way. */
  publishShared: (id: string, author?: string) => Promise<{ ok: true; id: string } | { ok: false; message: string }>;
  /** Star or unstar any gallery item: shared labs on the server, the rest on this device. */
  star: (id: string) => Promise<void>;
  setRole: (r: Role) => void;
  /** Save (or update, by spec id) one of my labs. Returns its id. */
  saveLab: (spec: LabSpec, sources?: LabSource[], remixOf?: string) => string;
  deleteLab: (id: string) => void;
  /** Publish one of my saved labs to the community gallery. */
  publish: (id: string) => boolean;
  unpublish: (id: string) => void;
  toggleVote: (id: string) => void;
  /** Copy any lab into my labs under a new id. Returns the new id. */
  remix: (spec: LabSpec, sources?: LabSource[]) => string;
}

const memory = (): StateStorage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

const storage = createJSONStorage(() => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* storage blocked */
  }
  return memory();
});

/** Ids of every lab that can be opened (mine, published, examples). */
function takenIds(s: Pick<CreatorState, 'mine' | 'published'>): Set<string> {
  return new Set([...s.mine.map((l) => l.spec.id), ...s.published.map((l) => l.spec.id), ...FEATURED_LABS.map((l) => l.id)]);
}

/** A free id based on `base`: base, base-2, base-3, ... */
export function uniqueId(base: string, taken: Set<string>): string {
  const root = slugify(base) || 'lab';
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) {
    const id = `${root.slice(0, 44)}-${i}`;
    if (!taken.has(id)) return id;
  }
}

export const useCreatorStore = create<CreatorState>()(
  persist(
    (set, get) => ({
      role: 'explorer',
      mine: [],
      published: [],
      votes: {},
      remote: {},
      server: [],
      serverStatus: 'idle',
      shared: {},
      setRole: (role) => set({ role }),
      loadServer: async () => {
        if (get().serverStatus === 'loading') return;
        set({ serverStatus: 'loading' });
        const [labs, stars] = await Promise.allSettled([fetchAllLabs(), fetchSharedStars()]);
        if (stars.status === 'fulfilled') {
          // Stars this device gave on another visit count as mine here too.
          const votes = { ...get().votes };
          for (const key of stars.value.starred) votes[key.startsWith('featured:') ? key.slice('featured:'.length) : key] = true;
          set({ shared: stars.value.stars, votes });
        }
        if (labs.status === 'fulfilled') set({ server: labs.value, serverStatus: 'ready' });
        else set({ serverStatus: 'offline' });
      },
      deleteShared: async (id) => {
        try {
          await deleteServerLab(id);
        } catch (e) {
          const why = e instanceof CommunityError && e.message ? e.message : 'The community cannot be reached right now.';
          return { ok: false, message: why };
        }
        set((st) => {
          const local = Object.keys(st.remote).filter((k) => st.remote[k] === id);
          const remote = { ...st.remote };
          for (const k of local) delete remote[k];
          return {
            server: st.server.filter((l) => l.id !== id),
            remote,
            published: st.published.filter((p) => !local.includes(p.spec.id)),
          };
        });
        return { ok: true };
      },
      reportShared: async (id) => {
        try {
          await reportLab(id);
          return true;
        } catch {
          return false;
        }
      },
      publishShared: async (id, author) => {
        const s = get();
        const lab = s.mine.find((l) => l.spec.id === id);
        if (!lab) return { ok: false, message: 'Save the lab first.' };
        s.publish(id);
        try {
          const serverId = await publishLab(lab.spec, author);
          const shared = cachedLab(serverId);
          set((st) => ({
            remote: { ...st.remote, [id]: serverId },
            server: shared ? [shared, ...st.server.filter((l) => l.id !== serverId)] : st.server,
          }));
          return { ok: true, id: serverId };
        } catch (e) {
          const why = e instanceof CommunityError && e.message ? e.message : 'The community cannot be reached right now.';
          return { ok: false, message: `${why} Your lab is still saved on this device.` };
        }
      },
      star: async (id) => {
        const s = get();
        const shared = s.server.find((l) => l.id === id);
        s.toggleVote(id);
        const on = !!get().votes[id];
        if (shared) {
          const setStars = (stars: number) => set((st) => ({ server: st.server.map((l) => (l.id === id ? { ...l, stars } : l)) }));
          setStars(Math.max(0, shared.stars + (on ? 1 : -1)));
          try {
            setStars(await starLab(id, on));
          } catch {
            // Put the star back the way it was.
            get().toggleVote(id);
            setStars(shared.stars);
          }
          return;
        }
        // Featured and starter labs keep one shared count too; my own unshared labs count on this device only.
        const key = sharedKeyFor(id, s);
        if (!key) return;
        const before = s.shared[key];
        const setShared = (n: number | undefined) =>
          set((st) => {
            const next = { ...st.shared };
            if (n === undefined) delete next[key];
            else next[key] = n;
            return { shared: next };
          });
        if (before !== undefined) setShared(Math.max(0, before + (on ? 1 : -1)));
        try {
          setShared(await starLab(key, on));
        } catch {
          // Offline from the start: the star stays on this device. Otherwise put it back the way it was.
          if (before === undefined) return;
          get().toggleVote(id);
          setShared(before);
        }
      },
      saveLab: (spec, sources, remixOf) => {
        const now = Date.now();
        const s = get();
        const at = s.mine.findIndex((l) => l.spec.id === spec.id);
        if (at >= 0) {
          const prev = s.mine[at]!;
          const next: SavedLab = { ...prev, spec, sources: sources ?? prev.sources, updatedAt: now };
          const mine = [next, ...s.mine.filter((_, i) => i !== at)];
          // A published lab shows its latest saved version.
          const published = s.published.map((p) => (p.spec.id === spec.id ? { ...p, spec, sources: next.sources, updatedAt: now } : p));
          set({ mine, published });
          return spec.id;
        }
        const taken = takenIds(s);
        const id = taken.has(spec.id) ? uniqueId(spec.id, taken) : spec.id;
        const lab: SavedLab = { spec: { ...spec, id }, sources: sources ?? [], createdAt: now, updatedAt: now, ...(remixOf ? { remixOf } : {}) };
        set({ mine: [lab, ...s.mine] });
        return id;
      },
      deleteLab: (id) => set((s) => ({ mine: s.mine.filter((l) => l.spec.id !== id), published: s.published.filter((l) => l.spec.id !== id) })),
      publish: (id) => {
        const s = get();
        const lab = s.mine.find((l) => l.spec.id === id);
        if (!lab) return false;
        const rest = s.published.filter((p) => p.spec.id !== id);
        set({ published: [{ ...lab, publishedAt: Date.now() }, ...rest] });
        return true;
      },
      unpublish: (id) => set((s) => ({ published: s.published.filter((p) => p.spec.id !== id) })),
      toggleVote: (id) =>
        set((s) => {
          const votes = { ...s.votes };
          if (votes[id]) delete votes[id];
          else votes[id] = true;
          return { votes };
        }),
      remix: (spec, sources) => {
        const id = uniqueId(`${spec.id}-remix`, takenIds(get()));
        return get().saveLab({ ...spec, id }, sources, spec.id);
      },
    }),
    {
      name: 'together-creator',
      version: 1,
      storage,
      partialize: (s) => ({ role: s.role, mine: s.mine, published: s.published, votes: s.votes, remote: s.remote }),
    },
  ),
);

/** The shared star key for a featured or starter gallery item, or null for labs only on this device. */
export function sharedKeyFor(id: string, s: Pick<CreatorState, 'published'> = useCreatorStore.getState()): string | null {
  if (id.startsWith('starter:')) return sharedStarKey('starter', id);
  if (s.published.some((p) => p.spec.id === id)) return null;
  return FEATURED_LABS.some((l) => l.id === id) ? sharedStarKey('featured', id) : null;
}

/** A lab by id: mine first, then published, then the examples, then shared labs already loaded. */
export function findLab(id: string | undefined, s: Pick<CreatorState, 'mine' | 'published'> = useCreatorStore.getState()): SavedLab | null {
  if (!id) return null;
  const own = s.mine.find((l) => l.spec.id === id) ?? s.published.find((l) => l.spec.id === id);
  if (own) return own;
  const ex = FEATURED_LABS.find((l) => l.id === id);
  if (ex) return { spec: ex, sources: [], createdAt: 0, updatedAt: 0 };
  const shared = cachedLab(id);
  return shared ? { spec: shared.spec, sources: [], createdAt: shared.createdAt, updatedAt: shared.createdAt } : null;
}

export interface CommunityLab {
  kind: 'lab';
  id: string;
  title: string;
  summary: string;
  topic: LabTopic;
  spec: LabSpec;
  sensor?: InputKind;
  publishedAt: number;
  votes: number;
  voted: boolean;
  /** Published from this device. */
  mine: boolean;
  /** Published to the community (not a featured lab). */
  community: boolean;
  author?: string;
  /** Id of the lab this one was remixed from. */
  remixOf?: string;
}

export interface StarterItem {
  kind: 'starter';
  id: string;
  title: string;
  summary: string;
  topic: LabTopic;
  href: string;
  sensor?: InputKind;
  publishedAt: number;
  votes: number;
  voted: boolean;
}

export type CommunityItem = CommunityLab | StarterItem;
export type CommunitySort = 'votes' | 'newest';

/**
 * The gallery: shared community labs, my published labs not yet on the server, the featured labs, plus any
 * starter items given. Shared labs show the shared star count; the rest count this device's star.
 */
export function communityItems(
  s: Pick<CreatorState, 'published' | 'votes'> & Partial<Pick<CreatorState, 'server' | 'remote' | 'shared'>>,
  starters: Omit<StarterItem, 'kind' | 'votes' | 'voted' | 'publishedAt'>[] = [],
): CommunityItem[] {
  const vote = (id: string) => (s.votes[id] ? 1 : 0);
  const sharedCount = s.shared ?? {};
  const remote = s.remote ?? {};
  const myServerIds = new Set(Object.values(remote));
  const server = s.server ?? [];
  const onServer = new Set(server.map((l) => l.id));
  const shared: CommunityLab[] = server.map((l) => ({
    kind: 'lab', id: l.id, title: l.spec.title, summary: l.spec.summary, topic: l.spec.topic, spec: l.spec, sensor: l.spec.input.kind,
    publishedAt: l.createdAt, votes: l.stars, voted: !!s.votes[l.id], mine: myServerIds.has(l.id), community: true, ...(l.author ? { author: l.author } : {}),
    ...(l.remixOf ? { remixOf: l.remixOf } : {}),
  }));
  const pub: CommunityLab[] = s.published
    .filter((p) => !onServer.has(remote[p.spec.id] ?? ''))
    .map((p) => ({
      kind: 'lab', id: p.spec.id, title: p.spec.title, summary: p.spec.summary, topic: p.spec.topic, spec: p.spec, sensor: p.spec.input.kind,
      publishedAt: p.publishedAt, votes: vote(p.spec.id), voted: !!s.votes[p.spec.id], mine: true, community: true,
      ...(p.remixOf ? { remixOf: p.remixOf } : {}),
    }));
  const seen = new Set([...shared, ...pub].map((p) => p.id));
  const ex: CommunityLab[] = FEATURED_LABS.filter((l) => !seen.has(l.id)).map((l) => ({
    kind: 'lab', id: l.id, title: l.title, summary: l.summary, topic: l.topic, spec: l, sensor: l.input.kind, publishedAt: 0,
    votes: sharedCount[sharedStarKey('featured', l.id)] ?? vote(l.id), voted: !!s.votes[l.id], mine: false, community: false,
  }));
  const st: StarterItem[] = starters.map((x) => ({
    ...x, kind: 'starter', publishedAt: 0, votes: sharedCount[sharedStarKey('starter', x.id)] ?? vote(x.id), voted: !!s.votes[x.id],
  }));
  return [...shared, ...pub, ...ex, ...st];
}

export function sortItems(items: CommunityItem[], by: CommunitySort): CommunityItem[] {
  const out = [...items];
  out.sort((a, b) => (by === 'votes' ? b.votes - a.votes || b.publishedAt - a.publishedAt : b.publishedAt - a.publishedAt || b.votes - a.votes));
  return out;
}
