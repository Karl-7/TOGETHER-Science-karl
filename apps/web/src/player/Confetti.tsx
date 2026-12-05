import { useMemo } from 'react';

const COLOURS = ['var(--course-forces)', 'var(--course-matter)', 'var(--course-sound)', 'var(--course-air)', '#ffc53d', '#ff6b9d'];

/** Tasteful confetti: CSS only, deterministic, hidden when the child prefers reduced motion (a glow stays). */
export function Confetti({ count = 44 }: { count?: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
        return {
          left: `${r(1) * 100}%`,
          delay: `${r(2) * 0.6}s`,
          dur: `${2.4 + r(3) * 1.8}s`,
          size: 8 + Math.round(r(4) * 8),
          drift: `${(r(5) - 0.5) * 160}px`,
          spin: `${(r(6) > 0.5 ? 1 : -1) * (360 + r(7) * 540)}deg`,
          colour: COLOURS[i % COLOURS.length],
          round: r(8) > 0.55,
        };
      }),
    [count],
  );
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <i
          key={i}
          style={{
            left: b.left,
            width: b.size,
            height: b.round ? b.size : b.size * 0.5,
            background: b.colour,
            borderRadius: b.round ? '50%' : 2,
            animationDelay: b.delay,
            animationDuration: b.dur,
            ['--drift' as string]: b.drift,
            ['--spin' as string]: b.spin,
          }}
        />
      ))}
    </div>
  );
}
