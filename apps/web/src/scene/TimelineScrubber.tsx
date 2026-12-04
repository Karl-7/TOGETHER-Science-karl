// Timeline scrubber for replay. Drives time only; the scene re-renders because its state changes.
import { useCallback, useEffect, useRef, useState } from 'react';
import './scene.css';

export interface TimelineScrubberProps {
  t0: number;
  t1: number;
  t: number;
  onChange: (t: number) => void;
  playing?: boolean;
  onPlayingChange?: (playing: boolean) => void;
  /** Event times drawn as ticks above the track (e.g. measured pass events). */
  marks?: number[];
  step?: number;
  label?: string;
}

export function TimelineScrubber({ t0, t1, t, onChange, playing, onPlayingChange, marks, step = 0.01, label = 'Time' }: TimelineScrubberProps) {
  const span = Math.max(1e-9, t1 - t0);
  return (
    <div className="tg-timeline">
      {onPlayingChange ? (
        <button type="button" className="tg-timeline__play" onClick={() => onPlayingChange(!playing)} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="1.5" width="3" height="9" rx="0.8" fill="currentColor" /><rect x="7" y="1.5" width="3" height="9" rx="0.8" fill="currentColor" /></svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.6v8.8L10.4 6z" fill="currentColor" /></svg>
          )}
        </button>
      ) : <span />}
      <div className="tg-timeline__track">
        <div className="tg-timeline__marks" aria-hidden="true">
          {(marks ?? []).filter((m) => m >= t0 && m <= t1).map((m, i) => (
            <span key={i} className="tg-timeline__mark" style={{ left: `${((m - t0) / span) * 100}%` }} />
          ))}
        </div>
        <input
          className="tg-timeline__range"
          type="range"
          min={t0}
          max={t1}
          step={step}
          value={Math.min(t1, Math.max(t0, t))}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          aria-valuetext={`${(t - t0).toFixed(2)} seconds`}
        />
      </div>
      <span className="tg-timeline__time"><b>{(t - t0).toFixed(2)}</b> / {span.toFixed(1)} s</span>
    </div>
  );
}

/** A replay clock: advances t in real time while playing and stops at t1. Independent of the 3D render loop. */
export function useReplayClock(t0: number, t1: number, { rate = 1, loop = false, initial }: { rate?: number; loop?: boolean; initial?: number } = {}) {
  const [t, setT] = useState(() => Math.min(t1, Math.max(t0, initial ?? t0)));
  const [playing, setPlaying] = useState(false);
  const raf = useRef(0);
  const last = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!playing) return;
    last.current = performance.now();
    if (tRef.current >= t1) setT(t0);
    const tick = (now: number) => {
      const dt = ((now - last.current) / 1000) * rate;
      last.current = now;
      let next = tRef.current + dt;
      if (next >= t1) {
        if (loop) next = t0 + ((next - t0) % (t1 - t0));
        else {
          setT(t1);
          setPlaying(false);
          return;
        }
      }
      setT(next);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, t0, t1, rate, loop]);

  const seek = useCallback((v: number) => setT(Math.min(t1, Math.max(t0, v))), [t0, t1]);
  return { t, seek, playing, setPlaying };
}
