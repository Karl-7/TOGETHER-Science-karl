import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useStation } from '../state/station';
import { acquireKit, kitLinkState, sendLed, subscribeKitLink } from './kitLink';

export interface Led {
  /** True only while the bridge is connected and the station has a neopixel module (or its module list is unknown). */
  supported: boolean;
  /** Colour channels 0..255. Returns whether it was sent. */
  setColor: (r: number, g: number, b: number) => boolean;
  off: () => boolean;
}

interface ModuleEntry { moduleId: string }

/**
 * Pure rule for `supported`. An unknown module list (the station has not described itself yet) counts
 * as "maybe": the colour then depends on the bridge link alone, which is still a real connection.
 */
export function ledSupported(bridgeOpen: boolean, modules: ModuleEntry[] | undefined): boolean {
  if (!bridgeOpen) return false;
  if (modules === undefined) return true;
  return modules.some((m) => m.moduleId === 'neopixel');
}

const subscribeBridge = (cb: () => void) => subscribeKitLink(cb);
const bridgeOpenNow = () => kitLinkState().bridgeOpen;

export function useLed(): Led {
  useEffect(() => acquireKit(), []);
  // The station's describe message carries the module list; probing keeps it fresh.
  useEffect(() => useStation.getState().start(), []);
  const bridgeOpen = useSyncExternalStore(subscribeBridge, bridgeOpenNow);
  const modules = useStation((s) => s.profile?.modules);
  const supported = ledSupported(bridgeOpen, modules);

  const setColor = useCallback(
    (r: number, g: number, b: number) => (supported ? sendLed(r, g, b) : false),
    [supported],
  );
  const off = useCallback(() => (supported ? sendLed(0, 0, 0) : false), [supported]);
  return { supported, setColor, off };
}
