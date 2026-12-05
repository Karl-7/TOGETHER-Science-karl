// Light card against dark card on the same bench. The sensor model lives with the first bench lab;
// this file adds what the comparison needs.
export {
  bias,
  spread,
  missChance,
  readSensor,
  RunningStats,
  mulberry32,
  clampCard,
  SPEEDS,
  CARD_MIN_MM,
  CARD_MAX_MM,
  RULER_MM,
} from '../engineering.repeatability-vs-distance/model';
export type { Surface, Speed } from '../engineering.repeatability-vs-distance/model';

/** Reflectance used to tint the card drawing: matt white about 0.9, matt black about 0.05. */
export const REFLECTANCE = { light: 0.9, dark: 0.05 } as const;

/** Share of readings that came back empty, 0..1 (0 when nothing has been read yet). */
export function missedShare(missed: number, total: number): number {
  return total > 0 ? missed / total : 0;
}
