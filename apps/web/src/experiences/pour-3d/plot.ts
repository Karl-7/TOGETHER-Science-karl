// The flow chart of the pour experiment, from the TOGETHER-Science teammates' PourLab page
// (branch `pitch-video`, commit 6edd4a8); only `export` and the constants it needs added.
import { BAND, type Target } from './pourPhysics'
import type { PourTelemetry } from './pourScene'

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const PLOT_S = 20 // seconds of flow the chart keeps
const PLOT_MAX = 12
export type Sample = { t: number; q: number; shade: PourTelemetry['shade'] }
const COLORS = { yellow: '#ffd23f', red: '#ff4d4d', green: '#3ddc6a' }

export function drawPlot(cv: HTMLCanvasElement, pts: Sample[], now: number, target: Target) {
  const dpr = Math.min(devicePixelRatio, 2)
  const W = cv.clientWidth
  const H = cv.clientHeight
  if (cv.width !== W * dpr) {
    cv.width = W * dpr
    cv.height = H * dpr
  }
  const c = cv.getContext('2d')!
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, W, H)
  const l = 30
  const b = H - 8
  const top = 8
  const X = (t: number) => W - 8 - ((now - t) / PLOT_S) * (W - l - 8)
  const Y = (q: number) => b - (clamp(q, 0, PLOT_MAX) / PLOT_MAX) * (b - top)
  // the flow that gives the colour to aim for
  const [lo, hi] = BAND[target]
  c.fillStyle = COLORS[target] + '26'
  c.fillRect(l, Y(hi), W - 8 - l, Y(lo) - Y(hi))
  c.strokeStyle = COLORS[target] + '99'
  c.setLineDash([3, 4])
  for (const q of [lo, hi]) {
    c.beginPath()
    c.moveTo(l, Y(q))
    c.lineTo(W - 8, Y(q))
    c.stroke()
  }
  c.setLineDash([])
  c.font = '10px ui-monospace, "SF Mono", Menlo, Consolas, monospace'
  c.fillStyle = '#8793b8'
  c.textAlign = 'right'
  for (const q of [0, 6, 12]) c.fillText(String(q), l - 6, Y(q) + 3)
  c.lineWidth = 2
  c.lineJoin = 'round'
  for (let i = 1; i < pts.length; i++) {
    c.strokeStyle = COLORS[pts[i]!.shade]
    c.beginPath()
    c.moveTo(X(pts[i - 1]!.t), Y(pts[i - 1]!.q))
    c.lineTo(X(pts[i]!.t), Y(pts[i]!.q))
    c.stroke()
  }
  const last = pts[pts.length - 1]
  if (last) {
    c.fillStyle = '#fff'
    c.beginPath()
    c.arc(X(last.t), Y(last.q), 3.5, 0, Math.PI * 2)
    c.fill()
  }
}
