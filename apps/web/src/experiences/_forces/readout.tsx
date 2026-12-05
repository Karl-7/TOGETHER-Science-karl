// A compact instrument panel of live numbers. The canvas loop writes values straight into the DOM (no React
// re-render per frame), at most ten times a second so the digits stay readable.
import type { RefObject } from 'react';
import './forces.css';

export interface ReadoutRow {
  id: string;
  label: string;
  unit?: string;
}

export function Readouts({
  rows,
  panel,
  tone = 'dark',
  className = '',
}: {
  rows: ReadoutRow[];
  panel: RefObject<HTMLDListElement>;
  tone?: 'dark' | 'light';
  className?: string;
}) {
  return (
    <dl ref={panel} className={`fx-readout fx-readout--${tone} ${className}`} aria-live="off">
      {rows.map((r) => (
        <div key={r.id} className="fx-readout__row">
          <dt>{r.label}</dt>
          <dd>
            <span data-r={r.id}>–</span>
            {r.unit ? <abbr data-u={r.id}>{r.unit}</abbr> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const lastWrite = new WeakMap<HTMLElement, number>();

/** Write values into a panel, throttled to 10 Hz unless `force`. Units can be swapped with `units`. */
export function writeReadout(
  panel: HTMLElement | null,
  values: Record<string, string>,
  force = false,
  units?: Record<string, string>,
) {
  if (!panel) return;
  const now = performance.now();
  if (!force && now - (lastWrite.get(panel) ?? 0) < 100) return;
  lastWrite.set(panel, now);
  for (const id in values) {
    const el = panel.querySelector<HTMLElement>(`[data-r="${id}"]`);
    const v = values[id]!;
    if (el && el.textContent !== v) el.textContent = v;
  }
  if (units) {
    for (const id in units) {
      const el = panel.querySelector<HTMLElement>(`[data-u="${id}"]`);
      const v = units[id]!;
      if (el && el.textContent !== v) el.textContent = v;
    }
  }
}
