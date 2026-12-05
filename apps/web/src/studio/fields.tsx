// Form controls shared by the section editors. Every control has a visible label and a manifest path
// (data-path), so a check can be shown beside it and "Go to field" can focus it.
import {
  cloneElement, createContext, forwardRef, isValidElement, useContext, useEffect, useId, useRef, useState,
  type ReactElement, type ReactNode,
} from 'react';
import { Plus, X } from 'lucide-react';
import type { CompilerDiagnostic, Remedy } from '@together/protocol';
import { Disclosure, Field as DsField, IconButton, Input, Select as DsSelect, TextArea } from '../design';
import { useT } from '../i18n';
import { studioMessages } from './messages';

// ------------------------------------------------------------------------------------------------
// Diagnostics placed at fields
// ------------------------------------------------------------------------------------------------

export interface PlacementCtx {
  /** Diagnostics (errors and warnings) keyed by the rendered path they are shown at. */
  placed: Map<string, CompilerDiagnostic[]>;
  /** Applies a remedy patch; returns an error message or undefined. */
  apply: (r: Remedy) => string | undefined;
}

export const Placement = createContext<PlacementCtx>({ placed: new Map(), apply: () => undefined });

/** Plain wording of one patch operation, for the confirm step. */
export function useDescribeOp() {
  const t = useT(studioMessages);
  return (op: NonNullable<Remedy['patch']>[number]): string => {
    const where = op.path.split('/').filter((x) => x && x !== '-' && !/^\d+$/.test(x)).join(' › ');
    const v = op.value as Record<string, unknown> | string | number | undefined;
    const value = v === undefined ? '' : typeof v === 'object' && v ? String(v.text ?? v.why ?? v.label ?? JSON.stringify(v)) : String(v);
    return op.op === 'remove' ? t('op.remove', { where }) : op.op === 'add' ? t('op.add', { where, value }) : t('op.set', { where, value });
  };
}

/** Remedies of one diagnostic: advice as text, patches as buttons with a confirm step. */
export function RemedyActions({ d, onApply }: { d: CompilerDiagnostic; onApply: (r: Remedy) => string | undefined }) {
  const t = useT(studioMessages);
  const describe = useDescribeOp();
  const [pending, setPending] = useState<Remedy | null>(null);
  const [error, setError] = useState<string>();
  const advice = d.remedies.filter((r) => !r.patch?.length);
  const fixes = d.remedies.filter((r) => r.patch?.length);
  return (
    <>
      {advice.map((r, i) => (
        <p key={i} className="st-hint">{r.label}</p>
      ))}
      {fixes.length > 0 && !pending && (
        <div className="st-remedies">
          {fixes.map((r, i) => (
            <button type="button" key={i} className="st-remedy" onClick={() => setPending(r)}>
              {r.label}
            </button>
          ))}
        </div>
      )}
      {pending && (
        <div className="st-confirm" role="group" aria-label={t('remedy.preview')}>
          <p className="st-hint">{t('remedy.preview')}</p>
          <ul>{pending.patch!.map((op, i) => <li key={i}>{describe(op)}</li>)}</ul>
          <div className="st-row">
            <button
              type="button"
              className="st-primary"
              onClick={() => {
                const e = onApply(pending);
                setError(e);
                if (!e) setPending(null);
              }}
            >
              {t('remedy.apply')}
            </button>
            <button type="button" onClick={() => setPending(null)}>{t('remedy.cancel')}</button>
          </div>
          {error && <p className="st-bad" role="alert">{error}</p>}
        </div>
      )}
    </>
  );
}

/** Errors and warnings shown at a field or row. */
export function Issues({ path, id }: { path: string; id?: string }) {
  const { placed, apply } = useContext(Placement);
  const t = useT(studioMessages);
  const list = placed.get(path);
  if (!list?.length) return null;
  return (
    <div className="st-issues" id={id}>
      {list.map((d, i) => (
        <div key={`${d.code}${i}`} className={`st-issue st-issue-${d.severity}`}>
          <p>
            <span className="st-issue-kind">{d.severity === 'error' ? t('issue.error') : t('issue.warning')}</span> {d.message}
          </p>
          <RemedyActions d={d} onApply={apply} />
        </div>
      ))}
    </div>
  );
}

function useHasError(path: string): boolean {
  const { placed } = useContext(Placement);
  return !!placed.get(path)?.some((d) => d.severity === 'error');
}

// ------------------------------------------------------------------------------------------------
// Field and controls
// ------------------------------------------------------------------------------------------------

export function Field({ path, label, hint, unit, wide, children }: {
  path: string;
  label: string;
  hint?: ReactNode;
  unit?: ReactNode;
  wide?: boolean;
  children: ReactElement;
}) {
  const issuesId = `iss${useId()}`;
  const invalid = useHasError(path);
  const { placed } = useContext(Placement);
  const hasIssues = !!placed.get(path)?.length;
  return (
    <div className={wide ? 'st-f st-wide' : 'st-f'} data-path={path}>
      <DsField label={label} hint={hint} unit={unit}>
        {(p) => {
          const describedBy = [p['aria-describedby'], hasIssues ? issuesId : undefined].filter(Boolean).join(' ') || undefined;
          return isValidElement<Record<string, unknown>>(children)
            ? cloneElement(children, { ...p, 'aria-describedby': describedBy, 'aria-invalid': invalid || undefined })
            : children;
        }}
      </DsField>
      <Issues path={path} id={issuesId} />
    </div>
  );
}

type Extra = Record<string, unknown>;

export function Text({ value, onChange, placeholder, area, mono, ...rest }: { value: string | undefined; onChange: (v: string) => void; placeholder?: string; area?: boolean; mono?: boolean } & Extra) {
  return area ? (
    <TextArea {...rest} value={value ?? ''} placeholder={placeholder} rows={3} className={mono ? 'st-mono' : undefined} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <Input {...rest} value={value ?? ''} placeholder={placeholder} className={mono ? 'st-mono' : undefined} onChange={(e) => onChange(e.target.value)} />
  );
}

/** Number input that tolerates an empty field (undefined) while typing. */
export function Num({ value, onChange, min, step, ...rest }: { value: number | undefined; onChange: (v: number | undefined) => void; min?: number; step?: number } & Extra) {
  return (
    <Input
      {...rest}
      type="number"
      inputMode="decimal"
      className="tnum"
      value={value ?? ''}
      min={min}
      step={step ?? 'any'}
      onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
    />
  );
}

export function Select<T extends string>({ value, options, onChange, labels, ...rest }: { value: T | undefined; options: readonly T[]; onChange: (v: T) => void; labels?: Partial<Record<T, string>> } & Extra) {
  const t = useT(studioMessages);
  const opts = value !== undefined && value !== '' && !options.includes(value) ? [value, ...options] : options;
  return (
    <DsSelect {...rest} value={value ?? ''} onChange={(e) => onChange(e.target.value as T)}>
      {(value === undefined || value === '') && <option value="">{t('f.choose')}</option>}
      {opts.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o}
        </option>
      ))}
    </DsSelect>
  );
}

/** Comma-separated list editor that keeps the raw text until the field loses focus. */
export function CsvList<T extends string | number>({ value, onChange, numeric, placeholder, ...rest }: { value: T[] | undefined; onChange: (v: T[] | undefined) => void; numeric?: boolean; placeholder?: string } & Extra) {
  const [text, setText] = useState((value ?? []).join(', '));
  useEffect(() => setText((value ?? []).join(', ')), [value]);
  return (
    <Input
      {...rest}
      value={text}
      inputMode={numeric ? 'decimal' : undefined}
      placeholder={placeholder ?? (numeric ? '300, 600' : '')}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const parts = text.split(numeric ? /[,;\s]+/ : /,/).map((x) => x.trim()).filter(Boolean);
        const out = (numeric ? parts.map(Number).filter((n) => Number.isFinite(n)) : parts) as T[];
        onChange(out.length ? out : undefined);
      }}
    />
  );
}

// ------------------------------------------------------------------------------------------------
// Lists and rows
// ------------------------------------------------------------------------------------------------

/** Editable list of strings. Each row has its own label; adding focuses the new row. */
export function StringList({ path, items, onChange, itemLabel, addLabel, placeholder, area }: {
  path: string;
  items: string[];
  onChange: (v: string[]) => void;
  itemLabel: string;
  addLabel: string;
  placeholder?: string;
  area?: boolean;
}) {
  const t = useT(studioMessages);
  const listRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const focusRow = useRef<number | null>(null);
  useEffect(() => {
    if (focusRow.current === null) return;
    const i = focusRow.current;
    focusRow.current = null;
    if (i < 0) addRef.current?.focus();
    else listRef.current?.querySelectorAll<HTMLElement>('input, textarea')[i]?.focus();
  }, [items.length]);
  return (
    <div className="st-list" ref={listRef} data-path={path}>
      <Issues path={path} />
      {items.map((s, i) => (
        <div className="st-item" key={i} data-path={`${path}/${i}`}>
          <Text
            area={area}
            value={s}
            placeholder={placeholder}
            aria-label={`${itemLabel} ${i + 1}`}
            onChange={(x) => onChange(items.map((y, j) => (j === i ? x : y)))}
          />
          <IconButton
            size="sm"
            label={t('f.removeItem', { item: `${itemLabel} ${i + 1}` })}
            icon={<X size={16} />}
            onClick={() => {
              focusRow.current = items.length > 1 ? Math.max(0, i - 1) : -1;
              onChange(items.filter((_, j) => j !== i));
            }}
          />
          <Issues path={`${path}/${i}`} />
        </div>
      ))}
      <AddButton
        ref={addRef}
        onClick={() => {
          focusRow.current = items.length;
          onChange([...items, '']);
        }}
      >
        {addLabel}
      </AddButton>
    </div>
  );
}

export const AddButton = forwardRef<HTMLButtonElement, { onClick: () => void; children: ReactNode; disabled?: boolean }>(function AddButton(
  { onClick, children, disabled },
  ref,
) {
  return (
    <button ref={ref} type="button" className="st-add" onClick={onClick} disabled={disabled}>
      <Plus size={16} aria-hidden="true" />
      <span>{children}</span>
    </button>
  );
});

/** A repeated item (a variable, a channel requirement, a step): its own issues, fields and remove action. */
export function Row({ path, name, onRemove, children, id }: { path: string; name: string; onRemove: () => void; children: ReactNode; id?: ReactNode }) {
  const t = useT(studioMessages);
  return (
    <div className="st-card" data-path={path} role="group" aria-label={name}>
      <Issues path={path} />
      {children}
      <div className="st-card-foot">
        {id}
        <button type="button" className="st-remove" aria-label={t('f.remove', { what: name })} onClick={onRemove}>
          {t('f.removeShort')}
        </button>
      </div>
    </div>
  );
}

/** Short ids are needed for references but are technical: they sit folded at the end of a row. */
export function IdField({ path, value, onChange, label }: { path: string; value: string; onChange: (v: string) => void; label: string }) {
  const t = useT(studioMessages);
  const { placed } = useContext(Placement);
  const open = !!placed.get(path)?.length;
  return (
    <Disclosure className="st-id" summary={t('f.idSummary', { id: value || '…' })} defaultOpen={open}>
      <Field path={path} label={label}>
        <Text value={value} mono onChange={onChange} />
      </Field>
    </Disclosure>
  );
}
