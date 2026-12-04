import type { EvidenceClass } from '@together/protocol';

/** Line style per evidence class. Text label always travels with it; colour is never the only cue. */
export interface EvidenceStyle {
  label: string;
  /** Screen-space line width in px (Line2). */
  width: number;
  /** World-space dash/gap in metres, or null for a solid line. */
  dash: { size: number; gap: number } | null;
  /** SVG stroke-dasharray for the legend swatch. */
  svgDash: string;
  svgWidth: number;
  styleName: string;
}

export const EVIDENCE_STYLE: Record<EvidenceClass, EvidenceStyle> = {
  measured: { label: 'Measured', width: 2.6, dash: null, svgDash: '', svgWidth: 2.6, styleName: 'solid' },
  derived: { label: 'Derived', width: 1.2, dash: null, svgDash: '', svgWidth: 1.1, styleName: 'thin' },
  predicted: { label: 'Predicted', width: 1.8, dash: { size: 0.022, gap: 0.014 }, svgDash: '6 4', svgWidth: 1.8, styleName: 'dashed' },
  illustrative: { label: 'Illustrative', width: 1.4, dash: { size: 0.003, gap: 0.009 }, svgDash: '1.2 3.4', svgWidth: 1.6, styleName: 'dotted' },
};

/** Props for drei <Line> for an evidence class, scaled for scenes measured in metres. */
export function lineProps(evidence: EvidenceClass, scale = 1) {
  const s = EVIDENCE_STYLE[evidence];
  return s.dash
    ? { lineWidth: s.width, dashed: true, dashSize: s.dash.size * scale, gapSize: s.dash.gap * scale }
    : { lineWidth: s.width, dashed: false };
}
