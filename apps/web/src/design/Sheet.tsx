import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { cx } from './cx';
import { IconButton } from './Button';
import { useCompact } from './media';
import { useT } from '../i18n';
import { designMessages } from './messages';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Visible title; also the accessible name. */
  title: string;
  /** Optional one-line description under the title. */
  description?: ReactNode;
  children?: ReactNode;
  /** Sticky action row at the bottom (e.g. one primary Button). Stays above the home indicator. */
  footer?: ReactNode;
  /** Above 700px: a panel docked to the right edge (`side`, default) or a centred dialog (`dialog`). */
  desktop?: 'side' | 'dialog';
  /** Width above 700px. */
  size?: 'sm' | 'md' | 'lg';
  /** Element to focus when the sheet opens (defaults to the first focusable control in the body). */
  initialFocus?: RefObject<HTMLElement>;
  /** Accessible name for the close button (defaults to the translated "Close"). */
  closeLabel?: string;
  className?: string;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Contextual panel for optional detail, filters, inspectors and settings.
 * At <=700px it is a bottom sheet (full width, safe-area aware, max 92% of the dynamic viewport);
 * above, a side panel or dialog. Built on the native modal <dialog>: focus is trapped and the page is inert,
 * Escape closes, the browser/phone Back gesture closes (at <=700px), and focus returns to the opener.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  desktop = 'side',
  size = 'md',
  initialFocus,
  closeLabel,
  className,
}: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const compact = useCompact();
  const td = useT(designMessages);
  const titleId = useId();
  const descId = useId();
  const historyId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Open/close the native dialog and restore focus to whatever opened it.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.showModal();
      const target = initialFocus?.current ?? bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? null;
      (target ?? el.querySelector<HTMLElement>('.ts-sheet__close'))?.focus();
    }
    if (!open && el.open) {
      el.close();
      const back = opener.current;
      opener.current = null;
      if (back && document.contains(back)) back.focus();
    }
  }, [open, initialFocus]);

  // Unmounting while open (e.g. route change): close the dialog so the page is not left inert.
  useEffect(() => () => ref.current?.close(), []);

  // Phones: Back closes the sheet instead of leaving the page. A marker entry is pushed on open
  // (keeping the router's own state fields) and removed again when the sheet closes by other means.
  useEffect(() => {
    if (!open || !compact || typeof window === 'undefined') return;
    const marker = `ts-sheet:${historyId}`;
    const base = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.pushState({ ...base, tsSheet: marker }, '');
    const onPop = () => {
      if ((window.history.state as Record<string, unknown> | null)?.tsSheet !== marker) onCloseRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if ((window.history.state as Record<string, unknown> | null)?.tsSheet === marker) window.history.back();
    };
  }, [open, compact, historyId]);

  return (
    <dialog
      ref={ref}
      className={cx('ts-sheet', compact ? 'ts-sheet--bottom' : `ts-sheet--${desktop}`, `ts-sheet--${size}`, className)}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="ts-sheet__panel">
        {compact && <span className="ts-sheet__grip" aria-hidden="true" />}
        <header className="ts-sheet__head">
          <div className="ts-sheet__titles">
            <h2 id={titleId} className="ts-sheet__title">{title}</h2>
            {description && <p id={descId} className="ts-sheet__desc">{description}</p>}
          </div>
          <IconButton className="ts-sheet__close" label={closeLabel ?? td('close')} icon={<X size={18} />} onClick={onClose} />
        </header>
        <div ref={bodyRef} className="ts-sheet__body">{children}</div>
        {footer && <footer className="ts-sheet__foot">{footer}</footer>}
      </div>
    </dialog>
  );
}
