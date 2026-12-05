// Ctrl/Cmd+K: jump to any page, starter-pack experiment or featured lab, or switch theme, from the keyboard.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, FlaskConical, Moon, PackageOpen, PlusCircle, Presentation, Search, Sun } from 'lucide-react';
import { Kbd, withViewTransition } from '../design';
import { defineDictionary, useT } from '../i18n';
import { usePresentation, useTheme } from '../state';
import { EXPERIENCES, COURSES } from '../experiences/registry';
import { FEATURED_LABS } from '../creator/featured';
import { shellMessages } from './messages';

const paletteMessages = defineDictionary(
  {
    title: 'Go to',
    placeholder: 'Search pages, experiments and labs',
    pages: 'Pages',
    experiments: 'Starter pack',
    labs: 'Labs',
    actions: 'Actions',
    empty: 'Nothing matches',
    themeDark: 'Switch to dark theme',
    themeLight: 'Switch to light theme',
    present: 'Presentation mode',
  },
  {
    title: 'Gå till',
    placeholder: 'Sök sidor, experiment och labb',
    pages: 'Sidor',
    experiments: 'Startpaket',
    labs: 'Labb',
    actions: 'Åtgärder',
    empty: 'Inget matchar',
    themeDark: 'Byt till mörkt tema',
    themeLight: 'Byt till ljust tema',
    present: 'Presentationsläge',
  },
);

interface Item {
  id: string;
  group: string;
  label: string;
  detail?: string;
  icon: ReactNode;
  run: () => void;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT(paletteMessages);
  const ts = useT(shellMessages);
  const navigate = useNavigate();
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const titleId = useId();

  const items = useMemo<Item[]>(() => {
    const go = (to: string) => () => withViewTransition(() => navigate(to));
    const course = (id: string) => COURSES.find((c) => c.id === id)?.title;
    return [
      { id: 'p-home', group: t('pages'), label: ts('nav.courses'), icon: <PackageOpen size={16} />, run: go('/') },
      { id: 'p-labs', group: t('pages'), label: ts('nav.community'), icon: <FlaskConical size={16} />, run: go('/community') },
      { id: 'p-create', group: t('pages'), label: ts('nav.create'), icon: <PlusCircle size={16} />, run: go('/create') },
      ...EXPERIENCES.map<Item>((e) => ({
        id: `e-${e.id}`,
        group: t('experiments'),
        label: e.title,
        detail: course(e.course),
        icon: <ArrowRight size={16} />,
        run: go(`/play/${e.id}`),
      })),
      ...FEATURED_LABS.map<Item>((l) => ({
        id: `l-${l.id}`,
        group: t('labs'),
        label: l.title,
        icon: <ArrowRight size={16} />,
        run: go(`/lab/${encodeURIComponent(l.id)}`),
      })),
      theme === 'dark'
        ? { id: 'a-theme', group: t('actions'), label: t('themeLight'), icon: <Sun size={16} />, run: () => setTheme('light') }
        : { id: 'a-theme', group: t('actions'), label: t('themeDark'), icon: <Moon size={16} />, run: () => setTheme('dark') },
      { id: 'a-present', group: t('actions'), label: t('present'), icon: <Presentation size={16} />, run: () => usePresentation.getState().setPresent(true) },
    ];
  }, [t, ts, navigate, theme, setTheme]);

  const shown = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return items;
    return items.filter((i) => fold(`${i.label} ${i.detail ?? ''} ${i.group}`).includes(q));
  }, [items, query]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      setQuery('');
      setActive(0);
      el.showModal();
      inputRef.current?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function choose(item: Item | undefined) {
    if (!item) return;
    onClose();
    item.run();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (shown.length ? (a + 1) % shown.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (shown.length ? (a - 1 + shown.length) % shown.length : 0));
    } else if (e.key === 'Home' && e.ctrlKey) {
      setActive(0);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(shown[active]);
    }
  }

  let lastGroup = '';
  return (
    <dialog
      ref={ref}
      className="palette"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="palette__panel">
        <h2 id={titleId} className="sr-only">{t('title')}</h2>
        <div className="palette__search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            className="palette__input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={shown[active] ? `${listId}-${shown[active].id}` : undefined}
            aria-autocomplete="list"
            placeholder={t('placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            autoComplete="off"
            spellCheck={false}
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul ref={listRef} id={listId} role="listbox" aria-label={t('title')} className="palette__list">
          {shown.length === 0 && <li className="palette__empty" role="presentation">{t('empty')}</li>}
          {shown.map((item, i) => {
            const head = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <li key={item.id} role="presentation">
                {head && <div className="palette__group" aria-hidden="true">{head}</div>}
                <div
                  id={`${listId}-${item.id}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  className="palette__item"
                  onMouseMove={() => i !== active && setActive(i)}
                  onClick={() => choose(item)}
                >
                  <span className="palette__icon" aria-hidden="true">{item.icon}</span>
                  <span className="palette__label">{item.label}</span>
                  {item.detail && <span className="palette__detail">{item.detail}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
