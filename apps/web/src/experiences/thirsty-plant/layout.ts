// Where the pot, soil, roots and gauge sit. Pure geometry, shared by the stage and the card.
import { rng } from '../_air/util';
import { LAYERS } from './model';

export interface Pt {
  x: number;
  y: number;
}

export interface Root {
  /** Points from the root tip up to the stem base. */
  pts: Pt[];
  width: number;
  /** Fractional depth (0 top .. 1 bottom) of the tip, to look up how wet the tip is. */
  tipDepth: number;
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
  plantH: number;
  roots: Root[];
  gauge: { x: number; y0: number; y1: number; w: number };
  can: { size: number; rest: Pt };
  wide: boolean;
}

/** Inner half-width of the pot at a y between the rim and the bottom. */
export function innerHalfWidth(L: PlantLayout, y: number): number {
  const { pot } = L;
  const f = Math.min(1, Math.max(0, (y - pot.top) / (pot.bottom - pot.top)));
  return (pot.w / 2) * (1 - f) + (pot.bottomW / 2) * f - pot.wall;
}

export function layoutPlant(w: number, h: number, reserveBottom = 96, reserveTop = 64): PlantLayout {
  const wide = w / Math.max(1, h) > 1.1;
  const avail = Math.max(100, h - reserveTop - reserveBottom);
  const PW = Math.max(60, Math.min(w * (wide ? 0.4 : 0.58), avail / 2.1, 430));
  const PH = PW * 0.84;
  const shelfThick = Math.max(10, PW * 0.05);
  const potBottom = reserveTop + avail - shelfThick;
  const potTop = potBottom - PH;
  const cx = w / 2 + (wide ? 0 : PW * 0.02);
  const wall = PW * 0.05;
  const rimH = PH * 0.14;
  const pot = { cx, top: potTop, bottom: potBottom, w: PW, bottomW: PW * 0.72, wall, rimH };
  const y0 = potTop + rimH + PH * 0.015;
  const y1 = potBottom - wall;
  const soil = { y0, y1, band: (y1 - y0) / LAYERS };
  const L0: PlantLayout = {
    w,
    h,
    u: PW / 10,
    pot,
    soil,
    opening: { x0: 0, x1: 0, y: y0 },
    shelfY: potBottom,
    stemBase: { x: cx, y: y0 },
    plantH: PW * 1.2,
    roots: [],
    gauge: { x: 0, y0, y1, w: Math.max(16, PW * 0.07) },
    can: { size: PW * 0.29, rest: { x: 0, y: 0 } },
    wide,
  };
  const hw0 = innerHalfWidth(L0, y0);
  L0.opening = { x0: cx - hw0, x1: cx + hw0, y: y0 };
  L0.gauge.x = Math.max(L0.gauge.w, cx - PW / 2 - Math.max(24, PW * 0.1));
  const cu = L0.can.size;
  L0.can.rest = { x: Math.min(cx + PW / 2 + cu * 1.15, w - cu * 0.8), y: potBottom - cu * 0.36 };

  // Roots: a few main roots fanning down, each with a side branch.
  const r = rng(5);
  const roots: Root[] = [];
  const depth = y1 - y0;
  const mains = 7;
  for (let i = 0; i < mains; i++) {
    const f = i / (mains - 1) - 0.5;
    const len = depth * (0.55 + r() * 0.35);
    const ang = f * 1.7 + (r() - 0.5) * 0.3;
    const pts: Pt[] = [];
    const n = 10;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const wob = Math.sin(t * 5 + i * 1.7) * PW * 0.018 * t;
      let x = cx + Math.sin(ang) * len * t * 0.9 + wob;
      const y = y0 + PW * 0.015 + Math.cos(ang) * len * t;
      const lim = innerHalfWidth(L0, Math.min(y, y1)) - PW * 0.035;
      x = Math.max(cx - lim, Math.min(cx + lim, x));
      pts.push({ x, y: Math.min(y, y1 - PW * 0.03) });
    }
    const main = pts.slice().reverse();
    roots.push({ pts: main, width: Math.max(2.4, PW * 0.017 * (1 - Math.abs(f) * 0.5)), tipDepth: (pts[n]!.y - y0) / depth });
    if (i % 2 === 0) {
      const from = pts[5]!;
      const side = f >= 0 ? 1 : -1;
      const bp: Pt[] = [];
      const bl = len * 0.4;
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        const x = from.x + side * (bl * t * 0.8 + Math.sin(t * 4 + i) * PW * 0.01);
        const y = from.y + bl * t * 0.6;
        const lim = innerHalfWidth(L0, Math.min(y, y1)) - PW * 0.035;
        bp.push({ x: Math.max(cx - lim, Math.min(cx + lim, x)), y: Math.min(y, y1 - PW * 0.03) });
      }
      // The branch joins its main root: tip to junction, then down the main root's path up to the base.
      const joined = bp.slice().reverse().concat(pts.slice(0, 6).reverse());
      roots.push({ pts: joined, width: Math.max(1.6, PW * 0.01), tipDepth: (bp[6]!.y - y0) / depth });
    }
  }
  L0.roots = roots;
  return L0;
}
