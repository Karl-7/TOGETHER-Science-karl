/** The parts of the browser environment the check reads (a subset of Window and Navigator). */
export interface PhoneSignalEnv {
  matchMedia?: (query: string) => { matches: boolean };
  ontouchstart?: unknown;
  maxTouchPoints?: number;
  DeviceOrientationEvent?: unknown;
  DeviceMotionEvent?: unknown;
}

/**
 * True where a phone's motion or microphone sensors are likely: a coarse (touch) pointer, or touch plus
 * motion events. A mouse-only desktop gets no phone button.
 */
export function phoneLikely(env: PhoneSignalEnv | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  if (!env) return false;
  if (typeof env.matchMedia === 'function' && env.matchMedia('(pointer: coarse)').matches) return true;
  const touch = 'ontouchstart' in env || (env.maxTouchPoints ?? 0) > 0;
  return touch && ('DeviceOrientationEvent' in env || 'DeviceMotionEvent' in env);
}
