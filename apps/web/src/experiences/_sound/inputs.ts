// Input adapter for the sound-course experiences: the shared props layer, plus an LED colour setter.
import { useCallback } from 'react';
import { useProp, useLed } from '../../props';

export type { Prop } from '../../props';
export { useProp as useInput };

/** Returns a stable function that sets the kit LED colour (0..255 channels); a no-op when unsupported. */
export function useLedColour() {
  const led = useLed();
  const { setColor } = led;
  return useCallback((r: number, g: number, b: number) => void setColor(r, g, b), [setColor]);
}
