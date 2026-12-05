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
  // the names' size: the row's, made smaller where the longest word would not fit across a slot
  const font = L && L.slots[0] ? fitFont(L.font, L.slots[0].w, items) : 0;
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
            // a tap or click chooses without taking the keyboard's focus, so Space and Enter go on working the scene
            onMouseDown={(e) => e.preventDefault()}
            style={s && L ? { left: s.x, top: s.y, width: s.w, height: s.h, fontSize: font } : undefined}
          >
            <i style={{ background: it.color }} aria-hidden="true" />
            <span>{it.name}</span>
          </button>
        );
      })}
    </div>
  );
}

// A glyph of the sans-serif face is about this wide on average, in em; a slot spends about this many em on its
// swatch, the gap and its padding, and shows a name on at most LINES lines (reagentStrip.css).
const GLYPH_EM = 0.6;
const CHROME_EM = 3.5;
const LINES = 2;

/**
 * The largest font, up to `font`, at which every name fits a `slotW` wide slot: its longest word on one line, and
 * the whole name within LINES lines.
 */
export function fitFont(font: number, slotW: number, items: readonly StripItem[]): number {
  let f = font;
  for (const it of items) {
    const longest = Math.max(1, ...it.name.split(/\s+/).map((w) => w.length));
    f = Math.min(f, slotW / (longest * GLYPH_EM + CHROME_EM), (LINES * slotW) / (it.name.length * GLYPH_EM + LINES * CHROME_EM));
  }
  return f;
}
