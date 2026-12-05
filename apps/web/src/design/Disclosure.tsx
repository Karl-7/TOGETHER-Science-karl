import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cx } from './cx';

export interface DisclosureProps {
  /** The always-visible line. Say what is inside ("Measurement details"), not "More". */
  summary: ReactNode;
  children: ReactNode;
  /** Uncontrolled initial state. */
  defaultOpen?: boolean;
  /** Controlled state (pair with onOpenChange). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Optional trailing text on the summary row, e.g. a count. */
  meta?: ReactNode;
  className?: string;
}

/**
 * Genuinely optional detail, kept next to the thing it describes (native <details>/<summary>:
 * keyboard and screen reader support for free). Never hide a required action or a source label in one.
 */
export function Disclosure({ summary, children, defaultOpen, open, onOpenChange, meta, className }: DisclosureProps) {
  const [inner, setInner] = useState(!!defaultOpen);
  const isOpen = open ?? inner;
  return (
    <details
      className={cx('ts-disclosure', className)}
      open={isOpen}
      onToggle={(e) => {
        const next = (e.currentTarget as HTMLDetailsElement).open;
        if (next === isOpen) return;
        if (open === undefined) setInner(next);
        onOpenChange?.(next);
      }}
    >
      <summary className="ts-disclosure__summary">
        <ChevronRight size={16} aria-hidden="true" className="ts-disclosure__chev" />
        <span className="ts-disclosure__label">{summary}</span>
        {meta && <span className="ts-disclosure__meta">{meta}</span>}
      </summary>
      <div className="ts-disclosure__body">{children}</div>
    </details>
  );
}
