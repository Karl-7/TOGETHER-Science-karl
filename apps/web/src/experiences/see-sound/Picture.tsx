/** Draws a sine wave from x0 across `width`, centred on `cy`, with the given height `amp`. */
function wave(x0: number, cy: number, amp: number, width = 100, cycles = 2) {
  const steps = 60;
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * width;
    const x = x0 + t;
    const y = cy - amp * Math.sin((2 * Math.PI * cycles * t) / width);
    points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return points.join(' ');
}

/** The "why" picture: a quiet sound makes a short wave, a loud sound makes a tall one. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="A short wave for a quiet sound beside a tall wave for a loud sound" width="100%" style={{ maxHeight: 240 }}>
      <path d="M10 120 H110 M130 120 H230" stroke="#e1e6f2" strokeWidth="3" strokeLinecap="round" />
      <path d={wave(20, 120, 14)} fill="none" stroke="#7048e8" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d={wave(130, 120, 52)} fill="none" stroke="#7048e8" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
