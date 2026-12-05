// The plant's shape for a moment in time: each leaf stalk and blade, from how turgid the plant is. Pure geometry.
import { clamp, lerp } from '../_air/util';
import type { LeafSpec, PlantLayout, Pt } from './layout';

export interface LeafPose {
  spec: LeafSpec;
  /** Stalk from the crown out to the blade, world px. */
  stalk: Pt[];
  /** Blade base (end of the stalk), world angle of the midrib, length and half-width, px. */
  base: Pt;
  angle: number;
  length: number;
  half: number;
  tip: Pt;
}

export interface PlantPose {
  leaves: LeafPose[];
  /** Highest point of the plant (smallest y). */
  top: number;
}

const SEG = 5;

/** Leaves held out on stiff stalks when turgor is 1; stalks arch over and blades hang as it falls. */
export function plantPose(L: PlantLayout, turgor: number, time: number): PlantPose {
  const wilt = 1 - clamp(turgor);
  let top = Infinity;
  const leaves = L.leaves.map((s) => {
    const sway = Math.sin(time * 0.8 + s.phase) * 0.028 * (1 - 0.5 * wilt);
    // Right-facing canvas angle; mirrored for left-side leaves.
    const a0 = -Math.PI / 2 + s.spread * (1 + 0.3 * wilt) + sway;
    const bend = 0.22 + wilt * (1.5 + s.age * 0.6);
    const len = s.stalk * (1 - 0.1 * wilt);
    const base = { x: L.stemBase.x + s.dx, y: L.stemBase.y };
    const stalk: Pt[] = [base];
    let x = 0;
    let y = 0;
    let a = a0;
    for (let k = 1; k <= SEG; k++) {
      const t = k / SEG;
      a = a0 + bend * Math.pow(t, 1.3);
      x += Math.cos(a) * (len / SEG);
      y += Math.sin(a) * (len / SEG);
      stalk.push({ x: base.x + s.side * x, y: base.y + y });
    }
    const right = Math.min(Math.PI / 2 + 0.3, a + lerp(0.28, 0.85, wilt));
    const angle = s.side > 0 ? right : Math.PI - right;
    const length = s.blade * (1 - 0.14 * wilt);
    const half = s.blade * 0.3 * (1 - 0.42 * wilt);
    const b = stalk[SEG]!;
    const tip = { x: b.x + Math.cos(angle) * length, y: b.y + Math.sin(angle) * length };
    top = Math.min(top, b.y - half, tip.y);
    return { spec: s, stalk, base: b, angle, length, half, tip };
  });
  return { leaves, top };
}
