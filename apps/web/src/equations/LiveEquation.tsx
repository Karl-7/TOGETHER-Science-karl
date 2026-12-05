// Live Equations: a model typeset as mathematics, with every symbol linked to the number behind it.
// The typesetter builds React elements from the safe expression tree; nothing is rendered as HTML.
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import type { ModelSpec } from '@together/protocol';
import { formatQuantity, prettyUnit } from '@together/units';
import { EvidenceSwatch, EvidenceTag, EVIDENCE_STYLE, Segmented, cx } from '../design';
import { useLocale, useT, type TFunction } from '../i18n';
import { renderMath, speak, spokenSymbol, SymbolGlyph, symbolText } from './math';
import { analyseModel, residualOf, resolveInputs, sweep, type Sweep, type SymbolValue, type SymbolValues } from './model';
import { equationMessages } from './messages';
import './equations.css';

export interface LiveEquationProps {
  model: ModelSpec;
  /** Live values by symbol. Include the output symbol to show a measured value and the residual. */
  values: SymbolValues;
  /** Called when a symbol is selected (or deselected with null). */
  onSelectSymbol?: (symbol: string | null) => void;
  /** Controlled selection; leave undefined to let the component keep its own. */
  selected?: string | null;
  /** Let a teacher edit the expression in place (checked live; never saved by this component). */
  editable?: boolean;
  onExpressionChange?: (expression: string, valid: boolean) => void;
  /**
   * Compact: the equation and Theory / Measured / Difference on one band, for use beside a scene.
   * Symbols, sources and Lock/Vary open from a "Symbols and sources" toggle; tapping a symbol in the
   * equation still shows its source.
   */
  compact?: boolean;
  className?: string;
}

let decimalComma = false;
const fmt = (v: number, unit: string, sig = 4) => {
  let out: string;
  try { out = formatQuantity(v, unit, { sig }); } catch { out = `${Number(v.toPrecision(sig))} ${unit}`; }
  return decimalComma ? out.replace(/(\d)\.(\d)/g, '$1,$2') : out;
};
/** "1.13–1.42 s": both bounds as numbers, the unit once. */
const span = (a: number, b: number, unit: string, sig: number) => {
  const fa = fmt(a, unit, sig), fb = fmt(b, unit, sig);
  const u = fb.includes(' ') ? fb.slice(fb.indexOf(' ')) : '';
  return `${u && fa.endsWith(u) ? fa.slice(0, -u.length) : fa}–${fb}`;
};
const signed = (v: number, unit: string) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v), unit, 2)}`;

export function LiveEquation({ model, values, onSelectSymbol, selected: selectedProp, editable = false, onExpressionChange, compact = false, className }: LiveEquationProps) {
  const t = useT(equationMessages);
  const { locale } = useLocale();
  decimalComma = locale === 'sv';
  const [open, setOpen] = useState(!compact);
  const [expression, setExpression] = useState(model.expression);
  const [editing, setEditing] = useState(false);
  const [ownSelected, setOwnSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [varying, setVarying] = useState<Record<string, boolean>>({});
  const selected = selectedProp !== undefined ? selectedProp : ownSelected;
  const active = hovered ?? selected;
  const ids = useId();

  const state = useMemo(() => analyseModel(model, expression, values), [model, expression, values]);
  const inputs = useMemo(() => resolveInputs(model, values), [model, values]);
  const out = model.output;
  const measured = values[out.symbol];
  const res = residualOf(model, state.theory, measured);
  const valid = state.issues.length === 0;

  const select = (name: string | null) => {
    const next = name === selected ? null : name;
    if (selectedProp === undefined) setOwnSelected(next);
    onSelectSymbol?.(next);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && selected) { e.stopPropagation(); select(null); }
  };
  const edit = (v: string) => {
    setExpression(v);
    onExpressionChange?.(v, analyseModel(model, v, values).issues.length === 0);
  };

  const label = (name: string) => model.symbols[name]?.quantity ?? (name === out.symbol ? out.quantity : 'symbol');
  const evidenceOf = (name: string): SymbolValue['evidence'] | undefined => (name === out.symbol ? measured?.evidence : inputs[name]?.evidence);

  const symbolButton = (name: string) => {
    const ev = evidenceOf(name);
    return (
      <button
        type="button"
        tabIndex={-1}
        className={cx('leq-sym', ev ? `leq-sym--${ev}` : 'leq-sym--missing', active === name && 'is-active')}
        onClick={() => select(name)}
        onMouseEnter={() => setHovered(name)}
        onMouseLeave={() => setHovered(null)}
        aria-label={`${spokenSymbol(name)}, ${label(name)}`}
      >
        <SymbolGlyph name={name} />
      </button>
    );
  };

  const spoken = state.tree ? `${spokenSymbol(out.symbol)} ${t('equals')} ${speak(state.tree, spokenSymbol, Object.keys(model.symbols), locale)}` : undefined;
  const activeValue = active ? (active === out.symbol ? measured : inputs[active]) : undefined;

  return (
    <figure className={cx('leq', compact && 'leq--compact', className)} onKeyDown={onKeyDown}>
      <div className="leq-math" role="group" {...(spoken ? { 'aria-labelledby': `${ids}-spoken` } : { 'aria-label': t('notReadable', { m: model.label }) })}>
        <span className="leq-lhs">{symbolButton(out.symbol)}</span>
        <span className="eq-op eq-op--eq" aria-hidden="true">=</span>
        <span className="leq-rhs">{state.tree ? renderMath(state.tree, { symbol: symbolButton, declared: Object.keys(model.symbols) }) : <code className="leq-raw">{expression}</code>}</span>
      </div>
      {spoken && <figcaption className="sr-only" id={`${ids}-spoken`}>{spoken}</figcaption>}

      {!valid && (
        <div className="leq-error" role="alert">
          <strong>{state.tree ? t('unitsBad') : t('unreadable')}</strong>{' '}
          {state.issues.map((i) => i.message).join(' ')}
        </div>
      )}

      <dl className="leq-result" aria-live="polite">
        <div className="leq-result__item leq-result__item--theory">
          <dt><EvidenceSwatch kind="predicted" /> {t('theory')}</dt>
          <dd>{state.theory !== undefined ? fmt(state.theory, out.unit) : '—'}</dd>
        </div>
        {measured && (
          <div className="leq-result__item">
            <dt><EvidenceTag kind={measured.evidence} /></dt>
            <dd>{res ? fmt(res.measured, out.unit) : fmt(measured.value, measured.unit)}</dd>
          </div>
        )}
        {res?.residual !== undefined && (
          <div className="leq-result__item">
            <dt>{t('difference')}</dt>
            <dd>
              {signed(res.residual, out.unit)}
              {res.relative !== undefined && <span className="leq-rel"> ({res.relative > 0 ? '+' : '−'}{Math.abs(res.relative * 100).toFixed(1)}%)</span>}
            </dd>
          </div>
        )}
      </dl>

      {compact && (
        <button type="button" className="leq-link leq-toggle" aria-expanded={open} aria-controls={`${ids}-chips`} onClick={() => setOpen((o) => !o)}>
          {t('showSymbols')}
        </button>
      )}

      <ul className="leq-chips" id={`${ids}-chips`} aria-label={t('symbols')} hidden={!open}>
        {state.inputs.map((name) => {
          const v = inputs[name];
          const vary = !!varying[name];
          const sw = vary && v ? sweep(model, state, values, name) : undefined;
          return (
            <li key={name} className={cx('leq-chip', active === name && 'is-active')} onMouseEnter={() => setHovered(name)} onMouseLeave={() => setHovered(null)}>
              <button
                type="button"
                className="leq-chip__main"
                aria-pressed={selected === name}
                aria-describedby={active === name ? `${ids}-src` : undefined}
                onClick={() => select(name)}
                onFocus={() => setHovered(name)}
                onBlur={() => setHovered(null)}
              >
                <span className="leq-chip__glyph"><SymbolGlyph name={name} /></span>
                <span className="leq-chip__value">{v ? fmt(v.value, v.unit, 3) : t('noValue')}</span>
                <span className="sr-only">, {label(name)}</span>
              </button>
              {v && <EvidenceTag kind={v.evidence} />}
              {v && (
                <Segmented
                  size="sm"
                  label={t('lockOrVary', { s: spokenSymbol(name) })}
                  value={vary ? 'vary' : 'lock'}
                  onChange={(x) => setVarying((s) => ({ ...s, [name]: x === 'vary' }))}
                  options={[{ value: 'lock', label: t('lock') }, { value: 'vary', label: t('vary'), disabled: !valid }]}
                />
              )}
              {sw && <Sparkline sweep={sw} output={out.symbol} outputUnit={out.unit} t={t} />}
            </li>
          );
        })}
      </ul>

      <p className="leq-source" id={`${ids}-src`} aria-live="polite">
        {active && activeValue ? (
          <>
            <span className="leq-source__sym"><SymbolGlyph name={active} /></span>
            <span className="leq-source__from">{activeValue.source}</span>
          </>
        ) : active ? (
          <span>{symbolText(active)}: {t('noValue')}</span>
        ) : null}
      </p>

      {editable && (
        <div className="leq-edit">
          {editing ? (
            <>
              <label className="leq-edit__label" htmlFor={`${ids}-expr`}>{symbolText(out.symbol)} =</label>
              <input
                id={`${ids}-expr`}
                className={cx('leq-edit__input', !valid && 'is-invalid')}
                value={expression}
                spellCheck={false}
                aria-invalid={!valid}
                aria-describedby={`${ids}-unitcheck`}
                onChange={(e) => edit(e.target.value)}
              />
              <button type="button" className="leq-link" onClick={() => { edit(model.expression); setEditing(false); }}>{t('reset')}</button>
              <p className={cx('leq-unitcheck', valid ? 'is-ok' : 'is-bad')} id={`${ids}-unitcheck`} aria-live="polite">
                {valid ? t('unitsOk', { u: prettyUnit(out.unit), s: symbolText(out.symbol) }) : state.tree ? t('unitsBad') : t('unreadable')}
              </p>
            </>
          ) : (
            <button type="button" className="leq-link" onClick={() => setEditing(true)}>{t('edit')}</button>
          )}
        </div>
      )}
    </figure>
  );
}

function Sparkline({ sweep: s, output, outputUnit, t }: { sweep: Sweep; output: string; outputUnit: string; t: TFunction<typeof equationMessages> }) {
  const W = 168, H = 44, P = 3;
  if (s.xs.length < 2) return null;
  const x0 = s.xs[0]!, x1 = s.xs[s.xs.length - 1]!;
  const y0 = Math.min(...s.ys), y1 = Math.max(...s.ys);
  const sx = (x: number) => P + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * P);
  const sy = (y: number) => H - P - ((y - y0) / (y1 - y0 || 1)) * (H - 2 * P);
  const d = s.xs.map((x, i) => `${i ? 'L' : 'M'}${sx(x).toFixed(1)} ${sy(s.ys[i]!).toFixed(1)}`).join(' ');
  const xr = `${fmt(x0, s.unit, 2)} ${t('to')} ${fmt(x1, s.unit, 2)}`;
  const yr = `${fmt(y0, outputUnit, 3)} ${t('to')} ${fmt(y1, outputUnit, 3)}`;
  const st = EVIDENCE_STYLE.predicted;
  return (
    <div className="leq-spark">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('sweep', { out: spokenSymbol(output), sym: spokenSymbol(s.name), xr, yr })}>
        <path d={d} fill="none" style={{ stroke: `var(${st.cssVar})`, strokeWidth: st.width }} strokeDasharray={st.dash.join(' ')} />
        <circle cx={sx(s.current.x)} cy={sy(s.current.y)} r="3.5" className="leq-spark__dot" />
      </svg>
      <span className="leq-spark__caption" aria-hidden="true">
        <span className="leq-spark__tag">{t('theory')}</span> {symbolText(output)} {span(y0, y1, outputUnit, 3)} · {symbolText(s.name)} {span(x0, x1, s.unit, 2)}
      </span>
      {s.elasticity !== undefined && (
        <span className="leq-spark__elastic">
          +1% {symbolText(s.name)} → {s.elasticity >= 0 ? '+' : '−'}{Math.abs(s.elasticity).toFixed(2)}% {symbolText(output)}
        </span>
      )}
    </div>
  );
}

