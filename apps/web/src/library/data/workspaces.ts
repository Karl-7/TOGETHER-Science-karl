// Named teacher workspaces on this device. Each workspace keeps its installed packages in its own
// IndexedDB database, so two teachers can be shown side by side in one browser. Nothing here is a
// cloud account: switching workspace only changes which local database the Library reads.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface Workspace { id: string; name: string }

interface WorkspaceState {
  workspaces: Workspace[];
  currentId: string;
  switchTo: (id: string) => void;
  add: (name: string) => Workspace | undefined;
}

export const DEFAULT_WORKSPACES: Workspace[] = [
  { id: 'teacher-a', name: 'Teacher A' },
  { id: 'teacher-b', name: 'Teacher B' },
];

export function workspaceId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
}

/** Teacher A keeps the database used before workspaces existed, so earlier installs stay visible. */
export function workspaceDbName(id: string): string {
  return id === 'teacher-a' ? 'together-library' : `together-library.${id}`;
}

export const useWorkspaces = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      workspaces: DEFAULT_WORKSPACES,
      currentId: DEFAULT_WORKSPACES[0]!.id,
      switchTo: (id) => get().workspaces.some((w) => w.id === id) && set({ currentId: id }),
      add: (name) => {
        const clean = name.trim().slice(0, 40);
        const id = workspaceId(clean);
        if (!clean || !id || get().workspaces.some((w) => w.id === id)) return undefined;
        const ws = { id, name: clean };
        set((s) => ({ workspaces: [...s.workspaces, ws], currentId: id }));
        return ws;
      },
    }),
    { name: 'together.workspaces' },
  ),
);

export function currentWorkspace(): Workspace {
  const { workspaces, currentId } = useWorkspaces.getState();
  return workspaces.find((w) => w.id === currentId) ?? workspaces[0]!;
}

export function useCurrentWorkspace(): Workspace {
  return useWorkspaces((s) => s.workspaces.find((w) => w.id === s.currentId) ?? s.workspaces[0]!);
}
