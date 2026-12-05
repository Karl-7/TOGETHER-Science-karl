// The course-card thumbnail of a lab experiment. The engine and the drawing load on demand the first time a card
// plays; all cards then share one loop (./thumbs).
import { useEffect, useRef } from 'react';

export function LabCard({ presetId, playing }: { presetId: string; playing: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!playing) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import('./thumbs').then(({ startThumb }) => {
      if (!cancelled && ref.current) stop = startThumb(ref.current, presetId);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [playing, presetId]);
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block', background: '#10141a' }} aria-hidden="true" />;
}
