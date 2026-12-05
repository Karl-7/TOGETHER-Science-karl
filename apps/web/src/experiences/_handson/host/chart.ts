// The live chart under the readouts, ported from the lab's app.js (`chart`, `drawChart`): every plotted value over
// the last 20 s, each line on its own scale, with its last value and range in the legend.
const COLORS = ['#ffb300', '#4fc3f7', '#ff6e6e', '#7ee081', '#c58cff'];
/** Seconds shown. */
const SPAN = 20;

export interface LegendItem {
  color: string;
  text: string;
}

export class Chart {
  private series: Record<string, [number, number][]> = {};
  private order: string[] = [];

  clear() {
    this.series = {};
    this.order = [];
  }

  add(plots: Record<string, number>, now: number) {
    for (const name of Object.keys(plots)) {
      if (!this.series[name]) {
        this.series[name] = [];
        this.order.push(name);
      }
      this.series[name]!.push([now, plots[name]!]);
    }
  }

  /** Draws into a W x H context; returns the legend. */
  draw(g: CanvasRenderingContext2D, W: number, H: number, now: number): LegendItem[] {
    const legend: LegendItem[] = [];
    g.clearRect(0, 0, W, H);
    g.strokeStyle = '#2a303a';
    g.lineWidth = 1;
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.moveTo(0, (H * k) / 4);
      g.lineTo(W, (H * k) / 4);
      g.stroke();
    }
    this.order.forEach((name, idx) => {
      const pts = this.series[name]!;
      while (pts.length && pts[0]![0] < now - SPAN) pts.shift();
      if (!pts.length) return;
      let lo = Infinity;
      let hi = -Infinity;
      for (const p of pts) {
        lo = Math.min(lo, p[1]);
        hi = Math.max(hi, p[1]);
      }
      if (hi - lo < 1e-9) {
        hi += 1;
        lo -= 1;
      }
      const pad = (hi - lo) * 0.1;
      const color = COLORS[idx % COLORS.length]!;
      g.strokeStyle = color;
      g.lineWidth = 2;
      g.beginPath();
      pts.forEach((p, i) => {
        const x = W - ((now - p[0]) / SPAN) * W;
        const y = H - ((p[1] - lo + pad) / (hi - lo + 2 * pad)) * H;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.stroke();
      legend.push({ color, text: `${name}: ${pts[pts.length - 1]![1].toFixed(2)} (${lo.toFixed(2)} to ${hi.toFixed(2)})` });
    });
    return legend;
  }
}
