import type { EvidenceClass, SourceKind } from '@together/protocol';
import { SOURCE_LABEL } from '@together/protocol';
import { CircleDashed, History, Radio, Sigma } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from './cx';

/**
 * Evidence styles. Line style and the text tag carry the meaning; colour only reinforces it.
 * `dash` is an SVG/canvas dash array in px for butt line caps (empty = solid). `width` is the stroke width in px.
 * Plot libraries (e.g. uPlot `dash` / `width`) and scene renderers should read from here.
 */
export const EVIDENCE_STYLE: Record<
  EvidenceClass,
  { label: string; line: 'solid' | 'dashed' | 'dotted'; dash: number[]; width: number; cssVar: string; description: string }
> = {
  measured: {
    label: 'Measured',
    line: 'solid',
    dash: [],
    width: 2.5,
    cssVar: '--evidence-measured',
    description: 'Read from an instrument or entered from a manual measurement.',
  },
  derived: {
    label: 'Derived',
    line: 'solid',
    dash: [],
    width: 1.25,
    cssVar: '--evidence-derived',
    description: 'Calculated from measured values by a named analysis step.',
  },
  predicted: {
    label: 'Predicted',
    line: 'dashed',
    dash: [7, 5],
    width: 2,
    cssVar: '--evidence-predicted',
    description: 'From a model or a learner prediction, not a measurement.',
  },
  illustrative: {
    label: 'Illustrative',
    line: 'dotted',
    dash: [2, 3],
    width: 2,
    cssVar: '--evidence-illustrative',
    description: 'A drawing to explain an idea. Not data.',
  },
};

/** Resolve an evidence colour from the current theme (for canvas/WebGL renderers). */
export function evidenceColor(kind: EvidenceClass, el: Element = document.documentElement): string {
  return getComputedStyle(el).getPropertyValue(EVIDENCE_STYLE[kind].cssVar).trim();
}

/** A short line sample in the evidence style, for legends. Decorative. */
export function EvidenceSwatch({ kind, length = 28 }: { kind: EvidenceClass; length?: number }) {
  const s = EVIDENCE_STYLE[kind];
  return (
    <svg className="ts-evswatch" width={length} height="10" viewBox={`0 0 ${length} 10`} aria-hidden="true" focusable="false">
      <line
        x1="1"
        y1="5"
        x2={length - 1}
        y2="5"
        style={{ stroke: `var(${s.cssVar})`, strokeWidth: `var(${s.cssVar}-width)` }}
        strokeDasharray={s.dash.length ? s.dash.join(' ') : undefined}
        strokeLinecap="butt"
      />
    </svg>
  );
}

/** Legend item: line sample plus the text tag ("Measured", "Predicted", ...). */
export function EvidenceTag({ kind, children, className }: { kind: EvidenceClass; children?: ReactNode; className?: string }) {
  return (
    <span className={cx('ts-evtag', `ts-evtag--${kind}`, className)} title={EVIDENCE_STYLE[kind].description}>
      <EvidenceSwatch kind={kind} />
      <span className="ts-evtag__label">{EVIDENCE_STYLE[kind].label}</span>
      {children && <span className="ts-evtag__extra">{children}</span>}
    </span>
  );
}

const SOURCE_ICON: Record<SourceKind, ReactNode> = {
  'physical-live': <Radio size={15} strokeWidth={2} />,
  'physical-recorded': <History size={15} strokeWidth={2} />,
  'synthetic-fixture': <CircleDashed size={15} strokeWidth={2} />,
  theoretical: <Sigma size={15} strokeWidth={2} />,
};

export interface SourceIndicatorProps {
  source: SourceKind;
  /** Optional short detail after the label, e.g. a station name or recording date. */
  detail?: ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * The persistent "where does this data come from" pill. Icon + text + border style
 * (live: solid with signal dot, recorded: solid, rehearsal: dashed, theory: dotted).
 * Never colour alone. Place it wherever data is on screen.
 */
export function SourceIndicator({ source, detail, size = 'md', className }: SourceIndicatorProps) {
  return (
    <span
      className={cx('ts-source', `ts-source--${source}`, `ts-source--${size}`, className)}
      role="status"
      aria-label={`Data source: ${SOURCE_LABEL[source]}${typeof detail === 'string' ? `, ${detail}` : ''}`}
    >
      <span className="ts-source__icon" aria-hidden="true">{SOURCE_ICON[source]}</span>
      <span className="ts-source__label" aria-hidden="true">{SOURCE_LABEL[source]}</span>
      {detail && <span className="ts-source__detail" aria-hidden="true">{detail}</span>}
    </span>
  );
}
