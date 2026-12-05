import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

export interface ToolbarProps extends HTMLAttributes<HTMLDivElement> {
  /** Accessible name of the group, e.g. "Recording". */
  label: string;
  /** `between` pushes the last group to the far edge. */
  justify?: 'start' | 'end' | 'between';
  /** Wrap onto a second line instead of overflowing on narrow screens (default true). */
  wrap?: boolean;
}

/**
 * A row of controls that act on the same object (labelled group). Split related controls into
 * <ToolbarGroup>s; groups are separated by space, not boxes. Keep it next to the object it controls.
 */
export function Toolbar({ label, justify = 'start', wrap = true, className, children, ...rest }: ToolbarProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cx('ts-toolbar', `ts-toolbar--${justify}`, !wrap && 'ts-toolbar--nowrap', className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/** A cluster of related controls inside a Toolbar. Give it a label when the cluster is not self-explanatory. */
export function ToolbarGroup({ label, className, children, ...rest }: HTMLAttributes<HTMLDivElement> & { label?: string }) {
  return (
    <div role={label ? 'group' : undefined} aria-label={label} className={cx('ts-toolbar__group', className)} {...rest}>
      {children}
    </div>
  );
}

/** Text for screen readers only (status words, table captions, icon meanings). Never use it to hide clutter. */
export function VisuallyHidden({ as: As = 'span', children, ...rest }: { as?: ElementType; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <As className="sr-only" {...rest}>
      {children}
    </As>
  );
}
