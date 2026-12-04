import { create } from 'zustand';

export type Theme = 'light' | 'dark' | 'contrast';
export const THEMES: Theme[] = ['light', 'dark', 'contrast'];
export const THEME_LABEL: Record<Theme, string> = { light: 'Light', dark: 'Dark', contrast: 'High contrast' };

const KEY = 'together.theme';

function readStored(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v && (THEMES as string[]).includes(v)) return v as Theme;
  } catch {
    /* storage unavailable: fall back to default */
  }
  return 'light';
}

/** Write the theme onto <html data-theme> (light is the default and has no attribute). */
export function applyTheme(theme: Theme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'light') delete root.dataset.theme;
  else root.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#000000' : '#ffffff';
}

interface ThemeStore {
  theme: Theme;
  setTheme: (t: Theme) => void;
}

/** Colour theme. Light by default (projectors); persisted per browser. */
export const useTheme = create<ThemeStore>()((set) => ({
  theme: typeof window === 'undefined' ? 'light' : readStored(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* not persisted; still applied for this session */
    }
    applyTheme(theme);
    set({ theme });
  },
}));

if (typeof window !== 'undefined') applyTheme(useTheme.getState().theme);
