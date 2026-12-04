import { useEffect, useState, type RefObject } from 'react';

/** Colours the renderers use, read from CSS variables on the scene root (see scene.css). */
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
};

const FALLBACK: SceneTheme = {
  dark: false,
  bg: '#f4f0e8',
  bench: '#ebe5da',
  grid: '#d9d1c3',
  gridMajor: '#c4b9a6',
  ink: '#2b2722',
  muted: '#7d746a',
  accent: '#0b8a8f',
  board: '#e9e4db',
  module: '#d7d0c4',
  metal: '#b9b1a5',
  wood: '#cbb495',
  glass: '#1c1f22',
};

function read(el: HTMLElement): SceneTheme {
  const cs = getComputedStyle(el);
  const out = { ...FALLBACK };
  for (const [key, name] of Object.entries(VARS) as [keyof typeof VARS, string][]) {
    const v = cs.getPropertyValue(name).trim();
    if (v) out[key] = v;
  }
  out.dark = cs.getPropertyValue('--scene-is-dark').trim() === '1';
  return out;
}

/** Re-reads theme colours when the document theme attribute/class or the OS scheme changes. */
export function useSceneTheme(ref: RefObject<HTMLElement>): SceneTheme {
  const [theme, setTheme] = useState<SceneTheme>(FALLBACK);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setTheme((prev) => {
      const next = read(el);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', update);
    return () => {
      mo.disconnect();
      mq.removeEventListener('change', update);
    };
  }, [ref]);
  return theme;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}
