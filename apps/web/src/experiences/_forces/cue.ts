// A small wordless "drag here" cue: a finger dot sliding back and forth between two chevrons.
export function drawDragCue(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dy: number,
  time: number,
  alpha: number,
  dark = true,
) {
  if (alpha <= 0.01) return;
  const reach = 46;
  const k = Math.sin(time * 2.4);
  const col = dark ? '30,36,51' : '255,255,255';
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = `rgba(${col},${(0.55 * alpha).toFixed(3)})`;
  ctx.lineWidth = 4;
  for (const s of [-1, 1]) {
    const bx = dx * s * (reach + 26);
    const by = dy * s * (reach + 26);
    const px = -dy;
    const py = dx;
    ctx.beginPath();
    ctx.moveTo(bx - dx * s * 9 + px * 9, by - dy * s * 9 + py * 9);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx - dx * s * 9 - px * 9, by - dy * s * 9 - py * 9);
    ctx.stroke();
  }
  const fx = dx * k * reach;
  const fy = dy * k * reach;
  ctx.fillStyle = `rgba(${col},${(0.2 * alpha).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(fx, fy, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(${col},${(0.75 * alpha).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(fx, fy, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
