import { create } from 'zustand';
import { useCallback, useEffect, useId, useRef, useSyncExternalStore } from 'react';
import type { PropKind } from './types';
import { phoneHub, type PhoneSnapshot } from './phoneHub';

/** A phone sensor a mounted prop reads. */
export type PhoneSensor = 'motion' | 'mic';

export interface PhoneNeed {
  kind: PropKind;
  sensor: PhoneSensor;
  /** Asks the browser for this prop's sensor. Must run from a tap. */
  request: () => Promise<boolean>;
}

interface PhoneNeedsStore {
  needs: Record<string, PhoneNeed>;
  put: (id: string, need: PhoneNeed) => void;
  drop: (id: string) => void;
}

/**
 * Every mounted prop that wants a phone sensor is listed here, so the player can show one phone
 * button for all of them instead of one per prop.
 */
export const usePhoneNeeds = create<PhoneNeedsStore>()((set) => ({
  needs: {},
  put: (id, need) => set((s) => ({ needs: { ...s.needs, [id]: need } })),
  drop: (id) => set((s) => {
    if (!(id in s.needs)) return s;
    const needs = { ...s.needs };
    delete needs[id];
    return { needs };
  }),
}));

/**
 * Lists this prop while `wanted` is true (its phone sensor could be the source now). Unlisted on
 * change or unmount.
 */
export function usePhoneNeed(kind: PropKind, sensor: PhoneSensor | null, wanted: boolean, request: () => Promise<boolean>): void {
  const id = useId();
  const requestRef = useRef(request);
  requestRef.current = request;
  const listed = sensor !== null && wanted;
  useEffect(() => {
    if (!listed || sensor === null) return;
    usePhoneNeeds.getState().put(id, { kind, sensor, request: () => requestRef.current() });
    return () => usePhoneNeeds.getState().drop(id);
  }, [id, kind, sensor, listed]);
}

/** True when a listed sensor is waiting for a tap. */
export function needsTap(needs: PhoneNeed[], phone: Pick<PhoneSnapshot, 'motion' | 'mic'>): boolean {
  return needs.some((n) => (n.sensor === 'motion' ? phone.motion : phone.mic) === 'needs-tap');
}

/** Asks for every listed sensor from one tap. Concurrent requests for the same sensor share one prompt. */
export async function requestNeeds(needs: PhoneNeed[]): Promise<boolean> {
  if (needs.length === 0) return false;
  const results = await Promise.all(needs.map((n) => n.request()));
  return results.every(Boolean);
}

const subscribePhone = (cb: () => void) => phoneHub.subscribe(cb);
const phoneSnapshot = () => phoneHub.snapshot();

/** The single phone button's state: whether to show it, and the one tap that asks for every listed sensor. */
export function usePhoneTap(): { visible: boolean; request: () => Promise<boolean> } {
  const needs = Object.values(usePhoneNeeds((s) => s.needs));
  const phone = useSyncExternalStore(subscribePhone, phoneSnapshot);
  const visible = needsTap(needs, phone);
  const request = useCallback(() => requestNeeds(needs), [needs]);
  return { visible, request };
}
