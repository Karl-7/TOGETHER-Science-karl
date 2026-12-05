import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { FlaskConical, PackageOpen, PlusCircle, Search, Settings2 } from 'lucide-react';
import { IconButton, Kbd, Segmented, Sheet } from '../design';
import { LOCALE_NAME, LOCALES, useLocale, useT, type Locale, type MessageKey } from '../i18n';
import { THEMES, usePresentation, useTheme, type Theme } from '../state';
import { BOARDS, portCount, useBoardChoice, type BoardId } from '../firmware/board';
import { shellMessages } from './messages';
import { openPalette, searchMessages } from './palette';

type Key = MessageKey<typeof shellMessages>;

export function Wordmark() {
  const t = useT(shellMessages);
  return (
    <Link to="/" className="wordmark" aria-label={t('frame.home')}>
      <svg width="22" height="22" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
        <circle cx="14" cy="22" r="10" fill="var(--course-forces)" />
        <circle cx="26" cy="22" r="10" fill="var(--course-matter)" opacity=".85" />
        <circle cx="20" cy="12" r="10" fill="var(--course-sound)" opacity=".85" />
        <circle cx="20" cy="22" r="4" fill="#fff" />
      </svg>
      <span className="wordmark__text">TOGETHER <b>Science</b></span>
    </Link>
  );
}

export function TopBar() {
  const t = useT(shellMessages);
  const { pathname } = useLocation();
  return (
    <header className="topbar">
      <div className="topbar__inner">
        <Wordmark />
        <nav className="topbar__nav" aria-label={t('nav.main')}>
          <NavLink to="/" end className="topbar__link" aria-current={pathname === '/' || pathname.startsWith('/course') ? 'page' : undefined}>
            {t('nav.courses')}
          </NavLink>
          <NavLink to="/community" className="topbar__link">{t('nav.community')}</NavLink>
          <NavLink to="/create" className="topbar__link topbar__link--create">
            {t('nav.create')}
            <span className="topbar__badge">{t('nav.creatorBadge')}</span>
          </NavLink>
        </nav>
        <div className="topbar__tools">
          <SearchButton />
          <SettingsButton />
        </div>
      </div>
    </header>
  );
}

/** Phone navigation: three tabs fixed to the bottom edge (shown by CSS at 700px and below). */
export function BottomNav() {
  const t = useT(shellMessages);
  const { pathname } = useLocation();
  const starter = pathname === '/' || pathname.startsWith('/course');
  const items = [
    { to: '/community', label: t('nav.community'), icon: <FlaskConical size={22} strokeWidth={1.5} />, current: pathname.startsWith('/community') },
    { to: '/', label: t('nav.courses'), icon: <PackageOpen size={22} strokeWidth={1.5} />, current: starter },
    { to: '/create', label: t('nav.create'), icon: <PlusCircle size={22} strokeWidth={1.5} />, current: pathname.startsWith('/create') },
  ];
  return (
    <nav className="bottomnav" aria-label={t('nav.main')}>
      {items.map((i) => (
        <Link key={i.to} to={i.to} className="bottomnav__item" aria-current={i.current ? 'page' : undefined}>
          <span aria-hidden="true" className="bottomnav__icon">{i.icon}</span>
          <span className="bottomnav__label">{i.label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function Footer() {
  const t = useT(shellMessages);
  return (
    <footer className="footer">
      <Link to="/community" className="footer__link">{t('nav.community')}</Link>
      <Link to="/create" className="footer__link">{t('nav.create')}</Link>
    </footer>
  );
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Opens the command palette (also Ctrl/Cmd+K). Shows the shortcut on wide screens. */
function SearchButton() {
  const t = useT(searchMessages);
  return (
    <button type="button" className="topbar__search" onClick={openPalette} aria-haspopup="dialog" aria-label={t('search')}>
      <Search size={16} strokeWidth={1.75} aria-hidden="true" />
      <span className="topbar__search-text" aria-hidden="true">{t('search')}</span>
      <Kbd>{isMac() ? '⌘K' : 'Ctrl K'}</Kbd>
    </button>
  );
}

const THEME_KEY: Record<Theme, Key> = { light: 'theme.light', dark: 'theme.dark', contrast: 'theme.contrast' };

/** Language, theme and the Atech board, as visible choices in one place (a bottom sheet on phones, a dialog above). */
function SettingsButton() {
  const t = useT(shellMessages);
  const [open, setOpen] = useState(false);
  const { locale, setLocale } = useLocale();
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  const { board, setBoard } = useBoardChoice();
  return (
    <>
      <IconButton label={t('tools.settings')} icon={<Settings2 size={18} strokeWidth={1.75} />} onClick={() => setOpen(true)} aria-haspopup="dialog" className="topbar__settings" />
      <Sheet open={open} onClose={() => setOpen(false)} title={t('tools.settings')} desktop="dialog" size="sm">
        <div className="shell-settings">
          <div className="shell-settings__row">
            <span className="shell-settings__label">{t('tools.language')}</span>
            <Segmented<Locale>
              label={t('tools.language')}
              value={locale}
              onChange={setLocale}
              options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAME[l] }))}
            />
          </div>
          <div className="shell-settings__row">
            <span className="shell-settings__label">{t('tools.theme')}</span>
            <Segmented<Theme>
              label={t('tools.theme')}
              value={theme}
              onChange={setTheme}
              options={THEMES.map((th) => ({ value: th, label: t(THEME_KEY[th]) }))}
            />
          </div>
          <div className="shell-settings__row">
            <span className="shell-settings__label">{t('tools.board')}</span>
            <Segmented<BoardId>
              label={t('tools.board')}
              value={board}
              onChange={setBoard}
              options={BOARDS.map((b) => ({ value: b, label: t('tools.ports', { n: portCount(b) }) }))}
            />
          </div>
          <div className="shell-settings__row">
            <button
              type="button"
              className="ts-btn ts-btn--secondary ts-btn--md shell-settings__present"
              onClick={() => {
                setOpen(false);
                usePresentation.getState().setPresent(true);
              }}
            >
              {t('tools.presentMode')}
            </button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
