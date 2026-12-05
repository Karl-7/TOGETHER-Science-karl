// Distance sensor bench: a small time-of-flight sensor aimed at a card standing on a ruler.
// Pure functions only, so the numbers the labs show are testable.
//
// Noise model (simulated, shaped like a small infrared time-of-flight sensor):
//   reading = true distance + bias(d) + spread(d) * gaussian, rounded to whole millimetres
//   bias(d)   = 3 mm + 0.6 % of d          (small, grows slowly with distance)
//   spread(d) = 1.5 mm + 0.5 % of d        (standard deviation; grows with distance)
// A dark card sends back less light: the spread is about 2.5 times larger and some readings
// return nothing at all, more often the further away the card is.

export type Surface = 'light' | 'dark';

/** Card positions the bench allows, in millimetres from the sensor window. */
export const CARD_MIN_MM = 80;
export const CARD_MAX_MM = 700;
/** Ruler length drawn on the bench. */
export const RULER_MM = 750;

export function bias(d: number, surface: Surface = 'light'): number {
  return 3 + 0.006 * d + (surface === 'dark' ? 0.004 * d : 0);
}

export function spread(d: number, surface: Surface = 'light'): number {
  const base = 1.5 + 0.005 * d;
  return surface === 'dark' ? base * 2.5 : base;
}

/** Chance that a reading comes back empty (no echo strong enough). */
export function missChance(d: number, surface: Surface = 'light'): number {
  if (surface === 'light') return 0;
  const x = d / 1000;
  return Math.min(0.7, 0.04 + 0.9 * x * x);
}

/** Small seeded random number generator so the labs and tests are repeatable. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample (Box-Muller). */
export function gaussian(rng: () => number): number {
  let u = rng();
  while (u <= 1e-12) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** One simulated reading in whole millimetres, or null when no echo came back. */
export function readSensor(trueMm: number, surface: Surface, rng: () => number, extraSpread = 1): number | null {
  if (rng() < missChance(trueMm, surface)) return null;
  const value = trueMm + bias(trueMm, surface) + spread(trueMm, surface) * extraSpread * gaussian(rng);
  return Math.max(0, Math.round(value));
}

/** Running mean and sample standard deviation (Welford), plus a count of empty readings. */
export class RunningStats {
  n = 0;
  missed = 0;
  private m = 0;
  private s = 0;

  add(x: number | null): void {
    if (x === null) {
      this.missed += 1;
      return;
    }
    this.n += 1;
    const d = x - this.m;
    this.m += d / this.n;
    this.s += d * (x - this.m);
  }

  get mean(): number {
    return this.n > 0 ? this.m : NaN;
  }

  /** Sample standard deviation; NaN until there are two readings. */
  get sd(): number {
    return this.n > 1 ? Math.sqrt(this.s / (this.n - 1)) : NaN;
  }

  get total(): number {
    return this.n + this.missed;
  }

  reset(): void {
    this.n = 0;
    this.missed = 0;
    this.m = 0;
    this.s = 0;
  }
}

/** Readings per real second for the two speeds the bench offers. */
export const SPEEDS = { real: 2, fast: 12 } as const;
export type Speed = keyof typeof SPEEDS;

/** Snap a dragged card position to whole millimetres inside the bench. */
export function clampCard(mm: number): number {
  return Math.round(Math.min(CARD_MAX_MM, Math.max(CARD_MIN_MM, mm)));
}
