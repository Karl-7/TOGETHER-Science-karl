// By the TOGETHER-Science teammates (branch `pitch-video`, commit 6edd4a8, David Daniels); taken over as it is,
// with non-null assertions where this project's noUncheckedIndexedAccess asks for them.
// The pour, as numbers. Lengths in centimetres, volumes in millilitres, time in seconds.
// The sizes must match scripts/blender/build_glassware.py.
//
// The vial turns round its own lip, so the lip stays where it is and the liquid leaves from one fixed point.
// How fast it leaves depends on how far the liquid stands above the lip (the "head"): flow = WEIR * head^1.5.
// At a fixed tilt the head drains away, so the flow follows how fast the hand keeps tilting.
// The stream always lands in the flask.
//
// The chemistry is the "chemical traffic light": indigo carmine in an alkaline glucose solution.
// The dye has three forms. With oxygen it is green, with a little it is red, with none it is yellow.
// Glucose keeps turning the dye back towards yellow and uses up the dissolved oxygen as it does.
// Pouring is how oxygen gets in: the stream drags air under the surface, and a faster stream drags in far more.
// So a trickle leaves the flask yellow, a steady pour turns it red, a fast pour turns it green,
// and afterwards it runs back green, red, yellow by itself. Time is compressed: a real flask takes minutes.
//
// For the lab lesson (lightLesson.ts) the flask starts empty (startMl), the vial is filled with each solution in
// turn and poured in, the dye comes from a dropper (drip) in its oxygen-rich green form, the dye reacts only once it
// is in, and shaking the flask (shake, 0..1) takes air in as the stream does.

export const G = 981
export const VIAL = { R: 1.4, H: 9, lipR: 1.7, start: 34 }
export const PIVOT = { x: -0.5, y: 16 } // where the lip stays
export const FLASK = {
  x: 3.7,
  top: 10.5, // height of the rim
  mouthR: 1.15, // what the mouth catches
  rimR: 1.5,
  neckR: 1.1,
  neckY: 7.7, // where the cone becomes the neck
  floor: 0.25,
  baseR: 3.0, // inside, at the bottom of the cone
  outerBase: 3.17,
  outerNeck: 1.26,
  start: 30,
}
const WEIR = 12
export const Q_DRIP = 0.3 // below this the liquid leaves in drops
const DROP_ML = 0.05
export const MAX_TILT = (140 * Math.PI) / 180

export const MAX_NODES = 320
export const MAX_DROPS = 48

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const flowAt = (head: number) => (head > 0 ? WEIR * Math.pow(head, 1.5) : 0)
export const streamRadius = (q: number, speed: number) => Math.sqrt(q / (Math.PI * Math.max(speed, 8)))

// Inside and outside radius of the flask at a height.
export const flaskInner = (y: number) =>
  y >= FLASK.neckY ? FLASK.neckR : FLASK.baseR + ((FLASK.neckR - FLASK.baseR) * clamp(y - 0.65, 0, 99)) / (FLASK.neckY - 0.65)

// Liquid level in the flask for a volume, from a table of the volume under each height.
const STEPS = 240
const flaskVol = new Float64Array(STEPS + 1)
for (let i = 1; i <= STEPS; i++) {
  const y = FLASK.floor + ((i - 0.5) / STEPS) * (FLASK.top - FLASK.floor)
  flaskVol[i] = flaskVol[i - 1]! + (Math.PI * flaskInner(y) ** 2 * (FLASK.top - FLASK.floor)) / STEPS
}
export function flaskLevel(ml: number): number {
  let i = 1
  while (i < STEPS && flaskVol[i]! < ml) i++
  const t = (ml - flaskVol[i - 1]!) / (flaskVol[i]! - flaskVol[i - 1]!)
  return FLASK.floor + ((i - 1 + clamp(t, 0, 1)) / STEPS) * (FLASK.top - FLASK.floor)
}

// Volume of liquid in the tilted vial under a level. The level is measured along "up", from the bottom centre.
function vialVolume(c: number, sin: number, cos: number): number {
  const { R, H } = VIAL
  const N = 40
  let v = 0
  for (let i = 0; i < N; i++) {
    const y = ((i + 0.5) / N) * H
    const t = c - cos * y
    let area: number
    if (sin < 1e-5) area = t >= 0 ? Math.PI * R * R : 0
    else {
      const x0 = clamp(-t / sin, -R, R) // liquid fills the slice from x0 to the low side
      area = R * R * Math.acos(x0 / R) - x0 * Math.sqrt(R * R - x0 * x0)
    }
    v += area
  }
  return (v * H) / N
}

// How far the liquid stands above the lip (negative: below it).
export function vialHead(ml: number, theta: number): number {
  const sin = Math.sin(theta)
  const cos = Math.cos(theta)
  const { R, H } = VIAL
  let lo = -sin * R + Math.min(0, cos * H)
  let hi = sin * R + Math.max(0, cos * H)
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2
    if (vialVolume(mid, sin, cos) < ml) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2 - (-sin * VIAL.lipR + cos * H)
}

// Rates per second. Oxygen is 0 to 1, where 1 is as much air as the liquid can hold.
export const CHEM = {
  toRed: 25, // yellow to red, per unit of oxygen: this step needs very little
  toGreen: 1.5, // red to green, per unit of oxygen: this one needs a lot
  fromGreen: 0.25, // glucose turns green back to red
  fromRed: 0.1, // and red back to yellow, more slowly
  use: 0.24, // oxygen used for each step the dye is turned forward
  air: 0.013, // oxygen dragged in by the stream
  q0: 0.6, // below this flow the stream goes in without taking air along
  shake: 0.35, // oxygen taken in per second by a full shake (the air above beaten in): found by running the model so a shake of about a second ends red and a few seconds green (lightLesson.test.ts)
}
export const aeration = (q: number) => CHEM.air * Math.max(0, q - CHEM.q0) ** 2
export type Shade = 'yellow' | 'red' | 'green'
// The steady flow, in ml per second, that ends on each colour. Found by running the model, so change it with CHEM.
export const BAND = { red: [2, 3.8], green: [4.2, 12] } as const
// The stream always lands in the mouth: a faster pour only reaches a little further across it.
const fall = Math.sqrt((2 * (PIVOT.y - FLASK.top)) / G)
const throwAt = (q: number) => (FLASK.x - PIVOT.x + 0.45 * Math.tanh((q - 3.5) / 3.5)) / fall

export type PourState = 'idle' | 'pouring' | 'done'
export type Hit = { x: number; y: number; ml: number }
export { DROP_ML }
/** The dye a flask of solution takes to show its colour fully: a few drops of the indicator solution, three. */
export const DYE_FULL_ML = 3 * DROP_ML

export class PourWorld {
  hand = 0 // tilt the hand asks for, radians
  theta = 0 // tilt of the vial
  omega = 0
  slosh = 0 // how far the surface in the vial leans, radians
  private sloshV = 0
  vol = VIAL.start
  head = -1
  q = 0 // ml per second leaving the lip
  qs = 0 // the same, evened out over a moment
  delivered = 0 // ml that have landed in the flask
  inQ = 0 // ml per second landing in the flask
  private landed = 0
  o2 = 0 // dissolved oxygen in the flask, 0 to 1
  yellow = 1 // the three forms of the dye in the flask, as shares that add up to 1
  red = 0
  green = 0
  state: PourState = 'idle'
  time = 0
  hits: Hit[] = [] // what landed during the last step, for the picture
  startMl = FLASK.start // what the flask holds before anything is poured
  dyeMl = 0 // ml of dye solution that have reached the flask
  shake = 0 // how hard the flask is being shaken, 0 to 1

  // the stream is a chain of small parcels, each one falling by itself
  n = { x: new Float32Array(MAX_NODES), y: new Float32Array(MAX_NODES), vx: new Float32Array(MAX_NODES), vy: new Float32Array(MAX_NODES), q: new Float32Array(MAX_NODES), ml: new Float32Array(MAX_NODES), chain: new Int32Array(MAX_NODES), on: new Uint8Array(MAX_NODES), inside: new Uint8Array(MAX_NODES), age: new Float32Array(MAX_NODES) }
  head_i = 0
  d = { x: new Float32Array(MAX_DROPS), y: new Float32Array(MAX_DROPS), vx: new Float32Array(MAX_DROPS), vy: new Float32Array(MAX_DROPS), on: new Uint8Array(MAX_DROPS), inside: new Uint8Array(MAX_DROPS), dye: new Uint8Array(MAX_DROPS) }
  private drop_i = 0
  private chain = 1
  private pending = 0
  private acc = 0
  private flowing = false

  get shade(): Shade {
    return this.green > this.red && this.green > this.yellow ? 'green' : this.red > this.yellow ? 'red' : 'yellow'
  }
  get flaskMl() {
    return this.startMl + this.delivered
  }
  get level() {
    return flaskLevel(this.flaskMl)
  }
  /** ml of the vial's liquid in the air (the dropper's drops are not the vial's) */
  airborne() {
    let ml = this.pending
    for (let i = 0; i < MAX_NODES; i++) if (this.n.on[i]) ml += this.n.ml[i]!
    for (let i = 0; i < MAX_DROPS; i++) if (this.d.on[i] && !this.d.dye[i]) ml += DROP_ML
    return ml
  }

  reset() {
    this.vol = VIAL.start
    this.delivered = this.inQ = this.landed = this.q = this.qs = this.pending = this.o2 = this.red = this.green = this.dyeMl = 0
    this.yellow = 1
    this.n.on.fill(0)
    this.d.on.fill(0)
    this.state = 'idle'
  }

  /** Fills the vial with `ml` of a solution, standing it ready to pour. */
  fillVial(ml: number) {
    this.vol = ml
    this.pending = 0
    this.state = 'idle'
  }

  /** Lets one drop of dye fall from a dropper whose tip is at (x, y). */
  drip(x: number, y: number) {
    const i = this.drop_i
    this.drop_i = (i + 1) % MAX_DROPS
    if (this.d.on[i]) this.count(DROP_ML, this.d.dye[i] === 1)
    this.d.x[i] = x
    this.d.y[i] = y
    this.d.vx[i] = 0
    this.d.vy[i] = 0
    this.d.on[i] = 1
    this.d.inside[i] = 0
    this.d.dye[i] = 1
  }

  step(dt: number) {
    this.hits.length = 0
    this.acc += dt
    const h = 1 / 240
    let guard = 0
    while (this.acc >= h && guard++ < 16) {
      this.acc -= h
      this.sub(h)
    }
    if (guard >= 16) this.acc = 0
  }

  private sub(h: number) {
    this.time += h
    // the vial follows the hand
    const prev = this.theta
    this.theta = clamp(this.theta + (clamp(this.hand, 0, MAX_TILT) - this.theta) * Math.min(1, h * 22), 0, MAX_TILT)
    this.omega = (this.theta - prev) / h
    this.sloshV += (-140 * this.slosh - 7 * this.sloshV - 9 * this.omega) * h
    this.slosh = clamp(this.slosh + this.sloshV * h, -0.5, 0.5)

    // what leaves the lip
    this.head = this.vol > 0.02 ? vialHead(this.vol, this.theta) : -1
    this.q = Math.min(flowAt(this.head), this.vol / h)
    const out = this.q * h
    this.vol -= out
    this.qs += (this.q - this.qs) * Math.min(1, h / 0.3)
    if (this.q > Q_DRIP) {
      if (!this.flowing) this.chain++
      this.flowing = true
      this.emit(throwAt(this.qs), Math.max(this.qs, Q_DRIP), out + this.pending)
      this.pending = 0
    } else {
      this.flowing = false
      this.pending += out
      if (this.pending >= DROP_ML || (this.pending > 0 && this.vol <= 0 && this.q === 0)) {
        const i = this.drop_i
        this.drop_i = (i + 1) % MAX_DROPS
        if (this.d.on[i]) this.count(DROP_ML, this.d.dye[i] === 1)
        this.d.dye[i] = 0
        this.d.x[i] = PIVOT.x + 0.05
        this.d.y[i] = PIVOT.y - 0.12
        this.d.vx[i] = throwAt(0) * 0.92
        this.d.vy[i] = 0
        this.d.on[i] = 1
        this.d.inside[i] = 0
        this.pending = Math.max(0, this.pending - DROP_ML)
      }
    }

    const level = this.level
    for (let i = 0; i < MAX_NODES; i++) {
      if (!this.n.on[i]) continue
      this.n.age[i]! += h
      if (this.fall(this.n, i, h, level, streamRadius(this.n.q[i]!, Math.hypot(this.n.vx[i]!, this.n.vy[i]!)), this.n.ml[i]!)) this.n.on[i] = 0
    }
    for (let i = 0; i < MAX_DROPS; i++) {
      if (this.d.on[i] && this.fall(this.d, i, h, level, 0.2, DROP_ML, this.d.dye[i] === 1)) this.d.on[i] = 0
    }

    this.inQ += (this.landed / h - this.inQ) * Math.min(1, h / 0.25)
    this.landed = 0
    this.react(h)

    if (this.vol <= 0.02 && this.airborne() < 0.02) this.state = 'done'
    else this.state = this.q <= 0 ? 'idle' : 'pouring'
  }

  // The dye in the flask: oxygen pushes it yellow, red, green, and glucose pulls it back. Air comes in with the
  // stream and with a shake; only the dye uses it up.
  private react(h: number) {
    const air = aeration(this.inQ) + CHEM.shake * clamp(this.shake, 0, 1)
    if (this.dyeMl <= 0) {
      this.o2 = clamp(this.o2 + air * (1 - this.o2) * h, 0, 1)
      return
    }
    const up1 = CHEM.toRed * this.o2 * this.yellow
    const up2 = CHEM.toGreen * this.o2 * this.red
    this.yellow = clamp(this.yellow + (CHEM.fromRed * this.red - up1) * h, 0, 1)
    this.green = clamp(this.green + (up2 - CHEM.fromGreen * this.green) * h, 0, 1 - this.yellow)
    this.red = 1 - this.yellow - this.green
    this.o2 = clamp(this.o2 + (air * (1 - this.o2) - CHEM.use * (up1 + up2)) * h, 0, 1)
  }

  // Liquid that reaches the flask thins out the oxygen in it. Dye comes from its bottle in its green, oxygen-rich
  // form, so it adds to the green share; the solutions bring no dye and leave the shares as they are.
  private count(ml: number, dye = false) {
    const keep = this.flaskMl / (this.flaskMl + ml)
    this.o2 *= keep
    if (dye) {
      const was = this.dyeMl
      this.dyeMl += ml
      this.red = (this.red * was) / this.dyeMl
      this.green = (this.green * was + ml) / this.dyeMl
      this.yellow = 1 - this.red - this.green
    }
    this.delivered += ml
    this.landed += ml
  }

  private emit(v: number, q: number, ml: number) {
    const i = this.head_i
    this.head_i = (i + 1) % MAX_NODES
    const n = this.n
    if (n.on[i]) this.count(n.ml[i]!)
    n.x[i] = PIVOT.x
    n.y[i] = PIVOT.y
    n.vx[i] = v
    n.vy[i] = 0
    n.q[i] = q
    n.ml[i] = ml
    n.chain[i] = this.chain
    n.on[i] = 1
    n.inside[i] = 0
    n.age[i] = 0
  }

  // Move one parcel. Returns true when it has landed.
  private fall(p: { x: Float32Array; y: Float32Array; vx: Float32Array; vy: Float32Array; inside: Uint8Array }, i: number, h: number, level: number, r: number, ml: number, dye = false): boolean {
    const y0 = p.y[i]
    p.vy[i]! -= G * h
    p.x[i]! += p.vx[i]! * h
    p.y[i]! += p.vy[i]! * h
    const x = p.x[i]!
    const y = p.y[i]
    const off = x - FLASK.x
    const land = (hy: number) => {
      this.hits.push({ x, y: hy, ml })
      this.count(ml, dye)
      return true
    }
    if (!p.inside[i] && y0! > FLASK.top && y! <= FLASK.top) p.inside[i] = 1
    if (p.inside[i]) {
      // inside the flask: the neck straightens the stream, it slides down the glass if it touches, and lands on the liquid
      p.vx[i]! *= Math.exp(-h * 28)
      const wall = flaskInner(y!) - r
      if (Math.abs(off) > wall) {
        p.x[i] = FLASK.x + Math.sign(off) * wall
        p.vx[i]! *= 0.2
      }
      return y! <= level ? land(level) : false
    }
    return y! <= 0.05 ? land(0.05) : false
  }
}
