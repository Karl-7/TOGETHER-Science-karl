// The Lab Standard result for one lab: one line with the count of checks passed, and the checks themselves
// behind it. While a lab is built the checks tick off as the report arrives; a repair round says what it fixed.
import { useEffect, useId, useState } from 'react';
import * as labspec from '@together/labspec';
import { Check, ChevronDown, Circle, ShieldCheck, X } from 'lucide-react';
import { useReducedMotion, VisuallyHidden } from '../design';
import { useT } from '../i18n';
import { creatorMessages } from './messages';
import { parseQualityReport, type QualityReport } from './api';
import type { LabSpec } from './spec';
import './quality.css';

interface StandardItem {
  id: string;
  label: string;
  description?: string;
}

// The standard and its checker live in the lab format package; read them without assuming they are there.
const lib = labspec as unknown as Record<string, unknown>;
const STANDARD: StandardItem[] = Array.isArray(lib.LAB_STANDARD)
  ? (lib.LAB_STANDARD as unknown[]).filter((x): x is StandardItem => !!x && typeof x === 'object' && typeof (x as StandardItem).id === 'string')
  : [];
const checker = typeof lib.checkLabQuality === 'function' ? (lib.checkLabQuality as (spec: LabSpec) => unknown) : null;

/** The Lab Standard result for a finished lab, worked out here, or null when the checker is not available. */
export function labQuality(spec: LabSpec): QualityReport | null {
  if (!checker) return null;
  try {
    return parseQualityReport(checker(spec));
  } catch {
    return null;
  }
}

/** Issues in the first report that the latest one no longer has. */
export function fixedCount(first: QualityReport | null | undefined, latest: QualityReport | null | undefined): number {
  if (!first || !latest || first === latest) return 0;
  const key = (i: { code: string; path: string }) => `${i.code}|${i.path}`;
  const still = new Set(latest.issues.map(key));
  return first.issues.filter((i) => !still.has(key(i))).length;
}

interface Row {
  id: string;
  label: string;
  passed: boolean | null;
}

function rowsFor(report: QualityReport | null): Row[] {
  const label = (id: string, fallback: string) => STANDARD.find((s) => s.id === id)?.label ?? fallback;
  if (report) return report.checks.map((c) => ({ id: c.id, label: label(c.id, c.label), passed: c.passed }));
  return STANDARD.map((s) => ({ id: s.id, label: s.label, passed: null }));
}

export interface QualityPanelProps {
  /** The latest report, or null while it is still coming. */
  report: QualityReport | null;
  /** The report before a repair round. */
  first?: QualityReport | null;
  /** The lab is still being built: checks tick off as they pass. */
  live?: boolean;
  /** Start with the checks shown. */
  defaultOpen?: boolean;
  className?: string;
}

export function QualityPanel({ report, first, live, defaultOpen = false, className }: QualityPanelProps) {
  const t = useT(creatorMessages);
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(defaultOpen);
  const listId = useId();
  const rows = rowsFor(report);
  const passed = rows.filter((r) => r.passed).length;
  // Checks tick off one by one while the lab is built; a finished lab shows its result at once.
  const [ticked, setTicked] = useState(live ? 0 : passed);
  useEffect(() => {
    if (!live || reduced) {
      setTicked(passed);
      return;
    }
    if (ticked >= passed) {
      if (ticked > passed) setTicked(passed);
      return;
    }
    const id = window.setTimeout(() => setTicked((n) => Math.min(passed, n + 1)), 70);
    return () => window.clearTimeout(id);
  }, [live, reduced, passed, ticked]);

  if (!rows.length) return null;
  const fixed = fixedCount(first, report);
  const shown = live ? ticked : passed;
  let tick = 0;
  return (
    <div className={`qp ${className ?? ''}`} data-open={open || undefined} data-live={live || undefined}>
      <div className="qp__line">
        <button type="button" className="qp__head" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
          <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" className="qp__icon" data-pass={(report && shown === rows.length) || undefined} />
          <span>{t('quality.title')}</span>
          {report && <span className="qp__count">{`${shown}/${rows.length}`}</span>}
          <ChevronDown size={14} strokeWidth={1.9} aria-hidden="true" className="qp__chev" />
        </button>
        {fixed > 0 && <span className="qp__fixed">{fixed === 1 ? t('quality.fixedOne') : t('quality.fixed', { n: fixed })}</span>}
      </div>
      {open && (
        <ul className="qp__list" id={listId}>
          {rows.map((r) => {
            const on = r.passed === true && (!live || tick++ < ticked);
            const state = r.passed === false ? 'fail' : on ? 'pass' : 'wait';
            return (
              <li key={r.id} className="qp__row" data-state={state}>
                <span className="qp__mark" aria-hidden="true">
                  {state === 'pass' ? <Check size={12} strokeWidth={2.4} /> : state === 'fail' ? <X size={12} strokeWidth={2.4} /> : <Circle size={8} strokeWidth={2} />}
                </span>
                <span className="qp__label">{r.label}</span>
                <VisuallyHidden>{t(state === 'pass' ? 'quality.passed' : state === 'fail' ? 'quality.failed' : 'quality.pending')}</VisuallyHidden>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
