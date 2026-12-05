// Home preview: the 8 x 8 distance-lattice scene replaying rehearsal data, labelled Rehearsal (never a measurement).
// Interactive: drag to turn the scene (pointer devices), pause, and scrub through the replay; the nearest
// zone distance is read out in text so the preview is meaningful without seeing the canvas.
// Loaded lazily so the page text paints before three.js arrives.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { SCENE_TEMPLATES, resolveFrame } from '@together/scene';
import { IconButton, StatusLine, useReducedMotion, useReportSource } from '../design';
import { useLocale, useT } from '../i18n';
import { SceneView } from '../scene';
import { demoScenario } from '../scene/demoData';
import { shellMessages } from './messages';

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

interface ZoneFrame {
  t: number;
  value: { values: Array<number | null> };
}

/** Nearest valid zone distance (mm) in the rehearsal frame closest to t. */
function nearestAt(frames: ZoneFrame[], t: number): number | null {
  if (frames.length === 0) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  let min: number | null = null;
  for (const v of frames[lo]!.value.values) if (v !== null && (min === null || v < min)) min = v;
  return min;
}

export default function HeroScene() {
  const t = useT(shellMessages);
  const { formatNumber } = useLocale();
  const scenario = useMemo(() => demoScenario('tof-lattice'), []);
  const frames = useMemo(() => {
    const series = scenario.values['channel:tof.zones'] as { samples?: ZoneFrame[] } | undefined;
    return series?.samples ?? [];
  }, [scenario]);
  const [ref, inView] = useInView<HTMLElement>();
  const reduced = useReducedMotion();
  const [time, setTime] = useState(START_T);
  const [playing, setPlaying] = useState(true);
  const captionId = useId();
  const rangeId = useId();

  // Loop the rehearsal while on screen, playing and the tab is visible. Reduced motion: start paused on one frame.
  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);
  useEffect(() => {
    if (!playing || !inView) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setTime((prev) => {
        const next = prev + 1 / TICK_HZ;
        return next >= scenario.duration ? 0 : next;
      });
    }, 1000 / TICK_HZ);
    return () => window.clearInterval(id);
  }, [playing, inView, scenario.duration]);

  const state = useMemo(
    () => resolveFrame(SCENE_TEMPLATES['tof-lattice'], scenario.bindings, scenario.values, time),
    [scenario, time],
  );
  const nearest = nearestAt(frames, time);
  // The preview shows rehearsal data: the top-bar readout says so too.
  useReportSource('synthetic-fixture');

  return (
    <figure ref={ref} className="home-scene" aria-labelledby={captionId}>
      <div className="home-scene__view" role="img" aria-label={t('home.sceneAlt')}>
        <SceneView template="tof-lattice" state={state} source="synthetic-fixture" chrome={false} reducedMotion={reduced} />
      </div>
      <div className="home-scene__top">
        <StatusLine mode="rehearsal" size="sm" announce={false} />
        <span className="home-scene__hint" aria-hidden="true">{t('home.drag')}</span>
      </div>
      <div className="home-scene__bar">
        <IconButton
          label={t(playing ? 'home.pause' : 'home.play')}
          icon={playing ? <Pause size={18} /> : <Play size={18} />}
          onClick={() => setPlaying((p) => !p)}
          className="home-scene__play"
        />
        <label htmlFor={rangeId} className="sr-only">{t('home.time')}</label>
        <input
          id={rangeId}
          className="home-scene__range"
          type="range"
          min={0}
          max={scenario.duration}
          step={0.1}
          value={time}
          onChange={(e) => {
            setPlaying(false);
            setTime(Number(e.target.value));
          }}
          aria-valuetext={`${formatNumber(time, { maximumFractionDigits: 1 })} s`}
        />
        <p className="home-scene__reading" aria-live="off">
          <span className="home-scene__reading-label">{t('home.nearest')}</span>{' '}
          <span className="tnum home-scene__reading-value">{nearest === null ? '–' : `${formatNumber(nearest)} mm`}</span>
        </p>
      </div>
      <figcaption id={captionId} className="sr-only">
        {t('home.sceneCaption')}
      </figcaption>
    </figure>
  );
}
