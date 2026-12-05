import { lazy, Suspense, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Outlet, useLocation } from 'react-router-dom';
import { Minimize2 } from 'lucide-react';
import { Kbd, prefersReducedMotion } from '../design';
import { usePresentation, useStation } from '../state';
import { useT } from '../i18n';
import { shellMessages } from './messages';
import { BottomNav, Footer, TopBar } from './TopBar';
import { PALETTE_EVENT } from './palette';
// Tokens first so shell styles layer on top of the design system.
import '../design/tokens.css';
import './shell.css';

const CommandPalette = lazy(() => import('./CommandPalette'));

type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => unknown };

/**
 * Same-origin link clicks become View Transitions where the browser supports them. The original click is held
 * back and replayed inside the transition, so every handler on the link (the router's included) still runs,
 * and the browser captures the page before and after the change.
 */
function useLinkTransitions() {
  useEffect(() => {
    const doc = document as ViewTransitionDoc;
    if (!doc.startViewTransition) return;
    const onClick = (e: MouseEvent) => {
      if (!e.isTrusted || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!(a instanceof HTMLAnchorElement)) return;
      if ((a.target && a.target !== '_self') || a.hasAttribute('download') || a.dataset.noTransition !== undefined) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      if (prefersReducedMotion()) return;
      e.preventDefault();
      e.stopPropagation();
      const replay = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        view: window,
        detail: e.detail,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY,
        button: 0,
      });
      doc.startViewTransition!(() => {
        flushSync(() => {
          a.dispatchEvent(replay);
        });
      });
    };
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, []);
}

/** Rows with the `spot` class get a soft highlight that follows the cursor (--mx/--my). */
function useSpotlight() {
  useEffect(() => {
    if (!window.matchMedia?.('(hover: hover)').matches) return;
    let raf = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      raf = 0;
      const e = last;
      if (!e) return;
      const el = (e.target as Element | null)?.closest?.('.spot');
      if (!(el instanceof HTMLElement)) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    const onMove = (e: PointerEvent) => {
      last = e;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);
}

function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/**
 * App frame: a slim top bar, the page, a quiet footer. The player is full screen and brings its own controls.
 * Presentation mode hides the chrome.
 */
export function Frame() {
  const present = usePresentation((s) => s.present);
  const toggle = usePresentation((s) => s.toggle);
  const setPresent = usePresentation((s) => s.setPresent);
  const startStation = useStation((s) => s.start);
  const { pathname } = useLocation();
  const t = useT(shellMessages);
  const fullscreen = pathname.startsWith('/play/') || pathname.startsWith('/lab/');
  const [palette, setPalette] = useState<'closed' | 'open'>('closed');
  const [paletteLoaded, setPaletteLoaded] = useState(false);

  useEffect(() => startStation(), [startStation]);
  useLinkTransitions();
  useSpotlight();

  useEffect(() => {
    const open = () => {
      setPaletteLoaded(true);
      setPalette('open');
    };
    window.addEventListener(PALETTE_EVENT, open);
    return () => window.removeEventListener(PALETTE_EVENT, open);
  }, []);

  // Keyboard: Ctrl/Cmd+K opens the palette, / focuses the page's search, P toggles presentation,
  // Escape leaves it (unless a dialog is handling Escape).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setPaletteLoaded(true);
        setPalette((p) => (p === 'open' ? 'closed' : 'open'));
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.key === '/' && !document.querySelector('dialog[open]')) {
        const search = Array.from(document.querySelectorAll<HTMLElement>('[data-search], input[type="search"]')).find((el) => el.offsetParent !== null);
        if (search) {
          e.preventDefault();
          search.focus();
        }
        return;
      }
      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        toggle();
      } else if (e.key === 'Escape' && usePresentation.getState().present && !document.querySelector('dialog[open]')) {
        setPresent(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, setPresent]);

  // New page: start at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="shell" data-present={present || undefined} data-fullscreen={fullscreen || undefined}>
      <a className="skip-link" href="#main-content">{t('frame.skip')}</a>
      {!present && !fullscreen && <TopBar />}
      <div id="main-content" className="shell-content" tabIndex={-1}>
        <Outlet />
      </div>
      {!present && !fullscreen && <Footer />}
      {!present && !fullscreen && <BottomNav />}
      {paletteLoaded && (
        <Suspense fallback={null}>
          <CommandPalette open={palette === 'open'} onClose={() => setPalette('closed')} />
        </Suspense>
      )}
      {present && (
        <button type="button" className="shell-exit-present" onClick={() => setPresent(false)}>
          <Minimize2 size={14} aria-hidden="true" />
          {t('frame.exitPresent')} <Kbd>P</Kbd>
        </button>
      )}
    </div>
  );
}
