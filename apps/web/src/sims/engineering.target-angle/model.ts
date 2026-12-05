// Tilted card: the sensor reports the nearest point of the card it can see inside its view.
//
// The card is turned about its centre, which stays on the sensor's axis at distance D.
// Its plane is then D·cos(tilt) from the sensor (the perpendicular distance). The nearest point
// of that plane lies at angle `tilt` off the axis, so while the tilt is smaller than half the
// view (about 22°) and that point is still on the card, the reading follows D·cos(tilt).
// Past that, the nearest point the sensor can see is at the edge of its view or the edge of
// the card, and the reading climbs back above the D·cos(tilt) line.
import { bias, gaussian, missChance, spread } from '../engineering.repeatability-vs-distance/model';

export const AXIS_MM = 300;
/** Half the width of an A4 card standing on its long edge. */
export const CARD_HALF_MM = 105;
/** Half the sensor's square view, degrees. */
export const HALF_VIEW_DEG = 22.5;
export const TILT_MAX_DEG = 60;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** The simple prediction: perpendicular distance to the tilted card. */
export function cosModel(d: number, tiltDeg: number): number {
  return d * Math.cos(rad(tiltDeg));
}

/**
 * Distance to the nearest point of the card inside the view, in mm.
 * Card points: P(s) = (D - s·sin a, s·cos a) for s in [-w, w].
 */
export function nearestVisible(d: number, tiltDeg: number, halfCard = CARD_HALF_MM, halfViewDeg = HALF_VIEW_DEG): number {
  const a = rad(tiltDeg);
  const tanView = Math.tan(rad(halfViewDeg));
  let best = Infinity;
  const steps = 600;
  for (let i = 0; i <= steps; i++) {
    const s = -halfCard + (2 * halfCard * i) / steps;
    const x = d - s * Math.sin(a);
    const y = s * Math.cos(a);
    if (x <= 0 || Math.abs(y) > x * tanView + 1e-9) continue;
    const r = Math.hypot(x, y);
    if (r < best) best = r;
  }
  return best;
}

/** Spread grows as the card tilts: the returned light is smeared over a range of depths. */
export function tiltSpread(d: number, tiltDeg: number): number {
  return spread(d) * (1 + 2.2 * Math.sin(rad(tiltDeg)));
}

/** One simulated reading (mm) for the tilted card, or null if no echo came back. */
export function readTilted(d: number, tiltDeg: number, rng: () => number): number | null {
  const near = nearestVisible(d, tiltDeg);
  // Less light comes straight back from a steeply tilted card.
  const miss = missChance(near, 'light') + Math.max(0, Math.sin(rad(tiltDeg)) - 0.6) * 0.5;
  if (rng() < miss) return null;
  const value = near + bias(near) + tiltSpread(d, tiltDeg) * gaussian(rng);
  return Math.max(0, Math.round(value));
}
