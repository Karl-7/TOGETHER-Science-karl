import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Minimize2 } from 'lucide-react';
import { Kbd } from '../design';
import { usePresentation, useStation } from '../state';
import { useT } from '../i18n';
import { shellMessages } from './messages';
import { BottomNav, Footer, TopBar } from './TopBar';
// Tokens first so shell styles layer on top of the design system.
import '../design/tokens.css';
import './shell.css';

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

  useEffect(() => startStation(), [startStation]);

  // Keyboard: P toggles presentation, Escape leaves it (unless a dialog is handling Escape).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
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
      {present && (
        <button type="button" className="shell-exit-present" onClick={() => setPresent(false)}>
          <Minimize2 size={14} aria-hidden="true" />
          {t('frame.exitPresent')} <Kbd>P</Kbd>
        </button>
      )}
    </div>
  );
}
