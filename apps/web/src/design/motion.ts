// Motion helpers shared by every page: scroll reveals, ticking numbers and route view transitions.
// All of them do nothing visible when the person asks for reduced motion.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { REDUCED_MOTION_QUERY } from './media';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** True when the OS asks for reduced motion or the app's own reduced-motion switch is on. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.hasAttribute('data-reduced-motion')) return true;
  return !!window.matchMedia?.(REDUCED_MOTION_QUERY).matches;
}

export interface RevealOptions {
  /** Fraction of the element that must be visible before it reveals. Default 0.15. */
  threshold?: number;
  /** Margin around the viewport, e.g. '0px 0px -10% 0px' (the default) reveals a little before the bottom edge. */
  rootMargin?: string;
  /** Reveal again each time it re-enters (default false: reveal once). */
  repeat?: boolean;
}

/**
 * Scroll reveal. Attach the returned ref to a container: the container itself (when it has the `reveal`
 * class) and every descendant with the `reveal` class fade and rise into place as they enter the viewport.
 * Stagger siblings with the CSS variable `--i` (e.g. `style={revealStyle(index)}`); each step is --stagger.
 *
 *   const ref = useReveal<HTMLUListElement>();
 *   <ul ref={ref}>{rows.map((r, i) => <li key={r.id} className="reveal" style={revealStyle(i)}>...</li>)}</ul>
 *
 * Only transform and opacity animate. Elements are hidden only once this hook has run, so content never
 * disappears without JavaScript, and nothing is hidden at all under reduced motion.
 */
export function useReveal<T extends HTMLElement = HTMLElement>(options: RevealOptions = {}): RefObject<T> {
  const ref = useRef<T>(null);
  const { threshold = 0.15, rootMargin = '0px 0px -10% 0px', repeat = false } = options;

  useIsoLayoutEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === 'undefined' || prefersReducedMotion()) return;
    const targets = (): HTMLElement[] => {
      const list = Array.from(root.querySelectorAll<HTMLElement>('.reveal'));
      return root.classList.contains('reveal') ? [root, ...list] : list;
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement;
          if (e.isIntersecting) {
            el.dataset.reveal = 'in';
            if (!repeat) io.unobserve(el);
          } else if (repeat) {
            el.dataset.reveal = 'pending';
          }
        }
      },
      { threshold, rootMargin },
    );
    // Pending elements are observed again on every run (observe is a no-op for an element already watched),
    // so a re-run of this effect, as under StrictMode, never leaves them hidden.
    const watch = (el: HTMLElement) => {
      if (el.dataset.reveal === 'in') return;
      el.dataset.reveal = 'pending';
      io.observe(el);
    };
    targets().forEach(watch);
    // Rows that mount later (filters, paging, async data) reveal too.
    const mo = new MutationObserver(() => targets().forEach(watch));
    mo.observe(root, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [threshold, rootMargin, repeat]);

  return ref;
}

/** Inline style that sets the stagger index for a `.reveal` element. */
export function revealStyle(i: number, style?: CSSProperties): CSSProperties {
  return { ...style, ['--i' as string]: i } as CSSProperties;
}

/**
 * A number that ticks up to `value` (ease-out, default 900 ms) the first time it changes or mounts.
 * Under reduced motion it returns `value` straight away. Render the result with the `tnum` class.
 */
export function useCountUp(value: number, { duration = 900, from = 0, decimals = 0 }: { duration?: number; from?: number; decimals?: number } = {}): number {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? value : from));
  const last = useRef(from);
  useEffect(() => {
    if (prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') {
      last.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = last.current;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = a + (value - a) * eased;
      const f = 10 ** decimals;
      setShown(Math.round(v * f) / f);
      if (t < 1) raf = requestAnimationFrame(step);
      else last.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, decimals]);
  return shown;
}

/** A document that may support View Transitions (not yet in every TypeScript DOM library). */
export type ViewTransitionDoc = Document & {
  startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void>; ready: Promise<void> };
};

/**
 * Run a DOM update inside a View Transition where the browser supports it (a soft crossfade and rise between
 * pages, see `::view-transition-*` in components.css). The update is flushed synchronously so the browser
 * captures the new state. Falls back to a plain update, and skips the animation under reduced motion.
 *
 *   withViewTransition(() => navigate('/community'));
 */
export function withViewTransition(update: () => void, until?: () => boolean): void {
  const doc = typeof document === 'undefined' ? undefined : (document as ViewTransitionDoc);
  if (!doc?.startViewTransition || prefersReducedMotion()) {
    update();
    return;
  }
  doc.startViewTransition(async () => {
    flushSync(update);
    if (until) await waitUntil(until);
  });
}

/**
 * Wait until `ready()` holds, at most about half a second: for lazily loaded content a View Transition should hold its
 * old frame for. Rendering is paused inside a transition's callback, so this waits on timers, not animation frames.
 */
export async function waitUntil(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 40 && !ready(); i++) await new Promise((r) => window.setTimeout(r, 15));
}
