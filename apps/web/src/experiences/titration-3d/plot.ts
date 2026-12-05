// The pH curve of the round, shown with the result: what a pH meter in the flask would have read for every volume
// of the burette, from the model, with the pupil's end point and the first lasting pink marked.
import { BURETTE_ML, PHENOLPHTHALEIN, phAfter, type Recipe } from './titrationModel';

export function drawCurve(cv: HTMLCanvasElement, r: Recipe, yours: number, end: number) {
  const dpr = Math.min(devicePixelRatio, 2);
  const W = cv.clientWidth;
  const H = cv.clientHeight;
  if (cv.width !== W * dpr) {
    cv.width = W * dpr;
    cv.height = H * dpr;
  }
  const c = cv.getContext('2d')!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  const l = 26;
  const b = H - 18;
  const top = 6;
  const X = (v: number) => l + (v / BURETTE_ML) * (W - l - 8);
  const Y = (ph: number) => b - (ph / 14) * (b - top);
  // phenolphthalein's range
  c.fillStyle = '#ff2d9522';
  c.fillRect(l, Y(PHENOLPHTHALEIN.to), W - 8 - l, Y(PHENOLPHTHALEIN.from) - Y(PHENOLPHTHALEIN.to));
  c.font = '10px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  c.fillStyle = '#8793b8';
  c.textAlign = 'right';
  for (const ph of [0, 7, 14]) c.fillText(String(ph), l - 6, Y(ph) + 3);
  c.textAlign = 'center';
  for (let v = 0; v <= BURETTE_ML; v += 10) c.fillText(String(v), X(v), H - 4);
  // the curve, one sample a pixel
  c.strokeStyle = '#c5d0f5';
  c.lineWidth = 2;
  c.beginPath();
  for (let px = l; px <= W - 8; px++) {
    const v = ((px - l) / (W - l - 8)) * BURETTE_ML;
    const y = Y(phAfter(r, v));
    if (px === l) c.moveTo(px, y);
    else c.lineTo(px, y);
  }
  c.stroke();
  const mark = (v: number, col: string) => {
    c.strokeStyle = col;
    c.lineWidth = 2;
    c.setLineDash([3, 3]);
    c.beginPath();
    c.moveTo(X(v), top);
    c.lineTo(X(v), b);
    c.stroke();
    c.setLineDash([]);
  };
  mark(end, '#ff2d95');
  mark(yours, '#ffffff');
}
