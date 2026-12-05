// Creator state on this device: role, my labs, published labs and "works well" votes. Saved to localStorage.
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { slugify, type InputKind, type LabSpec, type LabTopic } from './spec';
import { FEATURED_LABS } from './featured';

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
      setRole: (role) => set({ role }),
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
      partialize: (s) => ({ role: s.role, mine: s.mine, published: s.published, votes: s.votes }),
    },
  ),
);

/** A lab by id: mine first, then published, then the examples. */
export function findLab(id: string | undefined, s: Pick<CreatorState, 'mine' | 'published'> = useCreatorStore.getState()): SavedLab | null {
  if (!id) return null;
  const own = s.mine.find((l) => l.spec.id === id) ?? s.published.find((l) => l.spec.id === id);
  if (own) return own;
  const ex = FEATURED_LABS.find((l) => l.id === id);
  return ex ? { spec: ex, sources: [], createdAt: 0, updatedAt: 0 } : null;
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

/** The gallery: published labs and the example labs, plus any starter items given. */
export function communityItems(
  s: Pick<CreatorState, 'published' | 'votes'>,
  starters: Omit<StarterItem, 'kind' | 'votes' | 'voted' | 'publishedAt'>[] = [],
): CommunityItem[] {
  const vote = (id: string) => (s.votes[id] ? 1 : 0);
  const pub: CommunityLab[] = s.published.map((p) => ({
    kind: 'lab', id: p.spec.id, title: p.spec.title, summary: p.spec.summary, topic: p.spec.topic, spec: p.spec, sensor: p.spec.input.kind,
    publishedAt: p.publishedAt, votes: vote(p.spec.id), voted: !!s.votes[p.spec.id], mine: true,
  }));
  const seen = new Set(pub.map((p) => p.id));
  const ex: CommunityLab[] = FEATURED_LABS.filter((l) => !seen.has(l.id)).map((l) => ({
    kind: 'lab', id: l.id, title: l.title, summary: l.summary, topic: l.topic, spec: l, sensor: l.input.kind, publishedAt: 0, votes: vote(l.id), voted: !!s.votes[l.id], mine: false,
  }));
  const st: StarterItem[] = starters.map((x) => ({ ...x, kind: 'starter', publishedAt: 0, votes: vote(x.id), voted: !!s.votes[x.id] }));
  return [...pub, ...ex, ...st];
}

export function sortItems(items: CommunityItem[], by: CommunitySort): CommunityItem[] {
  const out = [...items];
  out.sort((a, b) => (by === 'votes' ? b.votes - a.votes || b.publishedAt - a.publishedAt : b.publishedAt - a.publishedAt || b.votes - a.votes));
  return out;
}
