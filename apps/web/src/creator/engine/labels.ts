// Body labels go where nothing else is drawn. Every frame the stage records what it drew (line segments, gauge
// faces, bodies) and each label then tries a fixed list of spots around its body: below, above, right and left, each
// at three growing offsets. The first spot that is clear wins. A label keeps its spot until that spot is blocked, so a
// label never jumps between equally good places from one frame to the next. All buffers are preallocated.

/** Sides in the order they are tried for a compact body, and for a wide, thin one (a lamp, a shelf). */
const SIDES_TALL = [0, 1, 2, 3] as const; // below, above, right, left
const SIDES_WIDE = [2, 3, 0, 1] as const;
const OFFSETS = 3;
/** Number of candidate spots per label. */
export const SLOT_COUNT = 4 * OFFSETS;

/** Cost of a spot that leaves the stage, crosses a line, or sits on a gauge or another label. */
const OUT = 1000;
const HIT = 100;
/** Weight of covering another body. Low, so a label over a large backdrop body (a tank, a bench) still settles. */
const BODY = 4;
/** A spot whose cost reaches this is blocked. */
const BLOCKED = 1;

export interface LabelSpot {
  /** Candidate index, 0..SLOT_COUNT-1. */
  slot: number;
  /** Label centre in pixels. */
  x: number;
  y: number;
  /** Offset step (0 = next to the body). A leader line is drawn at the farthest step. */
  step: number;
  /** Side: 0 below, 1 above, 2 right, 3 left. */
  side: number;
  cost: number;
}

export interface LabelBody {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

const MAX_SEG = 512;
const MAX_BOX = 256;

export class LabelBoard {
  readonly seg = new Float32Array(MAX_SEG * 5); // x1, y1, x2, y2, pad
  segN = 0;
  readonly box = new Float32Array(MAX_BOX * 5); // left, top, right, bottom, weight
  boxN = 0;
  left = 0;
  top = 0;
  right = 0;
  bottom = 0;

  /** Start a frame: forget last frame's marks and set the stage edge labels must stay inside. */
  begin(left: number, top: number, right: number, bottom: number) {
    this.segN = 0;
    this.boxN = 0;
    this.left = left;
    this.top = top;
    this.right = right;
    this.bottom = bottom;
  }

  /** A drawn line, arrow shaft or curve piece; `pad` is half its stroke plus a little air. */
  addSegment(x1: number, y1: number, x2: number, y2: number, pad: number) {
    if (this.segN >= MAX_SEG || !(Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x2) && Number.isFinite(y2))) return;
    const j = this.segN++ * 5;
    const s = this.seg;
    s[j] = x1;
    s[j + 1] = y1;
    s[j + 2] = x2;
    s[j + 3] = y2;
    s[j + 4] = pad;
  }

  /** A drawn box: a gauge, a placed label (hard) or a body (soft). */
  addBox(left: number, top: number, right: number, bottom: number, hard: boolean) {
    if (this.boxN >= MAX_BOX || !(Number.isFinite(left) && Number.isFinite(top) && Number.isFinite(right) && Number.isFinite(bottom))) return;
    const j = this.boxN++ * 5;
    const b = this.box;
    b[j] = left;
    b[j + 1] = top;
    b[j + 2] = right;
    b[j + 3] = bottom;
    b[j + 4] = hard ? HIT : BODY;
  }

  /** How bad a label rectangle is here: 0 is clear; BLOCKED or more is blocked. */
  cost(l: number, t: number, r: number, b: number): number {
    let c = 0;
    if (l < this.left || r > this.right || t < this.top || b > this.bottom) c += OUT;
    const s = this.seg;
    for (let i = 0; i < this.segN; i++) {
      const j = i * 5;
      const p = s[j + 4]!;
      if (segmentHitsRect(s[j]!, s[j + 1]!, s[j + 2]!, s[j + 3]!, l - p, t - p, r + p, b + p)) c += HIT;
    }
    const bx = this.box;
    const area = Math.max(1, (r - l) * (b - t));
    for (let i = 0; i < this.boxN; i++) {
      const j = i * 5;
      const ow = Math.min(r, bx[j + 2]!) - Math.max(l, bx[j]!);
      if (ow <= 0) continue;
      const oh = Math.min(b, bx[j + 3]!) - Math.max(t, bx[j + 1]!);
      if (oh <= 0) continue;
      c += (bx[j + 4]! * ow * oh) / area;
    }
    return c;
  }

  /** Fill `out` with candidate `slot` for a label of size tw x th next to `body`, `gap` px from its edge. */
  spot(slot: number, body: LabelBody, tw: number, th: number, gap: number, wide: boolean, out: LabelSpot) {
    const step = Math.floor(slot / 4);
    const side = (wide ? SIDES_WIDE : SIDES_TALL)[slot % 4]!;
    const d = gap + step * th * 1.15;
    let x = body.cx;
    let y = body.cy;
    if (side === 0) y = body.cy + body.h / 2 + d + th / 2;
    else if (side === 1) y = body.cy - body.h / 2 - d - th / 2;
    else if (side === 2) x = body.cx + body.w / 2 + d + tw / 2;
    else x = body.cx - body.w / 2 - d - tw / 2;
    // Slide along the edge it sits on to stay on stage (as far as the stage is wide enough).
    if (side <= 1) x = clampMid(x, this.left + tw / 2, this.right - tw / 2);
    else y = clampMid(y, this.top + th / 2, this.bottom - th / 2);
    out.slot = slot;
    out.step = step;
    out.side = side;
    out.x = x;
    out.y = y;
    out.cost = this.cost(x - tw / 2, y - th / 2, x + tw / 2, y + th / 2);
  }

  /**
   * Choose a spot for a label. `prev` is the slot it used last frame (or -1). The label stays there while it is
   * clear; otherwise it takes the first clear spot in order, or the least bad one. Writes the result to `out`.
   */
  place(body: LabelBody, tw: number, th: number, gap: number, wide: boolean, prev: number, out: LabelSpot): LabelSpot {
    const keep = prev >= 0 && prev < SLOT_COUNT;
    if (keep) {
      this.spot(prev, body, tw, th, gap, wide, out);
      if (out.cost < BLOCKED) return out;
    }
    const prevCost = keep ? out.cost : Infinity;
    let best = -1;
    let bestCost = Infinity;
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (i === prev) continue;
      this.spot(i, body, tw, th, gap, wide, out);
      if (out.cost < BLOCKED) {
        best = i;
        bestCost = out.cost;
        break;
      }
      if (out.cost < bestCost) {
        bestCost = out.cost;
        best = i;
      }
    }
    // Two blocked spots: only move when the new one is clearly better, so a crowded label does not flicker.
    if (keep && !(bestCost < prevCost - 0.5)) best = prev;
    if (best < 0) best = 0;
    this.spot(best, body, tw, th, gap, wide, out);
    return out;
  }
}

function clampMid(v: number, lo: number, hi: number) {
  if (lo > hi) return (lo + hi) / 2;
  return v < lo ? lo : v > hi ? hi : v;
}

/** True when segment (x1, y1)-(x2, y2) touches the rectangle (Liang-Barsky clipping). */
export function segmentHitsRect(x1: number, y1: number, x2: number, y2: number, l: number, t: number, r: number, b: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  // p, q pairs for the four edges.
  for (let e = 0; e < 4; e++) {
    const p = e === 0 ? -dx : e === 1 ? dx : e === 2 ? -dy : dy;
    const q = e === 0 ? x1 - l : e === 1 ? r - x1 : e === 2 ? y1 - t : b - y1;
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const k = q / p;
    if (p < 0) {
      if (k > t1) return false;
      if (k > t0) t0 = k;
    } else {
      if (k < t0) return false;
      if (k < t1) t1 = k;
    }
  }
  return t0 <= t1;
}
