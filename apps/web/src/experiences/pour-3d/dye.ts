// The three forms of the dye and the colour a flask of them shows: shared by the 3D scene and the board's lights.
import type { Shade } from './pourPhysics'

export type Linear = [number, number, number]

/** Linear-light colours of the three forms of the dye. */
export const DYE: Record<Shade, Linear> = {
  yellow: [1.0, 0.6, 0.02],
  red: [0.8, 0.025, 0.02],
  green: [0.02, 0.5, 0.07],
}

/** The colour of a mix of the three (shares). The largest share is given extra weight, the way the eye reads a flask. */
export function dyeMix(y: number, r: number, g: number): Linear {
  const a = y ** 1.6
  const b = r ** 1.6
  const c = g ** 1.6
  const n = a + b + c || 1
  return [0, 1, 2].map((k) => (DYE.yellow[k]! * a + DYE.red[k]! * b + DYE.green[k]! * c) / n) as Linear
}

/** A colourless solution seen through the glass, linear light. */
export const CLEAR: Linear = [0.86, 0.9, 0.95]

/** The colour of the flask: colourless without dye, the dye's mix at full strength (tint 1). */
export function flaskColour(y: number, r: number, g: number, tint: number): Linear {
  const k = Math.min(1, Math.max(0, tint))
  const d = dyeMix(y, r, g)
  return [0, 1, 2].map((i) => CLEAR[i]! + (d[i]! - CLEAR[i]!) * k) as Linear
}
