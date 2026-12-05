/** Draws a downhill arrow starting at (x, y) along a unit direction (dx, dy), with the given length and head. */
function downhillArrow(x: number, y: number, dx: number, dy: number, length: number) {
  const ex = x + dx * length;
  const ey = y + dy * length;
  const headLength = 7;
  const headWidth = 4.5;
  const bx = ex - dx * headLength;
  const by = ey - dy * headLength;
  const nx = -dy;
  const ny = dx;
  return [
    `M${x.toFixed(1)} ${y.toFixed(1)} L${bx.toFixed(1)} ${by.toFixed(1)}`,
    `M${(bx + nx * headWidth).toFixed(1)} ${(by + ny * headWidth).toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)} L${(bx - nx * headWidth).toFixed(1)} ${(by - ny * headWidth).toFixed(1)}`,
  ].join(' ');
}

/** The "why" picture: a gentle slope gives a ball a short push, a steep slope gives it a long one. */
export function Picture() {
  const gentleAngle = Math.atan(0.4);
  const steepAngle = Math.atan(1.5);
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="A ball on a gentle slope gets a short pull, and on a steep slope a much longer pull" width="100%" style={{ maxHeight: 240 }}>
      <path d="M10 90 L110 130 L110 150 L10 150 Z" fill="#aebcff" />
      <path d="M130 30 L210 150 L130 150 Z" fill="#aebcff" />
      <circle cx="35" cy="90" r="9" fill="#f0650c" />
      <circle cx="165" cy="66" r="9" fill="#f0650c" />
      <path
        d={[
          downhillArrow(46, 94.5, Math.cos(gentleAngle), Math.sin(gentleAngle), 25),
          downhillArrow(173, 79, Math.cos(steepAngle), Math.sin(steepAngle), 60),
        ].join(' ')}
        fill="none"
        stroke="#2b44b0"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
