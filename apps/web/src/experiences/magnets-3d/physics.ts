// By the TOGETHER-Science teammates (branch `pitch-video`, commit 6edd4a8, David Daniels); taken over as it is,
// with non-null assertions where this project's noUncheckedIndexedAccess asks for them.
// Two bar magnets, simulated with the magnetic pole ("Gilbert") model.
// Each end face of a magnet carries magnetic charge: +Q on the north face, -Q on the south face,
// spread over a 2 x 2 grid of points. Field, force and torque all come from the same inverse-square law.
// Units are SI throughout: metres, newtons, tesla.

/** The farthest the magnets are drawn apart (metres), and the range the distance sensor is read over. */
export const MAX_GAP = 0.3
export const MAG_L = 0.06 // bar length
export const MAG_W = 0.015 // bar width and height
export const MAG_Y = 0.032 // height of the bar centre above the table
export const MAG_MASS = 0.1 // 13.5 cm3 of NdFeB at 7.5 g/cm3
const BR = 1.3 // remanence of an N42 neodymium magnet, tesla
const K = 1e-7 // mu0 / 4 pi
const MU0 = 4e-7 * Math.PI
export const POLE_Q = (BR / MU0) * MAG_W * MAG_W // pole strength, ampere metres
const SOFT2 = 0.002 * 0.002 // softening so a sample point never sits exactly on a charge

// The magnets sit exactly where the sensors say the hands are: the force never moves them along the table.
// They are only free to twist a little, the way a magnet strains in your fingers.
const TWIST_K = 0.5 // N m/rad
const TWIST_C = 0.006
const INERTIA = (MAG_MASS * MAG_L * MAG_L) / 12
const MAX_TWIST = 0.4

const POLE_AT = MAG_L / 2 - 0.001 // the poles sit just under the end faces, so the pull keeps growing right up to contact
export const N_MAG = 2
const PER_FACE = 4
const PER_MAG = PER_FACE * 2
export const N_CHARGE = N_MAG * PER_MAG

export type Pose = { x: number; th: number }

export class World {
  // what the sensors say: where the hands are
  handGap = 0.14 // face to face distance, metres
  handTh = [0, 0]
  // where the magnets really are
  x = [-0.1, 0.1]
  v = [0, 0]
  twist = [0, 0]
  w = [0, 0]
  charges = new Float64Array(N_CHARGE * 4) // x, y, z, q
  force = 0 // on magnet B along x. Negative pulls it towards A.
  torque = [0, 0]
  clack = 0 // closing speed of the last collision this frame, m/s
  touching = false
  private t = 0
  private shownGap = 0.14

  /** Force and torque for the magnets where they stand now, without moving anything. */
  measure() {
    this.place()
    this.interact()
  }

  pose(i: number): Pose {
    return { x: this.x[i]!, th: this.handTh[i]! + this.twist[i]! }
  }
  target(i: number) {
    const d = this.handGap + MAG_L
    return i === 0 ? -d / 2 : d / 2
  }

  private place() {
    const c = this.charges
    for (let m = 0; m < N_MAG; m++) {
      const th = this.handTh[m]! + this.twist[m]!
      const ax = Math.cos(th)
      const az = -Math.sin(th)
      const sx = Math.sin(th)
      const sz = Math.cos(th)
      for (let f = 0; f < 2; f++) {
        const sign = f === 0 ? 1 : -1
        for (let k = 0; k < PER_FACE; k++) {
          const u = ((k & 1) - 0.5) * (MAG_W / 2)
          const w = ((k >> 1) - 0.5) * (MAG_W / 2)
          const o = (m * PER_MAG + f * PER_FACE + k) * 4
          c[o] = this.x[m]! + sign * ax * POLE_AT + sx * u
          c[o + 1] = MAG_Y + w
          c[o + 2] = sign * az * POLE_AT + sz * u
          c[o + 3] = (sign * POLE_Q) / PER_FACE
        }
      }
    }
  }

  // Force and torque on each magnet from the other one.
  private interact() {
    const c = this.charges
    let fx = 0
    const tq = [0, 0]
    for (let i = 0; i < PER_MAG; i++) {
      const a = i * 4
      for (let j = PER_MAG; j < N_CHARGE; j++) {
        const b = j * 4
        const dx = c[b]! - c[a]!
        const dy = c[b + 1]! - c[a + 1]!
        const dz = c[b + 2]! - c[a + 2]!
        const r2 = dx * dx + dy * dy + dz * dz + SOFT2
        const s = (K * c[a + 3]! * c[b + 3]!) / (r2 * Math.sqrt(r2))
        // force on charge j (magnet B); charge i gets the opposite
        const Fx = s * dx
        const Fz = s * dz
        fx += Fx
        tq[1]! += c[b + 2]! * Fx - (c[b]! - this.x[1]!) * Fz
        tq[0]! -= c[a + 2]! * Fx - (c[a]! - this.x[0]!) * Fz
      }
    }
    this.force = fx
    this.torque = tq
  }

  // Distance between the two facing ends: always the distance between the sensors.
  get gap() {
    return this.handGap
  }

  step(dt: number) {
    const sub = 40
    const h = Math.min(dt, 1 / 30) / sub
    // the sensors decide the distance, nothing else does
    const wasApart = this.shownGap > 0.0012
    const closing = (this.shownGap - this.handGap) / Math.max(dt, 1e-3)
    this.shownGap = this.handGap
    for (let i = 0; i < N_MAG; i++) {
      this.x[i] = this.target(i)
      this.v[i] = 0
    }
    this.touching = this.handGap < 0.0012
    this.clack = this.touching && wasApart ? Math.max(0.3, closing) : 0
    // less room to twist as the faces close in, none when they touch
    const room = Math.min(MAX_TWIST, this.handGap * 6)
    for (let n = 0; n < sub; n++) {
      this.t += h
      this.place()
      this.interact()
      for (let i = 0; i < N_MAG; i++) {
        // a hand is never perfectly still: a tiny tremor lets an unstable balance tip over
        const tremor = 0.0015 * Math.sin(this.t * (17 + i * 6.3) + i * 2)
        const T = this.torque[i]! + tremor - TWIST_K * this.twist[i]! - TWIST_C * this.w[i]!
        this.w[i]! += (T / INERTIA) * h
        this.twist[i]! += this.w[i]! * h
        if (Math.abs(this.twist[i]!) > room) {
          this.twist[i] = Math.sign(this.twist[i]!) * room
          this.w[i]! *= -0.3
        }
      }
    }
    this.place()
    this.interact()
  }

  // Flux density B at a point, tesla. Returns the distance to the nearest charge.
  field(px: number, py: number, pz: number, out: Float64Array): number {
    const c = this.charges
    let bx = 0
    let by = 0
    let bz = 0
    let near = Infinity
    for (let o = 0; o < N_CHARGE * 4; o += 4) {
      const dx = px - c[o]!
      const dy = py - c[o + 1]!
      const dz = pz - c[o + 2]!
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 < near) near = d2
      const r2 = d2 + SOFT2
      const s = (K * c[o + 3]!) / (r2 * Math.sqrt(r2))
      bx += s * dx
      by += s * dy
      bz += s * dz
    }
    out[0] = bx
    out[1] = by
    out[2] = bz
    return Math.sqrt(near)
  }

  inside(px: number, py: number, pz: number): boolean {
    if (Math.abs(py - MAG_Y) > MAG_W / 2) return false
    for (let m = 0; m < N_MAG; m++) {
      const th = this.handTh[m]! + this.twist[m]!
      const dx = px - this.x[m]!
      const lx = dx * Math.cos(th) - pz * Math.sin(th)
      const lz = dx * Math.sin(th) + pz * Math.cos(th)
      if (Math.abs(lx) < MAG_L / 2 && Math.abs(lz) < MAG_W / 2) return true
    }
    return false
  }
}

// ---- field lines -------------------------------------------------------------------------

/** The force on magnet B (N, negative pulls) with the magnets held still at this face-to-face gap, B turned by `turn`. */
export function heldForce(gap: number, turn = 0): number {
  const w = new World()
  w.handGap = gap
  w.handTh = [0, turn]
  for (let i = 0; i < N_MAG; i++) w.x[i] = w.target(i)
  w.measure()
  return w.force
}

/** How hard a collision at this closing speed (m/s) hits, 0..1: the picture's shake and the board's clink. */
export const clackStrength = (speed: number) => Math.min(1, speed * 1.4)

export const LINE_PTS = 280
const RINGS: [number, number][] = [
  [0, 1],
  [0.2, 8],
  [0.42, 14],
]
export const SEEDS_PER_MAG = RINGS.reduce((n, r) => n + r[1], 0)
export const N_LINES = SEEDS_PER_MAG * N_MAG
const BOUND2 = 0.5 * 0.5

export class FieldLines {
  pos = new Float32Array(N_LINES * LINE_PTS * 3)
  arc = new Float32Array(N_LINES * LINE_PTS) // distance travelled along the line, metres
  str = new Float32Array(N_LINES * LINE_PTS) // field strength, 0..1 on a log scale
  fade = new Float32Array(N_LINES * LINE_PTS) // 1, dropping to 0 at a loose end
  count = new Int32Array(N_LINES)
  private b = new Float64Array(3)

  // Every line starts just outside a north face and follows B until it enters a south face.
  trace(w: World) {
    const b = this.b
    let line = 0
    for (let m = 0; m < N_MAG; m++) {
      const p = w.pose(m)
      const ax = Math.cos(p.th)
      const az = -Math.sin(p.th)
      const sx = Math.sin(p.th)
      const sz = Math.cos(p.th)
      const cx = p.x + ax * (MAG_L / 2 + 0.0016)
      const cz = az * (MAG_L / 2 + 0.0016)
      for (const [rad, n] of RINGS) {
        for (let k = 0; k < n; k++) {
          const a = ((k + (rad > 0.3 ? 0.5 : 0)) / n) * Math.PI * 2
          const u = Math.cos(a) * rad * MAG_W
          const v = Math.sin(a) * rad * MAG_W
          let x = cx + sx * u
          let y = MAG_Y + v
          let z = cz + sz * u
          const base = line * LINE_PTS
          let len = 0
          let i = 0
          let closed = false
          for (; i < LINE_PTS; i++) {
            const near = w.field(x, y, z, b)
            const mag = Math.hypot(b[0]!, b[1]!, b[2]!)
            const o = (base + i) * 3
            this.pos[o] = x
            this.pos[o + 1] = y
            this.pos[o + 2] = z
            this.arc[base + i] = len
            this.str[base + i] = Math.min(1, Math.max(0, (Math.log10(mag + 1e-12) + 4.3) / 2.8))
            if (mag < 1e-9 || x * x + y * y + z * z > BOUND2) {
              i++
              break
            }
            if (i > 2 && w.inside(x, y, z)) {
              closed = true
              i++
              break
            }
            // midpoint step, shorter near the poles where the field bends fastest
            const h = Math.min(0.008, Math.max(0.0007, near * 0.22))
            const mx = x + (b[0]! / mag) * h * 0.5
            const my = y + (b[1]! / mag) * h * 0.5
            const mz = z + (b[2]! / mag) * h * 0.5
            w.field(mx, my, mz, b)
            const mm = Math.hypot(b[0]!, b[1]!, b[2]!) || 1
            x += (b[0]! / mm) * h
            y += (b[1]! / mm) * h
            z += (b[2]! / mm) * h
            len += h
          }
          this.count[line] = i
          for (let j = 0; j < i; j++) {
            const tail = closed ? 1 : Math.min(1, (i - 1 - j) / (i * 0.35))
            const head = Math.min(1, j / 3 + 0.25)
            this.fade[base + j] = tail * head
          }
          line++
        }
      }
    }
  }
}
