import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { cx } from './cx';
import { IconButton } from './Button';
import { useT } from '../i18n';
import { designMessages } from './messages';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Optional one-line description under the title. */
  description?: ReactNode;
  children?: ReactNode;
  /** Action row, e.g. a quiet Cancel and one primary Button. */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Modal dialog on the native <dialog> element: focus is trapped, Escape closes,
 * focus returns to the opener. Use only when the user must decide before continuing.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md', className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const td = useT(designMessages);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={cx('ts-dialog', `ts-dialog--${size}`, className)}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // Click on the backdrop (the dialog element itself, outside the panel) closes.
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="ts-dialog__panel">
        <header className="ts-dialog__head">
          <div>
            <h2 id={titleId} className="ts-dialog__title">{title}</h2>
            {description && <p id={descId} className="ts-dialog__desc">{description}</p>}
          </div>
          <IconButton label={td('close')} icon={<X size={18} />} size="sm" onClick={onClose} />
        </header>
        {children && <div className="ts-dialog__body">{children}</div>}
        {footer && <footer className="ts-dialog__foot">{footer}</footer>}
      </div>
    </dialog>
  );
}

export interface TooltipProps {
  /** Short supplementary text. Never put essential information only in a tooltip. */
  content: ReactNode;
  /** A single focusable element. */
  children: ReactElement;
  side?: 'top' | 'bottom';
}

/** Shows on hover and keyboard focus; Escape dismisses. Linked via aria-describedby. */
export function Tooltip({ content, children, side = 'top' }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const child = isValidElement<Record<string, unknown>>(children)
    ? cloneElement(children, { 'aria-describedby': id })
    : children;

  return (
    <span
      className="ts-tip-anchor"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {child}
      <span id={id} role="tooltip" className={cx('ts-tip', `ts-tip--${side}`)} data-open={open || undefined}>
        {content}
      </span>
    </span>
  );
}
