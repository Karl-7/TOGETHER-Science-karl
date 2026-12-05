import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { cx } from './cx';

/**
 * primary: solid ink, the single main action on a view. secondary: hairline outline. quiet: no chrome until
 * hover (toolbars). tertiary: a text link with a trailing arrow (pass `iconEnd={null}` to drop the arrow).
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'tertiary';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Icon element shown before the label (decorative; the label carries the meaning). */
  icon?: ReactNode;
  /** Icon element shown after the label. */
  iconEnd?: ReactNode;
}

export type ButtonProps = CommonProps & ButtonHTMLAttributes<HTMLButtonElement>;

function classes(variant: ButtonVariant, size: ButtonSize, extra?: string) {
  return cx('ts-btn', `ts-btn--${variant}`, `ts-btn--${size}`, extra);
}

/** Tertiary buttons read as links: they end in an arrow unless the caller passes its own end icon (or null). */
function endIcon(variant: ButtonVariant, iconEnd: ReactNode | undefined): ReactNode {
  if (iconEnd !== undefined) return iconEnd;
  return variant === 'tertiary' ? <ArrowRight size={16} /> : null;
}

/** Text button. `primary` is the single main action on a view; use it once per screen. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, iconEnd, className, children, type = 'button', ...rest },
  ref,
) {
  const end = endIcon(variant, iconEnd);
  return (
    <button ref={ref} type={type} className={classes(variant, size, className)} {...rest}>
      {icon && <span className="ts-btn__icon" aria-hidden="true">{icon}</span>}
      {children}
      {end && <span className="ts-btn__icon" aria-hidden="true">{end}</span>}
    </button>
  );
});

export type ButtonLinkProps = CommonProps & LinkProps;

/** A router link styled as a button, for navigation actions. */
export const ButtonLink = forwardRef<HTMLAnchorElement, ButtonLinkProps>(function ButtonLink(
  { variant = 'secondary', size = 'md', icon, iconEnd, className, children, ...rest },
  ref,
) {
  const end = endIcon(variant, iconEnd);
  return (
    <Link ref={ref} className={classes(variant, size, className)} {...rest}>
      {icon && <span className="ts-btn__icon" aria-hidden="true">{icon}</span>}
      {children}
      {end && <span className="ts-btn__icon" aria-hidden="true">{end}</span>}
    </Link>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required accessible name; also shown as the native tooltip. */
  label: string;
  icon: ReactNode;
  size?: ButtonSize;
  /** For toggle buttons. */
  pressed?: boolean;
}

/** Square icon-only button. Always has an accessible label. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, size = 'md', pressed, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={cx('ts-iconbtn', `ts-iconbtn--${size}`, className)}
      {...rest}
    >
      <span aria-hidden="true">{icon}</span>
    </button>
  );
});
