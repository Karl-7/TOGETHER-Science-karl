// The room the lesson's panels take off each side of a 3D picture, measured from the page, so the scene can frame
// its glassware in what is left (lesson.ts framing): beside the lab sheet and the readout panel on a wide screen,
// under them and over the controls on a phone, and below the player's floating bar (--stage-top). Measured again
// whenever the picture or a panel changes size.
import { useLayoutEffect, type RefObject } from 'react';
import type { Inset } from './lesson';

export interface PanelRefs {
  root: RefObject<HTMLElement>;
  /** The lab sheet: a column on the left, or a card along the top on a phone (with class `open` when it covers all). */
  lesson: RefObject<HTMLElement>;
  /** The readout on the right (top right on a phone). */
  readout: RefObject<HTMLElement>;
  /** The controls: on the right on a wide screen, over the row of reagents on a phone. */
  controls: RefObject<HTMLElement>;
}

export function usePanelInset(p: PanelRefs, compact: boolean, apply: (inset: Inset) => void) {
  useLayoutEffect(() => {
    const el = p.root.current;
    if (!el) return;
    const fit = () => {
      const R = el.getBoundingClientRect();
      const strip = parseFloat(getComputedStyle(el).getPropertyValue('--strip')) || 0;
      const bar = cssLength(el, '--stage-top');
      const lesson = p.lesson.current?.getBoundingClientRect();
      const readout = p.readout.current?.getBoundingClientRect();
      const ctl = p.controls.current?.getBoundingClientRect();
      const inset: Inset = { left: 0, right: 0, top: bar, bottom: strip };
      if (compact) {
        const open = p.lesson.current?.classList.contains('open');
        inset.top = Math.max(bar, lesson && !open ? lesson.bottom - R.top : 0, readout ? readout.bottom - R.top : 0);
        if (ctl && ctl.height > 0) inset.bottom = Math.max(strip, R.bottom - ctl.top);
      } else {
        if (lesson) inset.left = lesson.right - R.left;
        const right = Math.min(readout?.left ?? R.right, ctl && ctl.height > 0 ? ctl.left : R.right);
        inset.right = R.right - right;
      }
      apply(inset);
    };
    fit();
    const ro = new ResizeObserver(fit);
    for (const x of [el, p.lesson.current, p.readout.current, p.controls.current]) if (x) ro.observe(x);
    return () => ro.disconnect();
  });
}

/** A length custom property (it may be a calc()) resolved to px in `el`, measured on an invisible probe; 0 when unset. */
function cssLength(el: HTMLElement, name: string): number {
  const probe = document.createElement('div');
  probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:0;height:var(${name}, 0px)`;
  el.appendChild(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return h;
}
