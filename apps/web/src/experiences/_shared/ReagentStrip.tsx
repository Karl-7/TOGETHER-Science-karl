// The row of reagents along the bottom of an experiment's picture: each reagent's colour and name, the chosen one
// raised and outlined. A tap chooses that reagent; button 1 steps along the row (reagentStrip.ts ReagentPick). It
// lays itself over the bottom of its positioned parent, sized from the parent's size and the reagent count, and sets
// the parent's --strip to the band's height so what stands at the bottom of the picture can sit above it.
import { useLayoutEffect, useRef, useState } from 'react';
import { stripLayout, type StripItem } from './reagentStrip';
import './reagentStrip.css';

export interface ReagentStripProps {
  items: readonly StripItem[];
  /** The chosen reagent, NONE for none. */
  selected: number;
  onPick: (i: number) => void;
  /** Name of the row for assistive technology. */
  label: string;
}

export function ReagentStrip({ items, selected, onPick, label }: ReagentStripProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const fit = () => {
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    };
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(parent);
    return () => {
      ro?.disconnect();
      parent.style.removeProperty('--strip');
    };
  }, []);

  const L = size && size.w > 0 && size.h > 0 ? stripLayout(size.w, size.h, items.length) : null;
  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (parent && L && size) parent.style.setProperty('--strip', `${Math.round(size.h - L.top)}px`);
  });

  return (
    <div ref={ref} className="rstrip" role="group" aria-label={label}>
      {items.map((it, i) => {
        const s = L?.slots[i];
        return (
          <button
            key={i}
            type="button"
            className={`rstrip-slot${i === selected ? ' on' : ''}`}
            aria-pressed={i === selected}
            onClick={() => onPick(i)}
            style={s && L ? { left: s.x, top: s.y, width: s.w, height: s.h, fontSize: L.font } : undefined}
          >
            <i style={{ background: it.color }} aria-hidden="true" />
            <span>{it.name}</span>
          </button>
        );
      })}
    </div>
  );
}
