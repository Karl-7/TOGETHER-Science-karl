import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Prop, PropKind, PropOptions, PropReading, PropSource } from './types';
import { fromNormalized, resolveConfig, toNormalized } from './config';
import { kitHub } from './kitHub';
import { acquireKit } from './kitLink';
import { phoneHub } from './phoneHub';
import { availableSources, candidates, pickSource, rawFor } from './resolve';
import { Smoother } from './smoothing';
import { usePropsStore } from './store';
import { usePhoneNeed } from './phoneNeeds';

const RENDER_EVERY_MS = 33;

/** Needs a tap: iOS motion permission, or the microphone. */
function phoneNeedsTap(kind: PropKind, motion: string, mic: string): boolean {
  const need = resolveConfig(kind).phone;
  return (need === 'motion' && motion === 'needs-tap') || (need === 'mic' && mic === 'needs-tap');
}

/**
 * One physical quantity, from the best source available: the kit, else the phone, else touch.
 * The value is smoothed (calm when still, quick when you move) and `source` is only 'kit' while real
 * samples from the kit are arriving.
 */
export function useProp(kind: PropKind, opts: PropOptions = {}): Prop {
  const { min, max, threshold, full, steps, initial, raw } = opts;
  const cfg = useMemo(
    () => resolveConfig(kind, { min, max, threshold, full, steps, initial, raw }),
    [kind, min, max, threshold, full, steps, initial, raw],
  );
  const smoother = useRef<Smoother>(new Smoother(cfg.smooth));
  const sourceRef = useRef<PropSource>('touch');
  const initialReading = (): PropReading => ({
    value: fromNormalized(cfg, cfg.initial), unit: cfg.unit, normalized: cfg.initial, source: 'touch', ready: true,
  });
  const latest = useRef<PropReading>(initialReading());
  const [reading, setReading] = useState<PropReading>(latest.current);
  const [avail, setAvail] = useState<PropSource[]>(['touch']);

  const phone = useSyncExternalStore(phoneHub.subscribe.bind(phoneHub), () => phoneHub.snapshot());
  const preferred = usePropsStore((s) => s.pref[kind]);
  const micHeld = useRef(false);
  const alive = useRef(true);
  const prefRef = useRef(preferred);
  prefRef.current = preferred;

  useEffect(() => {
    smoother.current = new Smoother(cfg.smooth);
    sourceRef.current = 'touch';
  }, [cfg]);

  useEffect(() => {
    phoneHub.init();
    alive.current = true;
    const releaseKit = acquireKit();
    const unmount = usePropsStore.getState().mount(kind);
    return () => {
      alive.current = false;
      releaseKit();
      unmount();
      if (micHeld.current) phoneHub.releaseMic();
      micHeld.current = false;
    };
  }, [kind]);

  useEffect(() => {
    let frame = 0;
    let lastRender = -Infinity;
    let lastAvail = 'touch';
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const now = performance.now();
      const st = usePropsStore.getState();
      const cand = candidates(kind, cfg, now, kitHub, phoneHub.snapshot());
      const source = pickSource(cand, prefRef.current);
      if (source !== sourceRef.current) { smoother.current.reset(); sourceRef.current = source; }
      const r = rawFor(source, cand, st.touch[kind], cfg);
      const n = smoother.current.step(toNormalized(cfg, r.value), now);
      latest.current = { value: fromNormalized(cfg, n), unit: cfg.unit, normalized: n, source, ready: true };
      if (now - lastRender >= RENDER_EVERY_MS) {
        lastRender = now;
        setReading(latest.current);
        const a = availableSources(cand);
        const key = a.join();
        if (key !== lastAvail) { lastAvail = key; setAvail(a); }
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [kind, cfg]);

  const requestPhone = useCallback(async () => {
    if (cfg.phone === 'motion') return phoneHub.requestMotion();
    if (cfg.phone === 'mic') {
      if (micHeld.current) return true;
      const ok = await phoneHub.requestMic();
      micHeld.current = ok;
      if (ok && !alive.current) { phoneHub.releaseMic(); micHeld.current = false; }
      return ok;
    }
    return false;
  }, [cfg.phone]);

  // List this prop's phone sensor for the player's single phone button, unless the kit or touch drives it.
  usePhoneNeed(kind, cfg.phone, reading.source !== 'kit' && preferred !== 'touch', requestPhone);

  const setTouch = useCallback((v: number) => usePropsStore.getState().setTouch(kind, v), [kind]);
  const select = useCallback((s: PropSource | undefined) => usePropsStore.getState().setPref(kind, s), [kind]);
  const read = useCallback(() => latest.current, []);

  return {
    ...reading,
    requestPhone, setTouch, read, select,
    available: avail,
    preferred,
    phoneSupported: cfg.phone === 'motion' ? phone.motion !== 'unsupported' : cfg.phone === 'mic' ? phone.mic !== 'unsupported' : false,
    phoneNeedsTap: phoneNeedsTap(kind, phone.motion, phone.mic),
  };
}
