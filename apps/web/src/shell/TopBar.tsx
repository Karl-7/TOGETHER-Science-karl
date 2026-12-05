import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Settings2 } from 'lucide-react';
import { IconButton, Segmented, Sheet } from '../design';
import { LOCALE_NAME, LOCALES, useLocale, useT, type Locale, type MessageKey } from '../i18n';
import { THEMES, usePresentation, useTheme, type Theme } from '../state';
import { shellMessages } from './messages';

type Key = MessageKey<typeof shellMessages>;

/** Teacher tools. Not in the main navigation; reached from the footer link and listed in a quiet strip on their own pages. */
export const TEACHER_LINKS: { to: string; label: Key }[] = [
  { to: '/library', label: 'nav.library' },
  { to: '/classroom', label: 'nav.classroom' },
  { to: '/kits', label: 'nav.kits' },
  { to: '/studio', label: 'nav.create' },
  { to: '/lab', label: 'nav.lab' },
  { to: '/compare', label: 'nav.compare' },
  { to: '/atlas', label: 'nav.atlas' },
  { to: '/equations', label: 'nav.equations' },
  { to: '/evidence', label: 'nav.evidence' },
  { to: '/sandbox', label: 'nav.sandbox' },
];

export const isTeacherPath = (pathname: string) =>
  ['/lab', '/library', '/studio', '/classroom', '/kits', '/compare', '/atlas', '/equations', '/setup', '/evidence', '/sandbox'].some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );

export function Wordmark() {
  const t = useT(shellMessages);
  return (
    <Link to="/" className="wordmark" aria-label={t('frame.home')}>
      <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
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
        </nav>
        <div className="topbar__tools">
          <SettingsButton />
        </div>
      </div>
      {isTeacherPath(pathname) && <TeacherStrip />}
    </header>
  );
}

function TeacherStrip() {
  const t = useT(shellMessages);
  return (
    <nav className="teachstrip" aria-label={t('footer.teachers')}>
      <span className="teachstrip__title">{t('footer.teachers')}</span>
      <ul>
        {TEACHER_LINKS.map((l) => (
          <li key={l.to}>
            <NavLink to={l.to} className="teachstrip__link">{t(l.label)}</NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Footer() {
  const t = useT(shellMessages);
  return (
    <footer className="footer">
      <Link to="/library" className="footer__link">{t('footer.teachers')}</Link>
    </footer>
  );
}

const THEME_KEY: Record<Theme, Key> = { light: 'theme.light', dark: 'theme.dark', contrast: 'theme.contrast' };

/** Language and theme, as visible choices in one place (a bottom sheet on phones, a dialog above). */
function SettingsButton() {
  const t = useT(shellMessages);
  const [open, setOpen] = useState(false);
  const { locale, setLocale } = useLocale();
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  return (
    <>
      <IconButton label={t('tools.settings')} icon={<Settings2 size={24} />} onClick={() => setOpen(true)} aria-haspopup="dialog" className="topbar__settings" />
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
            <Link
              to="/library"
              className="footer__link"
              onClick={() => setOpen(false)}
            >
              {t('footer.teachers')}
            </Link>
            <button
              type="button"
              className="footer__link footer__btn"
              onClick={() => {
                setOpen(false);
                usePresentation.getState().setPresent(true);
              }}
            >
              {t('tools.presentShort')}
            </button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
