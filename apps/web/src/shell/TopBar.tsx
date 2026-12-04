import { Link, NavLink } from 'react-router-dom';
import { CircleDashed, Contrast, Loader, Moon, Presentation, Radio, Sun } from 'lucide-react';
import { IconButton, Tooltip } from '../design';
import { THEME_LABEL, THEMES, usePresentation, useStation, useTheme, type Theme } from '../state';

const NAV = [
  { to: '/lab', label: 'Lab' },
  { to: '/studio', label: 'Studio' },
  { to: '/library', label: 'Library' },
  { to: '/classroom', label: 'Classroom' },
  { to: '/kits', label: 'Kits' },
];

export function Wordmark() {
  return (
    <Link to="/" className="shell-wordmark" aria-label="TOGETHER Science, home">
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
  return (
    <header className="shell-bar">
      <div className="shell-bar__inner">
        <Wordmark />
        <nav className="shell-nav" aria-label="Main">
          <ul>
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink to={n.to} className="shell-nav__link">
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="shell-bar__tools">
          <StationChip />
          <ThemeToggle />
          <IconButton
            className="shell-present-btn"
            label="Presentation mode (P)"
            icon={<Presentation size={18} />}
            onClick={() => usePresentation.getState().setPresent(true)}
          />
        </div>
      </div>
    </header>
  );
}

/** Station status. Click to check again; hover or focus for detail. */
export function StationChip() {
  const link = useStation((s) => s.link);
  const detail = useStation((s) => s.detail);
  const readable = useStation((s) => s.readable);
  const refresh = useStation((s) => s.refresh);

  const connected = link === 'bridge' || link === 'feed';
  const long = link === 'probing' ? 'Checking for instrument' : connected ? 'Instrument connected' : 'Rehearsal mode';
  const short = link === 'probing' ? 'Checking' : connected ? 'Connected' : 'Rehearsal';
  const icon = link === 'probing' ? <Loader size={14} /> : connected ? <Radio size={14} /> : <CircleDashed size={14} />;
  const tip =
    link === 'bridge'
      ? `Via the local bridge${detail ? `: ${detail}` : ''}`
      : link === 'feed'
        ? readable
          ? `Via the local sensor feed${detail ? `: ${detail}` : ''}`
          : 'Local sensor feed found'
        : link === 'offline'
          ? 'Rehearsal uses labelled sample data. Click to check again.'
          : 'Looking for a local instrument';

  return (
    <Tooltip content={tip} side="bottom">
      <button
        type="button"
        className="shell-chip"
        data-link={link}
        onClick={() => void refresh()}
        aria-label={`${long}. Check again`}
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

/** Cycles Light → Dark → High contrast. */
export function ThemeToggle() {
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] ?? 'light';
  return (
    <IconButton
      label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[next]}`}
      icon={THEME_ICON[theme]}
      onClick={() => setTheme(next)}
    />
  );
}
