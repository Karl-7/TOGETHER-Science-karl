// Input for the Forces & Fields experiences: the shared prop layer when it is present, with a touch-only stand-in
// so the stages still work (and can be previewed) on their own.
import { useCallback, useRef, useState } from 'react';
import type { Prop, PropKind, PropOptions, PropReading } from '../../props/types';

type UseProp = (kind: PropKind, opts?: PropOptions) => Prop;

const found = import.meta.glob<{ useProp?: UseProp }>('../../props/index.{ts,tsx}', { eager: true });
const shared = Object.values(found).find((m) => typeof m.useProp === 'function')?.useProp;

const RANGE: Partial<Record<PropKind, [number, number, string]>> = { distance: [0, 500, 'mm'], button: [0, 1, ''] };

const useTouchOnly: UseProp = (kind, opts = {}) => {
  const [lo, hi, unit] = RANGE[kind] ?? [0, 1, ''];
  const min = opts.min ?? lo;
  const max = opts.max ?? hi;
  const [n, setN] = useState(opts.initial ?? (kind === 'distance' ? 1 : 0));
  const latest = useRef(n);
  latest.current = n;
  const read = useCallback(
    (): PropReading => ({
      value: min + latest.current * (max - min),
      unit,
      normalized: latest.current,
      source: 'touch',
      ready: true,
    }),
    [min, max, unit],
  );
  const setTouch = useCallback((v: number) => {
    latest.current = Math.min(1, Math.max(0, v));
    setN(latest.current);
  }, []);
  return {
    ...read(),
    requestPhone: async () => false,
    setTouch,
    read,
    available: ['touch'],
    select: () => {},
    preferred: undefined,
    phoneSupported: false,
    phoneNeedsTap: false,
  };
};

/** The shared `useProp` when the prop layer exists, otherwise a touch-only stand-in. */
export const useProp: UseProp = shared ?? useTouchOnly;
