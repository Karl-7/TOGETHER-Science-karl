import { create } from 'zustand';

function fromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const v = new URLSearchParams(window.location.search).get('present');
  return v === '1' || v === 'true';
}

function apply(on: boolean) {
  if (typeof document === 'undefined') return;
  if (on) document.documentElement.dataset.present = '';
  else delete document.documentElement.dataset.present;
}

interface PresentationStore {
  /** Chrome hidden, larger type: for projectors. Enter with ?present=1 or the P key. */
  present: boolean;
  setPresent: (on: boolean) => void;
  toggle: () => void;
}

export const usePresentation = create<PresentationStore>()((set, get) => ({
  present: fromUrl(),
  setPresent: (present) => {
    apply(present);
    set({ present });
  },
  toggle: () => get().setPresent(!get().present),
}));

apply(usePresentation.getState().present);
