// Home hero visual: the distance-lattice scene replaying labelled rehearsal data (never shown as a measurement).
// Loaded lazily so the page text paints before three.js arrives.
import { useEffect, useMemo, useRef, useState } from 'react';
import { SCENE_TEMPLATES, resolveFrame } from '@together/scene';
import { SceneView } from '../scene';
import { demoScenario } from '../scene/demoData';

const START_T = 6.4;
/** Scene updates per second. The rehearsal data itself is 15 frames/s; 10 keeps a weak laptop calm. */
const TICK_HZ = 10;

function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, inView] as const;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

export default function HeroScene({ label }: { label: string }) {
  const scenario = useMemo(() => demoScenario('tof-lattice'), []);
  const [ref, inView] = useInView<HTMLDivElement>();
  const reduced = useReducedMotion();
  const [t, setT] = useState(START_T);

  // Loop the rehearsal while the hero is on screen and the tab is visible. Reduced motion: one still frame.
  useEffect(() => {
    if (reduced || !inView) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setT((prev) => {
        const next = prev + 1 / TICK_HZ;
        return next >= scenario.duration ? 0 : next;
      });
    }, 1000 / TICK_HZ);
    return () => window.clearInterval(id);
  }, [reduced, inView, scenario.duration]);

  const state = useMemo(
    () => resolveFrame(SCENE_TEMPLATES['tof-lattice'], scenario.bindings, scenario.values, t),
    [scenario, t],
  );

  return (
    <div ref={ref} className="home-scene__view" role="img" aria-label={label}>
      <SceneView template="tof-lattice" state={state} source="synthetic-fixture" chrome={false} reducedMotion={reduced} />
    </div>
  );
}
