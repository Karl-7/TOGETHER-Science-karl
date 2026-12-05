// The force-against-gap chart of the magnet experiment, from the TOGETHER-Science teammates' MagnetLab page
// (branch `pitch-video`, commit 6edd4a8); only `export` and the constants it needs added.
import type { Telemetry } from './scene'

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export type Point = { gap: number; f: number; pull: boolean }

export function drawPlot(cv: HTMLCanvasElement, pts: Point[], now: Telemetry) {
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
  const l = 34
  const b = H - 22
  const top = 8
  const maxF = 16
  const X = (g: number) => l + (clamp(g, 0, 0.2) / 0.2) * (W - l - 8)
  const Y = (f: number) => b - (clamp(f, 0, maxF) / maxF) * (b - top)
  c.font = '10px ui-monospace, "SF Mono", Menlo, Consolas, monospace'
  c.fillStyle = '#8793b8'
  c.strokeStyle = 'rgba(135,147,184,0.22)'
  c.lineWidth = 1
  for (const f of [0, 8, 16]) {
    c.beginPath()
    c.moveTo(l, Y(f))
    c.lineTo(W - 8, Y(f))
    c.stroke()
    c.textAlign = 'right'
    c.fillText(String(f), l - 6, Y(f) + 3)
  }
  c.textAlign = 'center'
  for (const g of [0, 5, 10, 15, 20]) c.fillText(String(g), X(g / 100), H - 7)
  for (const p of pts) {
    c.fillStyle = p.pull ? 'rgba(77,255,195,0.5)' : 'rgba(255,77,122,0.5)'
    c.fillRect(X(p.gap) - 1, Y(p.f) - 1, 2, 2)
  }
  c.fillStyle = '#fff'
  c.beginPath()
  c.arc(X(now.gap), Y(Math.abs(now.force)), 3.5, 0, Math.PI * 2)
  c.fill()
}
