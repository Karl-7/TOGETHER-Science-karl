import { useEffect, useState, type RefObject } from 'react';

/**
 * Colours the renderers use, read from the --scene-* custom properties on the scene root (scene.css maps
 * them to the app tokens). The app sets one theme on <html data-theme>; the scene follows it and nothing else.
 */
export interface SceneTheme {
  dark: boolean;
  bg: string;
  bench: string;
  grid: string;
  gridMajor: string;
  ink: string;
  muted: string;
  accent: string;
  board: string;
  module: string;
  metal: string;
  wood: string;
  glass: string;
  card: string;
}

const VARS: Record<Exclude<keyof SceneTheme, 'dark'>, string> = {
  bg: '--scene-bg',
  bench: '--scene-bench',
  grid: '--scene-grid',
  gridMajor: '--scene-grid-major',
  ink: '--scene-ink',
  muted: '--scene-muted',
  accent: '--scene-accent',
  board: '--scene-board',
  module: '--scene-module',
  metal: '--scene-metal',
  wood: '--scene-wood',
  glass: '--scene-glass',
  card: '--scene-card',
};

export const FALLBACK_THEME: SceneTheme = {
  dark: false,
  bg: '#f4f4f2',
  bench: '#e9e9e6',
  grid: '#dcdcd8',
  gridMajor: '#c6c6c1',
  ink: '#1d1d1f',
  muted: '#6e6e73',
  accent: '#0a5ad4',
  board: '#f2f2ef',
  module: '#d9d9d5',
  metal: '#b8b8b4',
  wood: '#cdbb9f',
  glass: '#1b1d20',
  card: '#fbfbf9',
};

let probe: CanvasRenderingContext2D | null | undefined;

/** Normalise any CSS colour (hex, rgb(), named) to a form three.js parses; unknown values are dropped. */
export function normaliseColour(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s.length === 9 ? s.slice(0, 7) : s;
  if (probe === undefined) {
    try {
      probe = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    } catch {
      probe = null;
    }
  }
  if (!probe) return null;
  probe.fillStyle = '#010203';
  probe.fillStyle = s;
  const out = String(probe.fillStyle);
  if (out === '#010203' && s !== '#010203') return null;
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(out);
  if (m) return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
  return out.startsWith('#') ? out.slice(0, 7) : null;
}

export function readSceneTheme(el: HTMLElement): SceneTheme {
  const cs = getComputedStyle(el);
  const out = { ...FALLBACK_THEME };
  for (const [key, name] of Object.entries(VARS) as [keyof typeof VARS, string][]) {
    const v = normaliseColour(cs.getPropertyValue(name));
    if (v) out[key] = v;
  }
  out.dark = cs.getPropertyValue('--scene-is-dark').trim() === '1';
  return out;
}

/** Re-reads theme colours when the document theme attribute or class changes. */
export function useSceneTheme(ref: RefObject<HTMLElement>): SceneTheme {
  const [theme, setTheme] = useState<SceneTheme>(FALLBACK_THEME);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setTheme((prev) => {
      const next = readSceneTheme(el);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => mo.disconnect();
  }, [ref]);
  return theme;
}

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

export const usePrefersReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)');
/** True on touch-first devices: the scene then waits for an explicit "Explore" before taking gestures. */
export const useCoarsePointer = () => useMedia('(pointer: coarse)');
/** The mobile composition boundary shared with the app (max-width: 700px). */
export const useCompactScene = () => useMedia('(max-width: 700px)');
