// The plant's shape for a moment in time: stem, leaves, flower head. Pure geometry.
import { clamp, lerp } from '../_air/util';
import type { Pt, PlantLayout } from './layout';
import type { Stage } from './model';

export interface LeafPose {
  /** Stem from the base up to the leaf node, then the midrib out to the tip: the path water travels. */
  path: Pt[];
  /** Outline polygon (left edge out, right edge back). */
  outline: Pt[];
  node: Pt;
  tip: Pt;
  scale: number;
  /** 0..1 position along the stem. */
  t: number;
  slot: number;
}

export interface PlantPose {
  stem: Pt[];
  leaves: LeafPose[];
  head: Pt;
  headAngle: number;
  /** Stem width in px at the base. */
  stemW: number;
}

interface Slot {
  t: number;
  side: -1 | 1;
  size: number;
}
const SLOTS: Slot[] = [
  { t: 0.3, side: -1, size: 1 },
  { t: 0.3, side: 1, size: 1 },
  { t: 0.54, side: -1, size: 0.92 },
  { t: 0.54, side: 1, size: 0.92 },
  { t: 0.74, side: 1, size: 0.95 },
  { t: 1, side: -1, size: 0.5 },
  { t: 1, side: 1, size: 0.5 },
];
/** The slot that grows as the new leaf. */
export const NEW_LEAF_SLOT = 4;

const outBack = (t: number) => {
  const c1 = 1.9;
  const c3 = c1 + 1;
  const x = clamp(t);
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

const SEGMENTS = 18;
const DEG = Math.PI / 180;

export function plantPose(L: PlantLayout, droop: number, stage: Stage, time: number, dir = 1): PlantPose {
  const grow = clamp(stage.leaf * 0.5 + stage.bud * 0.3 + stage.bloom * 0.2);
  const H = L.plantH * lerp(0.6, 0.88, grow) * (1 - 0.1 * droop);
  const seg = H / SEGMENTS;
  const stem: Pt[] = [{ ...L.stemBase }];
  const angles: number[] = [-90 * DEG];
  let x = L.stemBase.x;
  let y = L.stemBase.y;
  for (let i = 1; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS;
    const sway = Math.sin(time * 1.1 + t * 2) * 1.6 * DEG * t * (1 - droop * 0.6);
    const a = -90 * DEG + dir * droop * 104 * DEG * Math.pow(t, 1.5) + sway;
    angles.push(a);
    x += Math.cos(a) * seg;
    y += Math.sin(a) * seg;
    stem.push({ x, y });
  }
  const at = (t: number) => {
    const f = clamp(t) * SEGMENTS;
    const i = Math.min(SEGMENTS - 1, Math.floor(f));
    const k = f - i;
    const a = stem[i]!;
    const b = stem[i + 1]!;
    return { p: { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) }, ang: lerp(angles[i]!, angles[i + 1]!, k), i };
  };

  const leaves: LeafPose[] = [];
  SLOTS.forEach((s, slot) => {
    let sc = 1;
    if (slot === NEW_LEAF_SLOT) sc = outBack(stage.leaf);
    if (s.t >= 1) sc = lerp(1, 0.85, stage.bud);
    if (sc <= 0.02) return;
    const { p, ang, i } = at(s.t);
    const L0 = L.u * 3.5 * s.size * sc;
    const wid = L0 * 0.36;
    const off = lerp(52 * DEG, 128 * DEG, droop) + (s.t >= 1 ? 8 * DEG : 0);
    const curl = lerp(12 * DEG, 46 * DEG, droop);
    const mid: Pt[] = [{ ...p }];
    let a = ang + s.side * off;
    let cx = p.x;
    let cy = p.y;
    const n = 9;
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      a += s.side * (curl / n) * (0.4 + u * 1.2);
      cx += Math.cos(a) * (L0 / n);
      cy += Math.sin(a) * (L0 / n);
      mid.push({ x: cx, y: cy });
    }
    const left: Pt[] = [];
    const right: Pt[] = [];
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      const prev = mid[Math.max(0, k - 1)]!;
      const next = mid[Math.min(n, k + 1)]!;
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;
      const w = wid * Math.sin(Math.PI * Math.pow(u, 0.75)) * (1 - 0.12 * u);
      left.push({ x: mid[k]!.x + nx * w, y: mid[k]!.y + ny * w });
      right.push({ x: mid[k]!.x - nx * w, y: mid[k]!.y - ny * w });
    }
    leaves.push({
      path: stem.slice(0, i + 1).concat(mid),
      outline: left.concat(right.reverse()),
      node: p,
      tip: mid[n]!,
      scale: sc,
      t: s.t,
      slot,
    });
  });

  const top = stem[SEGMENTS]!;
  return { stem, leaves, head: top, headAngle: angles[SEGMENTS]!, stemW: Math.max(3, L.u * 0.42) };
}

/** Point at fraction s (0..1) along a polyline. */
export function along(pts: Pt[], s: number, lens?: number[]): Pt {
  const n = pts.length;
  if (n === 0) return { x: 0, y: 0 };
  if (n === 1) return pts[0]!;
  const cum = lens ?? cumulative(pts);
  const total = cum[n - 1]!;
  const d = clamp(s) * total;
  let i = 1;
  while (i < n - 1 && cum[i]! < d) i++;
  const a = pts[i - 1]!;
  const b = pts[i]!;
  const span = cum[i]! - cum[i - 1]! || 1;
  const k = (d - cum[i - 1]!) / span;
  return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) };
}

export function cumulative(pts: Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  return out;
}
