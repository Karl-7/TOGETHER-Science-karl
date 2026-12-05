import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { BookOpen, ChevronDown, Contrast, FlaskConical, Moon, PenLine, Presentation, Settings2, Sun } from 'lucide-react';
import { Button, IconButton, Kbd, Segmented, Sheet, StatusLine, useCompact, useReportedSource, type StatusMode } from '../design';
import { LOCALE_NAME, LOCALES, LocaleSwitch, useLocale, useT, type Locale, type MessageKey } from '../i18n';
import { THEMES, usePresentation, useSourceStatus, useStation, useTheme, type Theme } from '../state';
import { shellMessages } from './messages';
import { stationMode } from './stationMode';

type Key = MessageKey<typeof shellMessages>;

/** Top-level destinations: the student and author tasks. Same list feeds the phone bottom nav. */
export const PRIMARY_NAV: { to: string; label: Key; icon: ReactNode }[] = [
  { to: '/lab', label: 'nav.lab', icon: <FlaskConical /> },
  { to: '/library', label: 'nav.library', icon: <BookOpen /> },
  { to: '/studio', label: 'nav.create', icon: <PenLine /> },
];

/** Teacher context: tools for running and planning lessons, then reference spaces reached from their objects. */
type TeachItem = { to: string; label: Key; hint?: Key };
const TEACH: TeachItem[] = [
  { to: '/classroom', label: 'nav.classroom' },
  { to: '/kits', label: 'nav.kits', hint: 'nav.kitsHint' },
];
const REFERENCE: TeachItem[] = [
  { to: '/evidence', label: 'nav.evidence', hint: 'nav.evidenceHint' },
  { to: '/atlas', label: 'nav.atlas', hint: 'nav.atlasHint' },
  { to: '/compare', label: 'nav.compare' },
  { to: '/sandbox', label: 'nav.sandbox', hint: 'nav.sandboxHint' },
];

const isUnder = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

export function Wordmark() {
  const t = useT(shellMessages);
  return (
    <Link to="/" className="shell-wordmark" aria-label={t('frame.home')}>
      <svg width="22" height="22" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="10" cy="10" r="3" fill="var(--signal)" />
      </svg>
      <span className="shell-wordmark__text">
        <b>TOGETHER</b> Science
      </span>
    </Link>
  );
}

export function TopBar() {
  const t = useT(shellMessages);
  const compact = useCompact();
  return (
    <header className="shell-bar">
      <div className="shell-bar__inner">
        <Wordmark />
        <nav className="shell-nav" aria-label={t('nav.main')}>
          <ul>
            {PRIMARY_NAV.map((n) => (
              <li key={n.to}>
                <NavLink to={n.to} className="shell-nav__link">
                  {t(n.label)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="shell-bar__tools">
          <StationStatus />
          {compact ? <TeachSheetButton /> : <TeachMenu />}
          {compact ? (
            <SettingsButton />
          ) : (
            <>
              <LocaleSwitch />
              <ThemeToggle />
            </>
          )}
        </div>
      </div>
    </header>
  );
}

/** Phone navigation: Lab / Library / Create within thumb reach. Hidden above 700px by CSS. */
export function BottomNav() {
  const t = useT(shellMessages);
  return (
    <nav className="shell-dock" aria-label={t('nav.main')}>
      <ul>
        {PRIMARY_NAV.map((n) => (
          <li key={n.to}>
            <NavLink to={n.to} className="shell-dock__link">
              <span className="shell-dock__icon" aria-hidden="true">{n.icon}</span>
              <span>{t(n.label)}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function TeachLinks({ onPick }: { onPick?: () => void }) {
  const t = useT(shellMessages);
  const group = (title: Key | null, items: TeachItem[]) => (
    <section className="shell-teach__group" aria-labelledby={title ? `teach-${title}` : undefined}>
      {title && <h3 id={`teach-${title}`} className="shell-teach__heading">{t(title)}</h3>}
      <ul>
        {items.map((m) => (
          <li key={m.to}>
            <NavLink to={m.to} className="shell-teach__link" onClick={onPick}>
              <span className="shell-teach__label">{t(m.label)}</span>
              {m.hint && <span className="shell-teach__hint">{t(m.hint)}</span>}
            </NavLink>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className="shell-teach">
      {group(null, TEACH)}
      {group('nav.reference', REFERENCE)}
      <div className="shell-teach__group">
        <button
          type="button"
          className="shell-teach__link shell-teach__present"
          onClick={() => {
            onPick?.();
            usePresentation.getState().setPresent(true);
          }}
        >
          <span className="shell-teach__label">
            <Presentation size={16} aria-hidden="true" /> {t('tools.presentShort')}
          </span>
          <Kbd aria-hidden="true">P</Kbd>
        </button>
      </div>
    </div>
  );
}

const ALL_TEACH = [...TEACH, ...REFERENCE];

/** Desktop and tablet: a labelled "Teach" menu next to the main nav. Shows the open space's name when inside it. */
function TeachMenu() {
  const t = useT(shellMessages);
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const active = ALL_TEACH.find((m) => isUnder(pathname, m.to));

  useEffect(() => setOpen(false), [pathname]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btn.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
    };
    place();
    panel.current?.querySelector<HTMLElement>('a')?.focus();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!btn.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setOpen(false);
      btn.current?.focus();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="shell-teach-btn"
        aria-expanded={open}
        aria-controls={id}
        data-active={active ? '' : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{active ? `${t('nav.teach')}: ${t(active.label)}` : t('nav.teach')}</span>
        <ChevronDown size={14} aria-hidden="true" className="shell-teach-btn__chev" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={panel}
            id={id}
            className="shell-popover"
            style={{ top: pos.top, right: pos.right }}
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (next && !panel.current?.contains(next) && !btn.current?.contains(next)) setOpen(false);
            }}
          >
            <TeachLinks onPick={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </>
  );
}

/** Phones: the same teacher context in a bottom sheet. */
function TeachSheetButton() {
  const t = useT(shellMessages);
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const active = ALL_TEACH.some((m) => isUnder(pathname, m.to));
  useEffect(() => setOpen(false), [pathname]);
  return (
    <>
      <button type="button" className="shell-teach-btn" data-active={active ? '' : undefined} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {t('nav.teach')}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('nav.teach')}>
        <TeachLinks onPick={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

/** Phones: language and theme as visible choices in one sheet. */
function SettingsButton() {
  const t = useT(shellMessages);
  const [open, setOpen] = useState(false);
  const { locale, setLocale } = useLocale();
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  return (
    <>
      <IconButton label={t('tools.settings')} icon={<Settings2 size={20} />} onClick={() => setOpen(true)} aria-haspopup="dialog" />
      <Sheet open={open} onClose={() => setOpen(false)} title={t('tools.settings')}>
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
        </div>
      </Sheet>
    </>
  );
}

const LONG: Record<StatusMode, Key> = {
  live: 'station.liveLong',
  recorded: 'station.recordedLong',
  rehearsal: 'station.rehearsalLong',
  theory: 'station.theoryLong',
  waiting: 'station.waitingLong',
  checking: 'station.checkingLong',
  none: 'station.noneLong',
};
const BODY: Record<StatusMode, Key> = {
  live: 'station.liveBody',
  recorded: 'station.recordedBody',
  rehearsal: 'station.noneBody',
  theory: 'station.theoryBody',
  waiting: 'station.waitingBody',
  checking: 'station.checkingBody',
  none: 'station.noneBody',
};

/** The app's one source/mode readout. Says Live only while samples arrive. Opens the instrument details. */
export function StationStatus() {
  const t = useT(shellMessages);
  const { formatQuantity } = useLocale();
  const link = useStation((s) => s.link);
  // Live only while readings arrive: a bare bridge socket with no samples reads "Waiting for data".
  const streaming = useSourceStatus({ probe: false }).live;
  const latest = useStation((s) => s.latest);
  const refresh = useStation((s) => s.refresh);
  const reported = useReportedSource();
  const mode = stationMode({ link, streaming }, reported);
  const [open, setOpen] = useState(false);
  const found = link === 'bridge' || link === 'feed';

  return (
    <>
      <button
        type="button"
        className="shell-chip"
        data-mode={mode}
        aria-haspopup="dialog"
        aria-label={t('station.open', { status: t(LONG[mode]) })}
        onClick={() => setOpen(true)}
      >
        <StatusLine mode={mode} size="sm" announce={false} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t(mode === 'rehearsal' ? 'station.noneLong' : LONG[mode])} desktop="dialog" size="sm">
        <div className="shell-station">
          <p>{t(BODY[mode])}</p>
          {found && (
            <p className="shell-station__via">
              {t('station.via')} {t(link === 'bridge' ? 'station.viaBridge' : 'station.viaFeed')}
            </p>
          )}
          {mode === 'live' && latest && (
            <p className="shell-station__reading">
              <span>{t('station.latest')}</span>
              <span className="tnum">{latest.value === null ? t('station.noTarget') : formatQuantity(latest.value, latest.unit)}</span>
            </p>
          )}
          {(mode === 'rehearsal' || mode === 'none' || mode === 'checking') && <NeedList />}
          {!found && (
            <div>
              <Button variant="secondary" onClick={() => void refresh()} disabled={link === 'probing'}>
                {t('station.checkAgain')}
              </Button>
            </div>
          )}
        </div>
      </Sheet>
    </>
  );
}

/** Hardware needed for a measured run. Shared by Home and the instrument details. */
export function NeedList() {
  const t = useT(shellMessages);
  return (
    <div className="shell-need">
      <h3 className="shell-need__title">{t('need.title')}</h3>
      <ul className="shell-need__list">
        <li>{t('need.board')}</li>
        <li>{t('need.cable')}</li>
        <li>{t('need.browser')}</li>
      </ul>
    </div>
  );
}

const THEME_ICON: Record<Theme, JSX.Element> = {
  light: <Sun size={18} />,
  dark: <Moon size={18} />,
  contrast: <Contrast size={18} />,
};

const THEME_KEY: Record<Theme, Key> = { light: 'theme.light', dark: 'theme.dark', contrast: 'theme.contrast' };

/** Cycles Light, Dark, High contrast. */
export function ThemeToggle() {
  const t = useT(shellMessages);
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] ?? 'light';
  return (
    <IconButton
      label={t('theme.label', { current: t(THEME_KEY[theme]), next: t(THEME_KEY[next]) })}
      icon={THEME_ICON[theme]}
      onClick={() => setTheme(next)}
    />
  );
}
