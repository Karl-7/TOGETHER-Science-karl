// Media-query hooks. SSR-safe: they report `false` until the browser can answer.
import { useCallback, useSyncExternalStore } from 'react';

/** The mobile composition boundary. Mirror of `@media (max-width: 700px)` in CSS. */
export const COMPACT_QUERY = '(max-width: 700px)';
/** 701-1023 px: the intermediate composition (narrow tablets, split windows). */
export const MEDIUM_QUERY = '(min-width: 701px) and (max-width: 1023px)';
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
/** A mouse or trackpad that can hover precisely (not touch). */
export const HOVER_QUERY = '(hover: hover) and (pointer: fine)';

/** Whether the main pointer can hover precisely, read now (not a hook). */
export const canHover = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.(HOVER_QUERY).matches;

/** Subscribe to any media query. Returns false on the server and in environments without matchMedia. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const mq = window.matchMedia(query);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    [query],
  );
  const get = () => (typeof window !== 'undefined' && !!window.matchMedia ? window.matchMedia(query).matches : false);
  return useSyncExternalStore(subscribe, get, () => false);
}

/** True at 700 CSS px and below: render the phone composition. Use with `@media (max-width: 700px)`. */
export function useCompact(): boolean {
  return useMediaQuery(COMPACT_QUERY);
}

/** True from 701 to 1023 CSS px. */
export function useMedium(): boolean {
  return useMediaQuery(MEDIUM_QUERY);
}

/** True when the user asked for reduced motion (OS setting or <html data-reduced-motion>). */
export function useReducedMotion(): boolean {
  const os = useMediaQuery(REDUCED_MOTION_QUERY);
  return os || (typeof document !== 'undefined' && document.documentElement.hasAttribute('data-reduced-motion'));
}
