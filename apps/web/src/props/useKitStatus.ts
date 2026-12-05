import { useCallback, useEffect, useState } from 'react';
import { useStation, type StationLink } from '../state/station';
import { kitHub } from './kitHub';
import { acquireKit, connectBridge, connectSerial, kitLinkState, subscribeKitLink, webSerialAvailable } from './kitLink';

/**
 *  live       real kit samples arriving now
 *  waiting    a link is open (bridge or USB) but no real sample yet
 *  simulated  the bridge is running a simulation: samples are ignored, never shown as the kit
 *  none       no kit found
 */
export type KitState = 'live' | 'waiting' | 'simulated' | 'none';

export interface KitStatusInput {
  fresh: boolean;
  linkOpen: boolean;
  stationLink: StationLink;
  ignoredSamples: number;
}

export function deriveKitState(i: KitStatusInput): KitState {
  if (i.fresh) return 'live';
  if (i.ignoredSamples > 0 && (i.linkOpen || i.stationLink === 'bridge')) return 'simulated';
  if (i.linkOpen || i.stationLink === 'bridge') return 'waiting';
  return 'none';
}

export interface KitStatus {
  connected: boolean;
  state: KitState;
  /** Open the picker for a USB kit (Chrome or Edge). */
  canUsb: boolean;
  /** Look for the kit through the local bridge now (the user asked for it). */
  connect: () => void;
  connectUsb: () => Promise<boolean>;
  error?: string;
}

export function useKitStatus(): KitStatus {
  const station = useStation();
  const [, force] = useState(0);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    const stopProbe = useStation.getState().start();
    const release = acquireKit();
    const offLink = subscribeKitLink(() => force((n) => n + 1));
    const t = setInterval(() => force((n) => n + 1), 500);
    return () => { stopProbe(); release(); offLink(); clearInterval(t); };
  }, []);

  const link = kitLinkState();
  const state = deriveKitState({
    fresh: kitHub.anyFresh(performance.now()),
    linkOpen: link.bridgeOpen || link.serialOpen,
    stationLink: station.link,
    ignoredSamples: kitHub.ignored,
  });

  const connect = useCallback(() => {
    setError(undefined);
    connectBridge();
    void useStation.getState().refresh();
  }, []);

  const connectUsb = useCallback(async () => {
    setError(undefined);
    // The kit may sit behind the local bridge rather than a USB port, so asking for it looks there too.
    connectBridge();
    try { await connectSerial(); return true; }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open the USB kit.'); return false; }
  }, []);

  return { connected: state === 'live', state, canUsb: webSerialAvailable(), connect, connectUsb, error };
}
