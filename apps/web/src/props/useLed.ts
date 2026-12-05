import { useCallback, useEffect } from 'react';
import { acquireKit, LED_COMMAND_SUPPORTED, sendLed } from './kitLink';

export interface Led {
  /** False when the bridge has no colour command: the calls below do nothing. */
  supported: boolean;
  /** Colour channels 0..255. Returns whether it was sent. */
  setColor: (r: number, g: number, b: number) => boolean;
  off: () => boolean;
}

export function useLed(): Led {
  useEffect(() => acquireKit(), []);
  const setColor = useCallback((r: number, g: number, b: number) => sendLed(r, g, b), []);
  const off = useCallback(() => sendLed(0, 0, 0), []);
  return { supported: LED_COMMAND_SUPPORTED, setColor, off };
}
