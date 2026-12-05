// Tiny looping canvas for gallery cards. Fills its parent, runs at most at DPR 1.5, only while `playing`
// and on screen, and shows a still frame (at `stillTime`) when paused or when reduced motion is asked for.
import { useRef } from 'react';
import { useCanvas2D, type CanvasFrame } from './useCanvas2D';
import { usePalette, type SimPalette } from './palette';
import './kit.css';

export interface ThumbCanvasProps {
  playing: boolean;
  /** Draw one frame at time t (seconds). */
  draw(f: CanvasFrame, pal: SimPalette, t: number): void;
  /** Time used for the still frame. */
  stillTime?: number;
}

export function ThumbCanvas({ playing, draw, stillTime = 0.6 }: ThumbCanvasProps) {
  const pal = usePalette();
  const t = useRef(stillTime);
  const { ref } = useCanvas2D(
    (f) => {
      if (f.reduced) t.current = stillTime;
      else t.current += f.dt;
      draw(f, pal, t.current);
    },
    { running: playing, maxDpr: 1.5 },
  );
  return <canvas ref={ref} aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }} />;
}
