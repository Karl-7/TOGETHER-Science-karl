import { create } from 'zustand';
import type { PropKind, PropSource } from './types';

interface PropsStore {
  /** Touch values (0..1) per kind. */
  touch: Partial<Record<PropKind, number>>;
  /** Source the user picked per kind. Absent = automatic. */
  pref: Partial<Record<PropKind, PropSource>>;
  /** Mounted kinds, oldest first (the pill describes the newest). */
  active: PropKind[];
  setTouch: (k: PropKind, v: number) => void;
  setPref: (k: PropKind, s: PropSource | undefined) => void;
  mount: (k: PropKind) => () => void;
}

export const usePropsStore = create<PropsStore>()((set) => ({
  touch: {},
  pref: {},
  active: [],
  setTouch: (k, v) => set((s) => ({ touch: { ...s.touch, [k]: Math.max(0, Math.min(1, v)) } })),
  setPref: (k, v) => set((s) => {
    const pref = { ...s.pref };
    if (v) pref[k] = v; else delete pref[k];
    return { pref };
  }),
  mount: (k) => {
    set((s) => ({ active: [...s.active, k] }));
    return () => set((s) => {
      const i = s.active.lastIndexOf(k);
      return i < 0 ? s : { active: [...s.active.slice(0, i), ...s.active.slice(i + 1)] };
    });
  },
}));
