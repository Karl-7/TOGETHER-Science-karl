// Where the pot, soil, roots, leaves and can sit. Pure geometry, shared by the stage and the card.
import { rng } from '../_air/util';
import { LAYERS } from './model';
import { plantPose } from './pose';

export interface Pt {
  x: number;
  y: number;
}

export interface Root {
  /** Points from the stem base down to the root tip. */
  pts: Pt[];
  width: number;
  /** Fractional depth (0 top .. 1 bottom) of the tip, to look up how wet the tip is. */
  tipDepth: number;
}

/** One leaf of the rosette, in its right-facing frame (mirrored by `side`). */
export interface LeafSpec {
  side: -1 | 1;
  /** Angle out from vertical, radians, when fully turgid. */
  spread: number;
  /** Petiole length, px. */
  stalk: number;
  /** Blade length, px. */
  blade: number;
  /** Small offset of the petiole base along the soil, px. */
  dx: number;
  /** 0 young (centre) .. 1 old (outer): older leaves yellow first. */
  age: number;
  /** -1 behind .. 1 in front, for shading. */
  depth: number;
  phase: number;
}

export interface PlantLayout {
  w: number;
  h: number;
  /** Unit: pot width / 10. */
  u: number;
  pot: { cx: number; top: number; bottom: number; w: number; bottomW: number; wall: number; rimH: number };
  soil: { y0: number; y1: number; band: number };
  /** Surface opening of the soil (x range at the soil top). */
  opening: { x0: number; x1: number; y: number };
  shelfY: number;
  stemBase: Pt;
  roots: Root[];
  leaves: LeafSpec[];
  can: { size: number; rest: Pt };
  wide: boolean;
}

/** Inner half-width of the pot at a y between the rim and the bottom. */
export function innerHalfWidth(L: PlantLayout, y: number): number {
  const { pot } = L;
  const f = Math.min(1, Math.max(0, (y - pot.top) / (pot.bottom - pot.top)));
  return (pot.w / 2) * (1 - f) + (pot.bottomW / 2) * f - pot.wall;
}

export function layoutPlant(w: number, h: number, reserveBottom = 130, reserveTop?: number): PlantLayout {
  const wide = w / Math.max(1, h) > 1.1;
  const top = reserveTop ?? (wide ? 40 : 128);
  const avail = Math.max(100, h - top - reserveBottom);
  // The pot is 0.84 of its width tall; the plant stands about 1.05 widths above the rim.
  const PW = Math.max(60, Math.min(w * (wide ? 0.32 : 0.56), avail / 1.95, 400));
  const PH = PW * 0.84;
  // When width limits the pot, lift the whole scene toward the middle instead of leaving a gap above it.
  const spare = Math.max(0, avail - PW * 1.95);
  const potBottom = top + avail - PW * 0.06 - spare * 0.35;
  const potTop = potBottom - PH;
  const cx = wide ? w / 2 : w / 2 - PW * 0.04;
  const wall = PW * 0.055;
  const rimH = PH * 0.13;
  const pot = { cx, top: potTop, bottom: potBottom, w: PW, bottomW: PW * 0.72, wall, rimH };
  const y0 = potTop + rimH * 1.25;
  const y1 = potBottom - wall * 1.2;
  const soil = { y0, y1, band: (y1 - y0) / LAYERS };
  const L0: PlantLayout = {
    w,
    h,
    u: PW / 10,
    pot,
    soil,
    opening: { x0: 0, x1: 0, y: y0 },
    shelfY: potBottom + PW * 0.06,
    stemBase: { x: cx, y: y0 },
    roots: [],
    leaves: [],
    can: { size: PW * 0.28, rest: { x: 0, y: 0 } },
    wide,
  };
  const hw0 = innerHalfWidth(L0, y0);
  L0.opening = { x0: cx - hw0, x1: cx + hw0, y: y0 };
  const cu = L0.can.size;
  L0.can.rest = { x: Math.min(cx + PW / 2 + cu * 1.25, w - cu * 0.95), y: L0.shelfY - cu * 0.4 };

  // Roots: main roots fanning down from the crown, with side branches and finer laterals.
  const r = rng(5);
  const roots: Root[] = [];
  const depth = y1 - y0;
  const mains = 9;
  const clampX = (x: number, y: number) => {
    const lim = innerHalfWidth(L0, Math.min(y, y1)) - PW * 0.03;
    return Math.max(cx - lim, Math.min(cx + lim, x));
  };
  for (let i = 0; i < mains; i++) {
    const f = i / (mains - 1) - 0.5;
    const len = depth * (0.6 + r() * 0.32);
    const ang = f * 1.9 + (r() - 0.5) * 0.25;
    const pts: Pt[] = [];
    const n = 12;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const wob = Math.sin(t * 6 + i * 1.7) * PW * 0.016 * t;
      const y = Math.min(y0 + PW * 0.02 + Math.cos(ang) * len * t, y1 - PW * 0.025);
      pts.push({ x: clampX(cx + Math.sin(ang) * len * t * 0.85 + wob, y), y });
    }
    roots.push({ pts, width: Math.max(1.6, PW * 0.014 * (1 - Math.abs(f) * 0.5)), tipDepth: (pts[n]!.y - y0) / depth });
    for (const at of [4, 7, 9]) {
      if (r() < 0.35) continue;
      const from = pts[at]!;
      const side = r() < 0.5 ? -1 : 1;
      const bl = len * (0.22 + r() * 0.2);
      const bp: Pt[] = [];
      for (let k = 0; k <= 5; k++) {
        const t = k / 5;
        const y = Math.min(from.y + bl * t * (0.5 + r() * 0.15), y1 - PW * 0.025);
        bp.push({ x: clampX(from.x + side * (bl * t * 0.85 + Math.sin(t * 4 + i) * PW * 0.008), y), y });
      }
      roots.push({ pts: bp, width: Math.max(0.9, PW * 0.006), tipDepth: (bp[5]!.y - y0) / depth });
    }
  }
  L0.roots = roots;

  // Leaves: a rosette of broad leaves on long stalks, older ones low and outside, young ones upright.
  const lr = rng(9);
  const N = 9;
  const leaves: LeafSpec[] = [];
  for (let i = 0; i < N; i++) {
    const side: -1 | 1 = i % 2 ? 1 : -1;
    const rank = Math.floor(i / 2) / Math.floor((N - 1) / 2);
    const age = 1 - rank;
    leaves.push({
      side,
      spread: 0.12 + age * 0.95 + (lr() - 0.5) * 0.14,
      stalk: PW * (0.42 + rank * 0.28 + lr() * 0.08),
      blade: PW * (0.36 + (1 - Math.abs(rank - 0.55)) * 0.14 + lr() * 0.04),
      dx: side * PW * (0.01 + lr() * 0.03),
      age,
      depth: i % 3 === 0 ? -1 : i % 3 === 1 ? 1 : 0,
      phase: lr() * 6.28,
    });
  }
  // Draw back leaves first, then front ones.
  L0.leaves = leaves.sort((a, b) => a.depth - b.depth);
  // Keep the whole plant on screen, firm or wilted, on narrow stages.
  let reach = 0;
  for (const t of [1, 0])
    for (const lp of plantPose(L0, t, 0).leaves)
      for (const x of [lp.tip.x, lp.base.x - lp.half, lp.base.x + lp.half]) reach = Math.max(reach, Math.abs(x - cx));
  const room = Math.min(cx, w - cx) - 14;
  if (reach > room) {
    const k = Math.max(0.5, room / reach);
    for (const lf of L0.leaves) {
      lf.stalk *= k;
      lf.blade *= k;
    }
  }
  return L0;
}
