// Lab layout. Phones: apparatus full width on top, then live numbers, controls, graph, notice.
// Desktop (>=1024px): apparatus on the left (sticky), everything else in a column on the right.
import { forwardRef, type ReactNode } from 'react';
import { SimulationLabel } from './controls';
import './kit.css';

export interface LabFrameProps {
  /** Plain one-line question. Omit when the page already shows it. */
  title?: string;
  /** The apparatus, usually a <Stage>. */
  stage: ReactNode;
  readouts?: ReactNode;
  controls?: ReactNode;
  graph?: ReactNode;
  notice?: ReactNode;
  /** Extra actions under the notice (Save, Print). */
  footer?: ReactNode;
  compact?: boolean;
}

export function LabFrame({ title, stage, readouts, controls, graph, notice, footer, compact }: LabFrameProps) {
  return (
    <article className={`sk-lab${compact ? ' sk-lab--compact' : ''}`}>
      {title && <h1 className="sk-lab__title">{title}</h1>}
      <div className="sk-lab__stage">{stage}</div>
      <div className="sk-lab__panel">
        {readouts && <div className="sk-lab__section">{readouts}</div>}
        {controls && <div className="sk-lab__section sk-controls">{controls}</div>}
        {graph && <div className="sk-lab__section">{graph}</div>}
        {notice}
        {footer}
      </div>
    </article>
  );
}

export interface StageProps {
  /** Short description of the apparatus for screen readers. */
  label: string;
  children?: ReactNode;
  /** Overlay content at the bottom centre (hints, a Reveal button). */
  bottom?: ReactNode;
  /** Overlay content at the top right (small buttons). */
  corner?: ReactNode;
  /** Show "Real sensor" instead of "Simulation". */
  real?: boolean;
  /** Extra style, e.g. a custom height. */
  style?: React.CSSProperties;
}

/** The apparatus area: a full-bleed canvas with the Simulation label and optional overlays. */
export const Stage = forwardRef<HTMLCanvasElement, StageProps>(function Stage({ label, children, bottom, corner, real, style }, ref) {
  return (
    <div className="sk-stage" style={style}>
      <canvas ref={ref} role="img" aria-label={label} />
      <div className="sk-stage__label">
        <SimulationLabel real={real} />
      </div>
      {corner && <div className="sk-stage__corner">{corner}</div>}
      {bottom && <div className="sk-stage__bottom">{bottom}</div>}
      {children}
    </div>
  );
});
