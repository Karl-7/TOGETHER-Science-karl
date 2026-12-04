// Small form controls shared by the block editors.
import { useEffect, useState, type ReactNode } from 'react';

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={wide ? 'st-field st-wide' : 'st-field'}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Text({ value, onChange, placeholder, area }: { value: string | undefined; onChange: (v: string) => void; placeholder?: string; area?: boolean }) {
  return area ? (
    <textarea value={value ?? ''} placeholder={placeholder} rows={2} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <input value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  );
}

/** Number input that tolerates an empty field (undefined) while typing. */
export function Num({ value, onChange, min, step }: { value: number | undefined; onChange: (v: number | undefined) => void; min?: number; step?: number }) {
  return (
    <input
      type="number"
      value={value ?? ''}
      min={min}
      step={step ?? 'any'}
      onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
    />
  );
}

export function Select<T extends string>({ value, options, onChange, labels }: { value: T | undefined; options: readonly T[]; onChange: (v: T) => void; labels?: Partial<Record<T, string>> }) {
  const opts = value !== undefined && !options.includes(value) ? [value, ...options] : options;
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value as T)}>
      {value === undefined && <option value="">Choose…</option>}
      {opts.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o}
        </option>
      ))}
    </select>
  );
}

/** Comma-separated list editor that keeps the raw text until the field loses focus. */
export function CsvList<T extends string | number>({ value, onChange, numeric, placeholder }: { value: T[] | undefined; onChange: (v: T[] | undefined) => void; numeric?: boolean; placeholder?: string }) {
  const [text, setText] = useState((value ?? []).join(', '));
  useEffect(() => setText((value ?? []).join(', ')), [value]);
  return (
    <input
      value={text}
      placeholder={placeholder ?? (numeric ? 'e.g. 10, 20, 30' : 'comma-separated')}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const parts = text.split(numeric ? /[,;\s]+/ : /,/).map((x) => x.trim()).filter(Boolean);
        const out = (numeric ? parts.map(Number).filter((n) => Number.isFinite(n)) : parts) as T[];
        onChange(out.length ? out : undefined);
      }}
    />
  );
}

export const CsvNumbers = ({ value, onChange }: { value: number[] | undefined; onChange: (v: number[] | undefined) => void }) => (
  <CsvList<number> numeric value={value} onChange={onChange} />
);

export function StringList({ items, onChange, placeholder, addLabel }: { items: string[]; onChange: (v: string[]) => void; placeholder?: string; addLabel: string }) {
  return (
    <div className="st-list">
      {items.map((s, i) => (
        <div className="st-row" key={i}>
          <input value={s} placeholder={placeholder} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
          <RemoveButton onClick={() => onChange(items.filter((_, j) => j !== i))} what={s || 'item'} />
        </div>
      ))}
      <button type="button" className="st-add" onClick={() => onChange([...items, ''])}>
        + {addLabel}
      </button>
    </div>
  );
}

export function RemoveButton({ onClick, what }: { onClick: () => void; what: string }) {
  return (
    <button type="button" className="st-x" onClick={onClick} aria-label={`Remove ${what}`} title="Remove">
      ×
    </button>
  );
}
