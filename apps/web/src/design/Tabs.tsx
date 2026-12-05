import { useRef, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from './cx';

export interface TabItem<V extends string> {
  value: V;
  label: string;
  icon?: ReactNode;
  /** Short trailing text, e.g. a count. */
  badge?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<V extends string> {
  /** Stable id prefix; tab and panel ids derive from it (`${id}-tab-${value}` / `${id}-panel-${value}`). */
  id: string;
  /** Accessible name of the tab list, e.g. "View". */
  label: string;
  tabs: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  size?: 'sm' | 'md';
  /** Fill the available width with equal tabs (phone view switch). */
  stretch?: boolean;
  className?: string;
}

/** Ids shared by Tabs and TabPanel. */
export const tabId = (id: string, value: string) => `${id}-tab-${value}`;
export const panelId = (id: string, value: string) => `${id}-panel-${value}`;

/**
 * View switch with the Segmented look and real tab semantics (tablist/tab/tabpanel, arrow keys, Home/End,
 * automatic activation). Pair each view with a <TabPanel>. Example: Experiment / Graph / Result on a phone.
 */
export function Tabs<V extends string>({ id, label, tabs, value, onChange, size = 'md', stretch, className }: TabsProps<V>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = tabs.filter((t) => !t.disabled);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(e.key) || enabled.length === 0) return;
    e.preventDefault();
    const current = enabled.findIndex((t) => t.value === value);
    let next = current;
    if (e.key === 'ArrowRight') next = (current + 1) % enabled.length;
    if (e.key === 'ArrowLeft') next = (current - 1 + enabled.length) % enabled.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = enabled.length - 1;
    const target = enabled[next];
    if (!target) return;
    onChange(target.value);
    refs.current[tabs.indexOf(target)]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cx('ts-seg', `ts-seg--${size}`, 'ts-tabs', stretch && 'ts-tabs--stretch', className)}
      onKeyDown={onKeyDown}
    >
      {tabs.map((t, i) => {
        const selected = t.value === value;
        return (
          <button
            key={t.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={tabId(id, t.value)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId(id, t.value)}
            tabIndex={selected ? 0 : -1}
            disabled={t.disabled}
            className="ts-seg__item ts-tabs__tab"
            onClick={() => onChange(t.value)}
          >
            {t.icon && <span className="ts-seg__icon" aria-hidden="true">{t.icon}</span>}
            <span>{t.label}</span>
            {t.badge !== undefined && <span className="ts-tabs__badge tnum">{t.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps extends HTMLAttributes<HTMLDivElement> {
  /** The same id given to <Tabs>. */
  tabs: string;
  value: string;
  /** Whether this panel's tab is selected. Inactive panels stay mounted but hidden (keeps scene/plot state). */
  active: boolean;
  /** Unmount when inactive instead of hiding. */
  lazy?: boolean;
}

/** The content for one tab. */
export function TabPanel({ tabs, value, active, lazy, className, children, ...rest }: TabPanelProps) {
  if (lazy && !active) return null;
  return (
    <div
      role="tabpanel"
      id={panelId(tabs, value)}
      aria-labelledby={tabId(tabs, value)}
      hidden={!active}
      tabIndex={0}
      className={cx('ts-tabpanel', className)}
      {...rest}
    >
      {children}
    </div>
  );
}
