/** The "why" picture: still particles, flowing particles, fast particles. */
export function Picture() {
  const dots = (cx: number, cy: number, pts: [number, number][], fill: string) =>
    pts.map(([x, y], i) => <circle key={`${cx}${i}`} cx={cx + x} cy={cy + y} r="7" fill={fill} />);
  const grid: [number, number][] = [[-14, -14], [14, -14], [-14, 14], [14, 14], [0, 0]];
  return (
    <svg viewBox="0 0 330 130" role="img" aria-label="Cold particles sit still, warm ones flow, hot ones fly" width="100%" style={{ maxHeight: 200 }}>
      {dots(55, 65, grid, '#9ad8ff')}
      {dots(165, 65, [[-18, 18], [4, 22], [24, 10], [-6, 0], [14, -6]], '#3d9bff')}
      {dots(275, 65, [[-26, -30], [20, -14], [-10, 26], [30, 24], [-30, 8]], '#ff9a4a')}
      <g stroke="#ff9a4a" strokeWidth="3" strokeLinecap="round">
        <path d="M247 20 l-8 -8 M295 36 l10 -6 M262 98 l-6 10" />
      </g>
    </svg>
  );
}
