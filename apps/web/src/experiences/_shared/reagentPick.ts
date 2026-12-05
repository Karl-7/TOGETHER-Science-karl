// How a reagent is chosen, in every chemistry experiment: all of the experiment's reagents stand in one row along the
// bottom of the picture (ReagentStrip.tsx), and each press of the board's button 1 moves the choice one place to the
// right. At the start nothing is chosen; a press on the last one goes back to nothing. A tap on a reagent in the row
// chooses it too. What the chosen reagent then does (a pour on tilt, a drop) stays with each experiment.
// Plain logic, no DOM.

export interface StripItem {
  name: string;
  /** A CSS colour. */
  color: string;
}

/** Nothing chosen. */
export const NONE = -1;

/** The choice after one press of button 1: one place to the right, from the last back to nothing. */
export function nextPick(index: number, n: number): number {
  if (!(n > 0)) return NONE;
  const i = Number.isInteger(index) && index >= 0 && index < n ? index : NONE;
  return i + 1 < n ? i + 1 : NONE;
}

/**
 * The choice among n reagents, driven by button 1 alone: `button(down)` takes the button's state each frame and steps
 * on its press (the down edge, the way the experiments read a prop's button), so holding it steps once.
 */
export class ReagentPick {
  index = NONE;
  private was = false;
  constructor(readonly n: number) {}
  /** One frame of button 1. True when this frame's press changed the choice. */
  button(down: boolean): boolean {
    const press = down && !this.was;
    this.was = down;
    if (press) this.index = nextPick(this.index, this.n);
    return press;
  }
  /** A tap on reagent i (NONE for nothing). */
  choose(i: number): void {
    this.index = Number.isInteger(i) && i >= 0 && i < this.n ? i : NONE;
  }
  get chosen(): boolean {
    return this.index !== NONE;
  }
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StripLayout {
  /** The top of the strip's band: what stands at the bottom of the picture goes above it. */
  top: number;
  /** One box per reagent, left to right on one row, the row centred. */
  slots: Box[];
  /** The name's font size, px. */
  font: number;
}

// Proportions of the row (layout, not measurement): the most of the picture's height a slot takes, how wide a slot is
// at most and at least for its height, the share of a slot's pitch left as a gap, the margin under the row and the name's size,
// each for the slot's height.
const BAND_SHARE = 0.09;
const SLOT_RATIO = 4;
const SLOT_MIN_RATIO = 2;
const GAP_SHARE = 0.08;
const PAD_SHARE = 0.25;
const FONT_SHARE = 0.3;

/** The row for n reagents at the bottom of a W x H picture: n equal slots, as wide as fits up to SLOT_RATIO times their height. */
export function stripLayout(W: number, H: number, n: number): StripLayout {
  const count = Math.max(1, Math.floor(n));
  const tall = H * BAND_SHARE;
  const w = Math.min((W / count) * (1 - GAP_SHARE), tall * SLOT_RATIO);
  const gap = (w * GAP_SHARE) / (1 - GAP_SHARE);
  const h = Math.min(tall, w / SLOT_MIN_RATIO);
  const pad = h * PAD_SHARE;
  const x0 = (W - (count * w + (count - 1) * gap)) / 2;
  const y = H - pad - h;
  const slots: Box[] = [];
  for (let i = 0; i < count; i++) slots.push({ x: x0 + i * (w + gap), y, w, h });
  return { top: y - pad, slots, font: h * FONT_SHARE };
}
