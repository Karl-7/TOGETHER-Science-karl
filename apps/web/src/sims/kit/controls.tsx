// Small UI pieces shared by every lab: slider, big readout, simulation label, notice prompt, hint pill.
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { fmt } from './draw';

/* ---------- Slider ---------- */
export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  digits?: number;
  /** Custom value text (overrides digits). */
  format?(v: number): string;
  onChange(v: number): void;
  disabled?: boolean;
}

/** Big touch slider: label and live value on one line, a 44px tall track below. */
export function Slider({ label, value, min, max, step = 0.01, unit, digits = 2, format, onChange, disabled }: SliderProps) {
  const id = useId();
  const shown = format ? format(value) : fmt(value, digits);
  const fill = `${((value - min) / (max - min)) * 100}%`;
  return (
    <div className="sk-slider">
      <div className="sk-slider__head">
        <label className="sk-slider__label" htmlFor={id}>
          {label}
        </label>
        <output className="sk-slider__value" htmlFor={id} aria-hidden="true">
          {shown}
          {unit && <small>{unit}</small>}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={unit ? `${shown} ${unit}` : shown}
        style={{ '--sk-fill': fill } as CSSProperties}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
    </div>
  );
}

/* ---------- BigReadout ---------- */
export interface BigReadoutProps {
  label: string;
  value: number | null | undefined;
  unit?: string;
  digits?: number;
  tone?: 'ink' | 'signal' | 'warm' | 'muted';
  size?: 'lg' | 'md';
  /** Text instead of a number (e.g. "Faster"). */
  text?: string;
}

/** A large tabular number with its unit. Shows a dash when there is no value yet. */
export function BigReadout({ label, value, unit, digits = 2, tone = 'ink', size = 'lg', text }: BigReadoutProps) {
  const has = text != null || (value != null && Number.isFinite(value));
  return (
    <div className={`sk-readout sk-readout--${size}`} data-tone={tone}>
      <span className="sk-readout__label">{label}</span>
      <span className="sk-readout__value">
        {text ?? (has ? fmt(value as number, digits) : '–')}
        {unit && has && text == null && <span className="sk-readout__unit">{unit}</span>}
      </span>
    </div>
  );
}

/** Row of readouts that wraps on narrow screens. */
export function Readouts({ children }: { children: ReactNode }) {
  return <div className="sk-readouts">{children}</div>;
}

/* ---------- SimulationLabel ---------- */
/** The one calm provenance chip. "Simulation" for modelled data, "Real sensor" when a sensor feeds the lab. */
export function SimulationLabel({ real = false }: { real?: boolean }) {
  return (
    <span className="sk-simlabel" data-real={real}>
      {real ? 'Real sensor' : 'Simulation'}
    </span>
  );
}

/* ---------- Notice ---------- */
export interface NoticeOption {
  label: string;
  /** The answer the evidence supports. */
  right?: boolean;
}
export interface NoticeProps {
  question?: string;
  options: NoticeOption[];
  /** One sentence shown after any answer is tapped. */
  explanation: string;
}

/** "What do you notice?" with 2-3 tap answers. Any tap reveals the one-sentence explanation. */
export function Notice({ question = 'What do you notice?', options, explanation }: NoticeProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const revealed = picked !== null;
  return (
    <section className="sk-notice" aria-label={question}>
      <p className="sk-notice__q">{question}</p>
      <ul className="sk-notice__opts">
        {options.map((o, i) => (
          <li key={o.label}>
            <button
              type="button"
              className="sk-notice__opt"
              aria-pressed={picked === i}
              data-right={!!o.right}
              data-revealed={revealed}
              onClick={() => setPicked(i)}
            >
              {revealed && o.right && <CheckIcon />}
              {o.label}
            </button>
          </li>
        ))}
      </ul>
      <div aria-live="polite">{revealed && <p className="sk-notice__answer">{explanation}</p>}</div>
    </section>
  );
}

function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/* ---------- Stage hint ---------- */
/** A friendly pill over the apparatus ("Drag the ball"). Fades out when `show` turns false. */
export function StageHint({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div className="sk-hint" data-hidden={!show} aria-hidden={!show}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V10" />
        <path d="M12 9.5a1.5 1.5 0 0 1 3 0V11" />
        <path d="M15 10.5a1.5 1.5 0 0 1 3 0v3.5a6 6 0 0 1-6 6h-.6a6 6 0 0 1-4.6-2.2L4.6 15a1.5 1.5 0 0 1 2.3-1.9L9 15" />
      </svg>
      {children}
    </div>
  );
}

/* ---------- Buttons ---------- */
export interface LabButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  primary?: boolean;
  icon?: ReactNode;
}
/** Large pill button for lab actions (Release, Reset, Reveal). */
export function LabButton({ primary, icon, className, children, type = 'button', ...rest }: LabButtonProps) {
  return (
    <button type={type} className={`sk-btn${primary ? ' sk-btn--primary' : ''}${className ? ' ' + className : ''}`} {...rest}>
      {icon && <span aria-hidden="true" style={{ display: 'inline-flex' }}>{icon}</span>}
      {children}
    </button>
  );
}

export const Icons = {
  play: (
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
  ),
  pause: (
    <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>
  ),
  reset: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4v4.5h4.5" /></svg>
  ),
  eye: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
  ),
  clear: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" /></svg>
  ),
};
