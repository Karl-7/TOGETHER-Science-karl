import { create } from 'zustand';

/**
 * Colour theme: exactly one resolved theme for the whole app, scene included.
 *
 * The person's explicit choice always wins. Only when they have not chosen (or chose "system") does the
 * operating system's preference decide. The resolved theme is written to <html data-theme="light|dark|contrast">
 * (always present, light included), so CSS and the 3D scene key on one attribute and never on
 * `prefers-color-scheme` directly.
 */
export type Theme = 'light' | 'dark' | 'contrast';
export type ThemeChoice = Theme | 'system';
export const THEMES: Theme[] = ['light', 'dark', 'contrast'];
export const THEME_CHOICES: ThemeChoice[] = ['system', 'light', 'dark', 'contrast'];
export const THEME_LABEL: Record<ThemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark', contrast: 'High contrast' };

export const THEME_STORAGE_KEY = 'together.theme';
const KEY = THEME_STORAGE_KEY;

export interface SystemPreference { dark: boolean; contrast: boolean }

/** The theme a choice resolves to. Pure, so it can be tested and reused by the pre-paint script. */
export function resolveTheme(choice: ThemeChoice, system: SystemPreference): Theme {
  if (choice !== 'system') return choice;
  if (system.contrast) return 'contrast';
  // Light is the product default; dark is an explicit choice, so a dark OS alone does not switch it.
  return 'light';
}

export const isDarkTheme = (t: Theme): boolean => t === 'dark';

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v && (THEME_CHOICES as string[]).includes(v)) return v as ThemeChoice;
  } catch {
    /* storage unavailable: follow the system */
  }
  return 'system';
}

const mq = (q: string): MediaQueryList | undefined => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(q) : undefined);

function readSystem(): SystemPreference {
  return { dark: mq('(prefers-color-scheme: dark)')?.matches ?? false, contrast: mq('(prefers-contrast: more)')?.matches ?? false };
}

/** Write the resolved theme onto <html data-theme> and the browser chrome colour. */
export function applyTheme(theme: Theme, source: 'choice' | 'system' = 'choice') {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.themeSource = source;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = isDarkTheme(theme) ? '#17181b' : '#f7f6f3';
}

interface ThemeStore {
  /** The resolved theme in effect (same as `resolved`; kept for existing callers). */
  theme: Theme;
  resolved: Theme;
  /** What the person picked; 'system' when they have not picked. */
  choice: ThemeChoice;
  /** The OS preference, tracked live. */
  system: SystemPreference;
  /** Explicit choice of a theme. */
  setTheme: (t: Theme) => void;
  /** Explicit choice, including going back to following the system. */
  setChoice: (c: ThemeChoice) => void;
}

const initialChoice: ThemeChoice = typeof window === 'undefined' ? 'system' : readChoice();
const initialSystem: SystemPreference = typeof window === 'undefined' ? { dark: false, contrast: false } : readSystem();
const initialResolved = resolveTheme(initialChoice, initialSystem);

export const useTheme = create<ThemeStore>()((set, get) => {
  const setChoice = (choice: ThemeChoice) => {
    try {
      if (choice === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, choice);
    } catch {
      /* not persisted; still applied for this session */
    }
    const resolved = resolveTheme(choice, get().system);
    applyTheme(resolved, choice === 'system' ? 'system' : 'choice');
    set({ choice, resolved, theme: resolved });
  };
  return {
    theme: initialResolved,
    resolved: initialResolved,
    choice: initialChoice,
    system: initialSystem,
    setTheme: (t) => setChoice(t),
    setChoice,
  };
});

/** The one resolved theme (hook). Scene and app tokens map from this. */
export const useResolvedTheme = (): Theme => useTheme((s) => s.resolved);
/** The one resolved theme (outside React, e.g. a WebGL clear colour). */
export const resolvedTheme = (): Theme => useTheme.getState().resolved;

function onSystemChange() {
  const system = readSystem();
  const { choice } = useTheme.getState();
  const resolved = resolveTheme(choice, system);
  // An explicit choice is untouched by the OS; only "system" follows it.
  if (choice === 'system') applyTheme(resolved, 'system');
  useTheme.setState({ system, resolved, theme: resolved });
}

if (typeof window !== 'undefined') {
  applyTheme(initialResolved, initialChoice === 'system' ? 'system' : 'choice');
  for (const q of ['(prefers-color-scheme: dark)', '(prefers-contrast: more)']) mq(q)?.addEventListener?.('change', onSystemChange);
  // Another tab changed the choice.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    const choice = readChoice();
    const resolved = resolveTheme(choice, useTheme.getState().system);
    applyTheme(resolved, choice === 'system' ? 'system' : 'choice');
    useTheme.setState({ choice, resolved, theme: resolved });
  });
}
