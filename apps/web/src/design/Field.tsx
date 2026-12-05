import {
  cloneElement,
  forwardRef,
  isValidElement,
  useId,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { AlertCircle } from 'lucide-react';
import { cx } from './cx';
import { useT } from '../i18n';
import { designMessages } from './messages';

/** Props a Field hands to its control so label, hint and error are announced together. */
export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  'aria-required'?: true;
}

export interface FieldProps {
  /** Visible label. Always present: a placeholder is never a label. */
  label: ReactNode;
  /** Short help shown under the control (units, format, an example). */
  hint?: ReactNode;
  /** Error text. When set, the control is marked invalid and the text is announced. */
  error?: ReactNode;
  /** Shows "(optional)" after the label when false; marks the control aria-required when true. */
  required?: boolean;
  /** Text appended to the label for optional fields (defaults to the translated "optional"). */
  optionalLabel?: string;
  /** Unit or suffix shown right of the control, e.g. "m". */
  unit?: ReactNode;
  /** Visually hide the label (it stays the accessible name). Use only when the context labels the control. */
  hideLabel?: boolean;
  /** Fixed id for the control; generated otherwise. */
  id?: string;
  className?: string;
  /** One control element (Input, TextArea, Select, a native control) or a render function receiving its props. */
  children: ReactElement | ((props: FieldControlProps) => ReactNode);
}

/**
 * Label + control + hint + error, wired with ids. Example:
 * `<Field label="Pendulum length" unit="m" hint="Pivot to centre of bob"><Input inputMode="decimal" /></Field>`
 */
export function Field({ label, hint, error, required, optionalLabel, unit, hideLabel, id, className, children }: FieldProps) {
  const auto = useId();
  const td = useT(designMessages);
  const controlId = id ?? `f${auto}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  const control: FieldControlProps = {
    id: controlId,
    ...(describedBy && { 'aria-describedby': describedBy }),
    ...(error ? { 'aria-invalid': true as const } : {}),
    ...(required ? { 'aria-required': true as const } : {}),
  };
  const rendered =
    typeof children === 'function'
      ? children(control)
      : isValidElement<Record<string, unknown>>(children)
        ? cloneElement(children, control as unknown as Record<string, unknown>)
        : children;

  return (
    <div className={cx('ts-field', error ? 'ts-field--invalid' : undefined, className)}>
      <label htmlFor={controlId} className={cx('ts-field__label', hideLabel && 'sr-only')}>
        {label}
        {required === false && <span className="ts-field__optional"> ({optionalLabel ?? td('optional')})</span>}
      </label>
      <div className="ts-field__row">
        {rendered}
        {unit && <span className="ts-field__unit" aria-hidden="true">{unit}</span>}
      </div>
      {error && (
        <p id={errorId} className="ts-field__error">
          <AlertCircle size={14} aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {hint && <p id={hintId} className="ts-field__hint">{hint}</p>}
    </div>
  );
}

/** Text input in the shared style. Numbers: pass `inputMode="decimal"`; the value is shown in tabular figures. */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx('ts-input', className)} {...rest} />;
});

/** Multi-line text in the shared style. */
export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea(
  { className, ...rest },
  ref,
) {
  return <textarea ref={ref} className={cx('ts-input', 'ts-input--area', className)} {...rest} />;
});

/** Native select in the shared style. Use for many options; use Segmented for two or three. */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} className={cx('ts-input', 'ts-input--select', className)} {...rest}>
      {children}
    </select>
  );
});
