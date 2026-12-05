export type PropKind =
  | 'distance' | 'tilt' | 'pourRate' | 'shake' | 'sound' | 'pitch'
  | 'temperature' | 'co2' | 'moisture' | 'knob' | 'button' | 'button2';

export type PropSource = 'kit' | 'phone' | 'touch';

export interface PropOptions {
  /** Override the physical range used for `normalized`. */
  min?: number;
  max?: number;
  /** pourRate: tilt (degrees) where pouring starts. Default 30. */
  threshold?: number;
  /** pourRate: tilt (degrees) of a full pour. Default 100. */
  full?: number;
  /** knob: detents across the full range. Default 32. */
  steps?: number;
  /** Touch value (0..1) before the first drag. */
  initial?: number;
  /** Turn smoothing off (the value follows the source exactly). */
  raw?: boolean;
}

export interface PropReading {
  value: number;
  unit: string;
  /** 0..1 over the sensible range for this kind. */
  normalized: number;
  source: PropSource;
  /** True when the active source is delivering real values now (touch is always ready). */
  ready: boolean;
}

export interface Prop extends PropReading {
  /** Ask the browser for this kind's phone sensors (iOS needs this from a tap). */
  requestPhone: () => Promise<boolean>;
  /** Drive the touch source, 0..1. The stage maps a drag to this. */
  setTouch: (v: number) => void;
  /** Latest values without waiting for a render (use inside canvas loops). */
  read: () => PropReading;
  /** Sources that can drive this kind right now. */
  available: PropSource[];
  /** Pick a source (undefined = automatic: kit, then phone, then touch). */
  select: (s: PropSource | undefined) => void;
  /** The source the user picked, if any. */
  preferred: PropSource | undefined;
  /** Can the phone supply this kind at all on this device. */
  phoneSupported: boolean;
  /** The phone sensor for this kind is waiting for a tap (iOS motion, or the microphone). */
  phoneNeedsTap: boolean;
}
