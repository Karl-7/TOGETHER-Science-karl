import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, CircleDashed, Contrast, Loader, Moon, Presentation, Radio, Sun } from 'lucide-react';
import { IconButton, Tooltip } from '../design';
import { LocaleSwitch, useT, type MessageKey } from '../i18n';
import { THEMES, usePresentation, useStation, useTheme, type Theme } from '../state';
import { shellMessages } from './messages';

type Key = MessageKey<typeof shellMessages>;

const NAV: { to: string; label: Key }[] = [
  { to: '/lab', label: 'nav.lab' },
  { to: '/studio', label: 'nav.studio' },
  { to: '/library', label: 'nav.library' },
  { to: '/classroom', label: 'nav.classroom' },
  { to: '/kits', label: 'nav.kits' },
];

const MORE: { to: string; label: Key }[] = [
  { to: '/atlas', label: 'nav.atlas' },
  { to: '/compare', label: 'nav.compare' },
  { to: '/sandbox', label: 'nav.sandbox' },
  { to: '/evidence', label: 'nav.evidence' },
];

export function Wordmark() {
  const t = useT(shellMessages);
  return (
    <Link to="/" className="shell-wordmark" aria-label={t('frame.home')}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="10" cy="10" r="3" fill="var(--signal)" />
      </svg>
      <span>
        <b>TOGETHER</b> Science
      </span>
    </Link>
  );
}

export function TopBar() {
  const t = useT(shellMessages);
  return (
    <header className="shell-bar">
      <div className="shell-bar__inner">
        <Wordmark />
        <nav className="shell-nav" aria-label={t('nav.main')}>
          <ul>
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink to={n.to} className="shell-nav__link">
                  {t(n.label)}
                </NavLink>
              </li>
            ))}
            <li>
              <MoreMenu />
            </li>
          </ul>
        </nav>
        <div className="shell-bar__tools">
          <StationChip />
          <LocaleSwitch />
          <ThemeToggle />
          <IconButton
            className="shell-present-btn"
            label={t('tools.present')}
            icon={<Presentation size={18} />}
            onClick={() => usePresentation.getState().setPresent(true)}
          />
        </div>
      </div>
    </header>
  );
}

/**
 * Secondary spaces behind one disclosure button. The list is portalled to <body> so the phone nav row
 * (which scrolls sideways) cannot clip it. When one of its spaces is open, the button shows that space's name.
 */
function MoreMenu() {
  const t = useT(shellMessages);
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLUListElement>(null);
  const id = useId();
  const active = MORE.find((m) => pathname === m.to || pathname.startsWith(`${m.to}/`));

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const width = 200;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    setPos({ top: r.bottom + 6, left });
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  useLayoutEffect(() => {
    if (!open) return;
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
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="shell-nav__link shell-nav__more"
        aria-expanded={open}
        aria-controls={id}
        data-active={active ? '' : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {active ? t(active.label) : t('nav.more')}
        <ChevronDown size={14} aria-hidden="true" className="shell-nav__chev" />
      </button>
      {open &&
        pos &&
        createPortal(
          <ul
            ref={panel}
            id={id}
            className="shell-more"
            style={{ top: pos.top, left: pos.left }}
            aria-label={t('nav.more')}
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (next && !panel.current?.contains(next) && !btn.current?.contains(next)) setOpen(false);
            }}
          >
            {MORE.map((m) => (
              <li key={m.to}>
                <NavLink to={m.to} className="shell-more__link">
                  {t(m.label)}
                </NavLink>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  );
}

/** Station status. Click to check again; hover or focus for detail. */
export function StationChip() {
  const t = useT(shellMessages);
  const link = useStation((s) => s.link);
  const detail = useStation((s) => s.detail);
  const readable = useStation((s) => s.readable);
  const refresh = useStation((s) => s.refresh);

  const connected = link === 'bridge' || link === 'feed';
  const long = t(link === 'probing' ? 'station.probingLong' : connected ? 'station.connectedLong' : 'station.rehearsalLong');
  const short = t(link === 'probing' ? 'station.probing' : connected ? 'station.connected' : 'station.rehearsal');
  const icon = link === 'probing' ? <Loader size={14} /> : connected ? <Radio size={14} /> : <CircleDashed size={14} />;
  const withDetail = (s: string) => (detail ? `${s}: ${detail}` : s);
  const tip =
    link === 'bridge'
      ? withDetail(t('station.viaBridge'))
      : link === 'feed'
        ? readable
          ? withDetail(t('station.viaFeed'))
          : t('station.feedFound')
        : link === 'offline'
          ? t('station.offlineTip')
          : t('station.probingTip');

  return (
    <Tooltip content={tip} side="bottom">
      <button
        type="button"
        className="shell-chip"
        data-link={link}
        onClick={() => void refresh()}
        aria-label={t('station.checkAgain', { status: long })}
      >
        <span className="shell-chip__icon" aria-hidden="true">{icon}</span>
        <span aria-hidden="true">{short}</span>
      </button>
    </Tooltip>
  );
}

const THEME_ICON: Record<Theme, JSX.Element> = {
  light: <Sun size={18} />,
  dark: <Moon size={18} />,
  contrast: <Contrast size={18} />,
};

const THEME_KEY: Record<Theme, Key> = { light: 'theme.light', dark: 'theme.dark', contrast: 'theme.contrast' };

/** Cycles Light → Dark → High contrast. */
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
