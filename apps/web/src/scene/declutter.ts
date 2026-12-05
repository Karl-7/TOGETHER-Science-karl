// Screen-space thinning for in-scene labels: walk labels in priority order and keep each one only when its
// on-screen box clears every label already kept and every reserved box (e.g. a more important tag).

export interface ScreenBox {
  /** Box centre in CSS pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: ScreenBox, b: ScreenBox, gap: number) =>
  Math.abs(a.x - b.x) * 2 < a.w + b.w + gap * 2 && Math.abs(a.y - b.y) * 2 < a.h + b.h + gap * 2;

/** Indices of the boxes to keep, in input (priority) order. Boxes that are null (behind the camera) are dropped. */
export function declutter(boxes: Array<ScreenBox | null>, reserved: ScreenBox[] = [], gap = 4): boolean[] {
  const kept: ScreenBox[] = [];
  return boxes.map((b) => {
    if (!b) return false;
    if (reserved.some((r) => overlaps(b, r, gap)) || kept.some((k) => overlaps(b, k, gap))) return false;
    kept.push(b);
    return true;
  });
}

/** Rough width of a short label in CSS pixels at the 12 px label size (tabular digits ~7 px each). */
export const labelWidth = (text: string, padding = 0) => text.length * 7 + padding;
