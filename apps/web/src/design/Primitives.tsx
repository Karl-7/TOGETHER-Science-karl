import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article' | 'li';
  /** `flat` drops the border for nesting inside another surface. */
  tone?: 'default' | 'subtle' | 'flat';
  padding?: 'sm' | 'md' | 'lg';
}

/** A bordered surface. Use sparingly: whitespace groups better than boxes. */
export function Card({ as: As = 'div', tone = 'default', padding = 'md', className, ...rest }: CardProps) {
  return <As className={cx('ts-card', `ts-card--${tone}`, `ts-card--pad-${padding}`, className)} {...rest} />;
}

export type TagTone = 'neutral' | 'signal' | 'ok' | 'warn' | 'danger';

export interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: TagTone;
  icon?: ReactNode;
}

/** A small text label. Tone adds colour, but the text always carries the meaning. */
export function Tag({ tone = 'neutral', icon, className, children, ...rest }: TagProps) {
  return (
    <span className={cx('ts-tag', `ts-tag--${tone}`, className)} {...rest}>
      {icon && <span className="ts-tag__icon" aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}

/** A keyboard key, e.g. <Kbd>P</Kbd>. */
export function Kbd({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <kbd className={cx('ts-kbd', className)} {...rest} />;
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  /** One short sentence: what is missing and what to do. */
  children?: ReactNode;
  /** Usually one Button or ButtonLink. */
  action?: ReactNode;
  className?: string;
}

/** What a view shows when there is nothing yet. Says why, and offers the next step. */
export function EmptyState({ icon, title, children, action, className }: EmptyStateProps) {
  return (
    <div className={cx('ts-empty', className)}>
      {icon && <div className="ts-empty__icon" aria-hidden="true">{icon}</div>}
      <h2 className="ts-empty__title">{title}</h2>
      {children && <p className="ts-empty__body">{children}</p>}
      {action && <div className="ts-empty__action">{action}</div>}
    </div>
  );
}
