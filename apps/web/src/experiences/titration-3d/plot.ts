// The live pH curve beside the titration: pH against the volume of sodium hydroxide added, a point for every drop
// that has landed (titrationModel.ts curvePoints), with pH 7 and phenolphthalein's colour change range marked.
// Sizes come from the canvas's own size.
import { BURETTE_ML, PHENOLPHTHALEIN } from './titrationModel';

const PH_MAX = 14;

export function drawPhCurve(cv: HTMLCanvasElement, pts: readonly [number, number][]) {
  const dpr = Math.min(devicePixelRatio, 2);
  const W = cv.clientWidth;
  const H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  const c = cv.getContext('2d');
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  const font = Math.max(9, Math.round(H / 14));
  const l = font * 2;
  const r = W - font * 0.6;
  const top = font * 0.6;
  const b = H - font * 1.6;
  const X = (v: number) => l + (v / BURETTE_ML) * (r - l);
  const Y = (ph: number) => b - (ph / PH_MAX) * (b - top);
  // phenolphthalein's range
  c.fillStyle = 'rgba(255, 105, 170, 0.22)';
  c.fillRect(l, Y(PHENOLPHTHALEIN.to), r - l, Y(PHENOLPHTHALEIN.from) - Y(PHENOLPHTHALEIN.to));
  // axes and pH 7
  c.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(l, top);
  c.lineTo(l, b);
  c.lineTo(r, b);
  c.stroke();
  c.setLineDash([4, 3]);
  c.beginPath();
  c.moveTo(l, Y(7));
  c.lineTo(r, Y(7));
  c.stroke();
  c.setLineDash([]);
  c.font = `${font}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
  c.fillStyle = '#9aa3b2';
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  for (const ph of [0, 7, 14]) c.fillText(String(ph), l - font * 0.4, Y(ph));
  c.textAlign = 'center';
  c.textBaseline = 'top';
  for (let v = 0; v <= BURETTE_ML; v += 10) c.fillText(String(v), X(v), b + font * 0.3);
  if (!pts.length) return;
  // the curve so far, and the last point
  c.strokeStyle = '#e6e9ee';
  c.lineWidth = 2;
  c.beginPath();
  pts.forEach(([v, ph], k) => (k ? c.lineTo(X(v), Y(ph)) : c.moveTo(X(v), Y(ph))));
  c.stroke();
  const [v, ph] = pts[pts.length - 1]!;
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.arc(X(v), Y(ph), Math.max(2.5, font / 3), 0, Math.PI * 2);
  c.fill();
}
