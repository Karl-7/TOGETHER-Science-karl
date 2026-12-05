// Live 3D pour: a vial poured into a flask, the dye turning colour with the air it takes in, by the TOGETHER-Science teammates (branch `pitch-video`, commit 6edd4a8, David Daniels).
// Changed here: the model is imported with ?url so it is a hashed, precached asset; `run(on)` pauses the loop;
// `calm` (reduced motion) holds the camera, shake and flicker still; non-null assertions where this project's
// noUncheckedIndexedAccess asks for them. For the lab lesson: the labs' blueprint stage (_shared/blueprint, the flask's
// colour pooling on the floor once dye is in), plain light, no bloom; the vial holds a colourless solution (each one poured is), the flask's colour
// shows only once dye is in, a dropper over the flask lets the dye in (`dropper`, DROPPER_TIP), the flask rocks
// while it is shaken (world.shake), and `inset` frames the glassware in the room the lesson's panels leave.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { addBlueprintStage } from '../_shared/blueprint'
import { framing, type Inset } from '../_shared/lesson'
import glassware from './glassware.glb?url'
import { CLEAR, flaskColour } from './dye'
import { DYE_FULL_ML, FLASK, MAX_DROPS, MAX_NODES, PIVOT, PourWorld, VIAL, CHEM, aeration, flaskInner, streamRadius, type PourState, type Shade } from './pourPhysics'

export type PourTelemetry = {
  q: number // ml per second leaving the vial
  state: PourState
  tilt: number // degrees
  left: number // ml still in the vial
  poured: number // ml that have landed in the flask
  shade: Shade // the colour the flask is closest to
  oxygen: number // dissolved oxygen in the flask, 0 to 1
  dye: [number, number, number] // shares of the yellow, red and green forms
  fill: number // how high the liquid stands in the flask, 0 (floor) to 1 (rim)
  landed: number // parcels and drops that reached the flask this frame
  tint: number // how strongly the dye colours the flask, 0 (no dye) to 1
}

const COL_AIR = new THREE.Color(0.9, 0.95, 1.0)
/** How strongly the dye in the flask shows: in proportion to the dye, full with a flask's worth. */
const tintOf = (w: PourWorld) => Math.min(1, w.dyeMl / DYE_FULL_ML)
/** The dropper's tip, over the middle of the flask's mouth. */
export const DROPPER_TIP = { x: FLASK.x, y: FLASK.top + 1.2 }
const DROPPER_LEN = 5
const SIDES = 10
const MAX_P = 600

const liquidVert = /* glsl */ `
  varying vec3 vW; varying vec3 vN;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
    #endif
    vec4 w = m * vec4(position, 1.0);
    vW = w.xyz; vN = normalize(mat3(m) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`
// A liquid is the whole inside of its glass, cut off above the level. Looking down through the cut
// you see the inside of the far wall, and painting that as the surface closes the liquid.
const liquidFrag = /* glsl */ `
  uniform vec4 uPlane; uniform vec3 uColA; uniform vec3 uColB; uniform vec3 uColP;
  uniform float uMix; uniform float uInflow; uniform float uTime; uniform vec3 uEntry; uniform float uAlpha;
  varying vec3 vW; varying vec3 vN;
  float swirl(vec3 p, float t) {
    return sin(p.x * 1.9 + t * 1.3 + sin(p.y * 2.3 - t)) * sin(p.y * 1.6 - t * 0.9 + sin(p.z * 2.1 + t * 0.7)) ;
  }
  void main() {
    float depth = uPlane.w - dot(vW, uPlane.xyz);
    if (depth < 0.0) discard;
    vec3 V = normalize(cameraPosition - vW);
    // the colour does not change everywhere at once: streaks of the next colour wind through the liquid
    float s = swirl(vW, uTime);
    vec3 base = mix(uColB, uColP, clamp(uMix * (0.5 + 0.9 * s), 0.0, 1.0));
    // fresh liquid spreads out from where the stream comes in
    vec3 e = vW - uEntry;
    float plume = uInflow * exp(-dot(e.xz, e.xz) * 0.5 - max(0.0, -e.y) * 0.75) * (0.75 + 0.5 * swirl(vW * 2.0, uTime * 2.4));
    base = mix(base, uColA, clamp(plume, 0.0, 0.6));
    vec3 col;
    if (!gl_FrontFacing) {
      float ring = 0.5 + 0.5 * sin(length(e.xz) * 9.0 - uTime * 14.0);
      col = base * (0.95 + 0.35 * ring * uInflow * exp(-length(e.xz) * 0.8));
    } else {
      vec3 N = normalize(vN);
      float f = pow(1.0 - max(dot(N, V), 0.0), 2.2);
      float body = mix(1.0, 0.5, smoothstep(0.0, 4.5, depth));
      float spec = pow(max(dot(reflect(-V, N), normalize(vec3(0.35, 0.8, 0.5))), 0.0), 40.0);
      col = base * (0.5 * body + 0.5 * f) + vec3(0.1) * spec;
    }
    gl_FragColor = vec4(col, uAlpha);
  }`

const streamFrag = /* glsl */ `
  uniform vec3 uColA;
  varying vec3 vW; varying vec3 vN;
  void main() {
    vec3 V = normalize(cameraPosition - vW);
    vec3 N = normalize(vN);
    float f = pow(1.0 - max(dot(N, V), 0.0), 1.6);
    float spec = pow(max(dot(reflect(-V, N), normalize(vec3(0.35, 0.8, 0.5))), 0.0), 30.0);
    gl_FragColor = vec4(uColA * (0.7 + 0.6 * f) + vec3(0.5) * spec, 1.0);
  }`

const dotVert = /* glsl */ `
  attribute vec3 aCol; attribute float aSize; uniform float uPx;
  varying vec3 vCol;
  void main() {
    vCol = aCol;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uPx * aSize / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`
const dotFrag = /* glsl */ `
  varying vec3 vCol;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(vCol, smoothstep(0.5, 0.3, d));
  }`

function liquidMaterial(a: THREE.Color, b: THREE.Color, p: THREE.Color) {
  return new THREE.ShaderMaterial({
    vertexShader: liquidVert,
    fragmentShader: liquidFrag,
    side: THREE.DoubleSide,
    transparent: true,
    uniforms: {
      uAlpha: { value: 1 },
      uPlane: { value: new THREE.Vector4(0, 1, 0, 0) },
      uColA: { value: a },
      uColB: { value: b },
      uColP: { value: p },
      uMix: { value: 0 },
      uInflow: { value: 0 },
      uTime: { value: 0 },
      uEntry: { value: new THREE.Vector3(0, -99, 0) },
    },
  })
}

export class PourScene {
  world = new PourWorld()
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(30, 1, 1, 700)
  private vial = new THREE.Group()
  private inCol = new THREE.Color(...CLEAR) // the solution in the vial, and in the stream from it: both are colourless
  private vialLiquid = liquidMaterial(this.inCol, this.inCol, this.inCol)
  private now = new THREE.Color(...CLEAR) // the colour of the flask, and the colour it is on its way to
  private next = new THREE.Color(...CLEAR)
  private flaskLiquid = liquidMaterial(this.inCol, this.now, this.next)
  private flaskGroup: THREE.Group | null = null
  private flaskLiquidMesh: THREE.Object3D | null = null
  private dropperGroup = new THREE.Group()
  private rock = 0
  private vialLiquidMesh: THREE.Object3D | null = null
  private stream: THREE.Mesh
  private streamMat: THREE.ShaderMaterial
  private streamIndex: Uint16Array
  private drops: THREE.InstancedMesh
  private dots: THREE.Points
  private dotMat: THREE.ShaderMaterial
  private inflow = 0
  private glow: THREE.Color
  private entryX = FLASK.x
  private time = 0
  /** Reduced motion: the camera holds still. */
  calm = false
  /** Room the panels over the picture take off each side, px. */
  inset: Inset = { left: 0, right: 0, top: 0, bottom: 0 }
  /** The dropper is over the flask. */
  dropper = false
  private raf = 0
  private last = 0
  private ro: ResizeObserver
  // splashes and air bubbles
  private p = { pos: new Float32Array(MAX_P * 3), vel: new Float32Array(MAX_P * 3), col: new Float32Array(MAX_P * 3), base: new Float32Array(MAX_P * 3), size: new Float32Array(MAX_P), life: new Float32Array(MAX_P), max: new Float32Array(MAX_P), kind: new Uint8Array(MAX_P) }
  private pNext = 0
  private m4 = new THREE.Matrix4()

  constructor(private canvas: HTMLCanvasElement, private onFrame: (t: PourTelemetry) => void) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }))
    r.setPixelRatio(Math.min(devicePixelRatio, 2))
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.05
    const pmrem = new THREE.PMREMGenerator(r)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.45
    this.scene.environmentRotation.y = 2.2 // keeps the reflection of the room's lamp off the front of the flask
    pmrem.dispose()
    const key = new THREE.DirectionalLight('#ffffff', 1)
    key.position.set(-50, 40, 25)
    this.scene.add(key)

    // the stage: sized to the vial at its highest, the light pooling around the flask
    this.glow = addBlueprintStage(this.scene, { size: PIVOT.y + VIAL.H, centre: { x: FLASK.x, z: 0 } }).glow

    // the dropper over the flask: a glass tube and a rubber bulb
    const dGlass = new THREE.MeshPhysicalMaterial({ color: '#eaf1ff', roughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false })
    const dTube = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.07, DROPPER_LEN, 20, 1, true), dGlass)
    dTube.position.y = DROPPER_LEN / 2
    const bulb = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 1.3, 6, 20), new THREE.MeshStandardMaterial({ color: '#5a1f1a', roughness: 0.7 }))
    bulb.position.y = DROPPER_LEN + 1
    this.dropperGroup.add(dTube, bulb)
    this.dropperGroup.position.set(DROPPER_TIP.x, DROPPER_TIP.y, 0)
    this.dropperGroup.visible = false
    this.scene.add(this.dropperGroup)

    // the glass, built in Blender
    this.vial.position.set(PIVOT.x, PIVOT.y, 0)
    this.scene.add(this.vial)
    const glass = new THREE.MeshPhysicalMaterial({ color: '#eaf1ff', roughness: 0.05, metalness: 0, transmission: 1, thickness: 0.0015, ior: 1.47, specularIntensity: 1, envMapIntensity: 0.6, depthWrite: false }) // thickness is in model units: the model is in metres
    const mark = new THREE.MeshBasicMaterial({ color: '#8f9cc8', transparent: true, opacity: 0.7, side: THREE.DoubleSide })
    new GLTFLoader().load(glassware, (gltf) => {
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const name = (mesh.material as THREE.Material).name
        mesh.material = name === 'Glass' ? glass : name === 'Mark' ? mark : name === 'LiquidA' ? this.vialLiquid : this.flaskLiquid
        if (name === 'Glass') mesh.renderOrder = 2
        if (name === 'Mark') mesh.renderOrder = 3
      })
      const hold = new THREE.Group()
      hold.scale.setScalar(100)
      hold.position.set(-VIAL.lipR, -VIAL.H - 0.02, 0)
      this.vialLiquidMesh = gltf.scene.getObjectByName('VialLiquid') ?? null
      hold.add(gltf.scene.getObjectByName('Vial')!, this.vialLiquidMesh!)
      this.vial.add(hold)
      const stand = new THREE.Group()
      stand.scale.setScalar(100)
      stand.position.set(FLASK.x, 0, 0)
      this.flaskLiquidMesh = gltf.scene.getObjectByName('FlaskLiquid') ?? null
      stand.add(gltf.scene.getObjectByName('Flask')!, this.flaskLiquidMesh!)
      this.flaskGroup = stand
      this.scene.add(stand)
    })

    // the stream: a tube through the falling parcels
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_NODES * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage))
    sg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(MAX_NODES * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage))
    this.streamIndex = new Uint16Array(MAX_NODES * SIDES * 6)
    sg.setIndex(new THREE.BufferAttribute(this.streamIndex, 1).setUsage(THREE.DynamicDrawUsage))
    this.streamMat = new THREE.ShaderMaterial({ vertexShader: liquidVert, fragmentShader: streamFrag, uniforms: { uColA: { value: this.inCol } }, side: THREE.DoubleSide })
    this.stream = new THREE.Mesh(sg, this.streamMat)
    this.stream.frustumCulled = false
    this.scene.add(this.stream)
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), this.streamMat, MAX_DROPS)
    this.drops.frustumCulled = false
    this.scene.add(this.drops)

    const dg = new THREE.BufferGeometry()
    dg.setAttribute('position', new THREE.BufferAttribute(this.p.pos, 3).setUsage(THREE.DynamicDrawUsage))
    dg.setAttribute('aCol', new THREE.BufferAttribute(this.p.col, 3).setUsage(THREE.DynamicDrawUsage))
    dg.setAttribute('aSize', new THREE.BufferAttribute(this.p.size, 1).setUsage(THREE.DynamicDrawUsage))
    this.dotMat = new THREE.ShaderMaterial({ vertexShader: dotVert, fragmentShader: dotFrag, uniforms: { uPx: { value: 300 } }, depthWrite: false, transparent: true })
    this.dots = new THREE.Points(dg, this.dotMat)
    this.dots.frustumCulled = false
    this.dots.renderOrder = 4
    this.scene.add(this.dots)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    this.resize()
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  private resize() {
    const w = this.canvas.clientWidth || 1
    const h = this.canvas.clientHeight || 1
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.dotMat.uniforms.uPx!.value = h * this.renderer.getPixelRatio() * 1.1
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    this.time += dt
    this.world.step(dt)
    this.draw(dt)
    this.renderer.render(this.scene, this.camera)
  }

  private spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: THREE.Color, gain: number) {
    const i = this.pNext
    this.pNext = (i + 1) % MAX_P
    const p = this.p
    p.pos.set([x, y, z], i * 3)
    p.vel.set([vx, vy, vz], i * 3)
    p.base.set([c.r * gain, c.g * gain, c.b * gain], i * 3)
    p.life[i] = p.max[i] = life
    p.size[i] = size
    p.kind[i] = kind
  }

  private draw(dt: number) {
    const w = this.world
    const rnd = (a: number) => (Math.random() - 0.5) * 2 * a
    const level = w.level
    const depthNow = Math.max(0.2, level - FLASK.floor - 0.2)

    // what landed since the last frame
    let inMl = 0
    for (const h of w.hits) {
      inMl += h.ml
      this.entryX += (h.x - this.entryX) * 0.3
      if (Math.random() < 0.15) this.spawn(0, h.x, level + 0.05, rnd(0.2), rnd(10), 14 + Math.random() * 16, rnd(10), 0.35, 0.12, this.inCol, 1)
    }
    this.inflow += ((dt > 0 ? Math.min(1, inMl / dt / 3.5) : 0) - this.inflow) * Math.min(1, dt * 6)
    // the air the stream drags under: this is the oxygen going in
    // and the air a shake beats in, anywhere in the flask
    if (w.flaskMl > 0) {
      for (let k = Math.min(1.5, CHEM.shake * w.shake * 4) * dt * 60; k > Math.random(); k--) {
        this.spawn(1, FLASK.x + rnd(flaskInner(level) * 0.7), level - 0.1 - Math.random() * Math.min(2.2, depthNow), rnd(flaskInner(level) * 0.7), rnd(2), -2 - Math.random() * 4, rnd(2), 1.5, 0.07 + Math.random() * 0.09, COL_AIR, 0.8)
      }
    }
    for (let k = Math.min(1.5, aeration(w.inQ) * 9) * dt * 60; k > Math.random(); k--) {
      this.spawn(1, this.entryX + rnd(0.35), level - 0.1 - Math.random() * Math.min(2.2, depthNow), rnd(0.35), rnd(2), -4 - Math.random() * 9, rnd(2), 2.5, 0.07 + Math.random() * 0.09, COL_AIR, 0.5)
    }

    // the vial and the liquid in it
    this.vial.rotation.z = -w.theta
    const lean = w.slosh
    const up = this.vialLiquid.uniforms.uPlane!.value as THREE.Vector4
    up.set(Math.sin(lean), Math.cos(lean), 0, 0)
    up.w = (PIVOT.x - 0.4) * up.x + (PIVOT.y + Math.max(w.head, -30)) * up.y
    if (this.vialLiquidMesh) this.vialLiquidMesh.visible = w.vol > 0.03
    const fl = this.flaskLiquid.uniforms
    ;(fl.uPlane!.value as THREE.Vector4).set(0, 1, 0, level + 0.03 * Math.sin(this.time * 9) * this.inflow)
    // the colour now, and the colour this much oxygen is taking it to; see-through while there is little dye
    const tint = tintOf(w)
    this.now.setRGB(...flaskColour(w.yellow, w.red, w.green, tint))
    this.glow.copy(this.now).multiplyScalar((0.45 + 0.25 * this.inflow) * tint)
    const r1 = (CHEM.toRed * w.o2) / CHEM.fromRed
    const g1 = (CHEM.toGreen * w.o2) / CHEM.fromGreen
    const sum = 1 + r1 + r1 * g1
    this.next.setRGB(...flaskColour(1 / sum, r1 / sum, (r1 * g1) / sum, tint))
    fl.uAlpha!.value = 0.35 + 0.65 * tint
    this.vialLiquid.uniforms.uAlpha!.value = 0.35
    if (this.flaskLiquidMesh) this.flaskLiquidMesh.visible = w.flaskMl > 0.05
    // the flask rocks on the bench while it is shaken; the dropper stands over it while the dye goes in
    if (this.flaskGroup) {
      this.rock += dt * 2 * Math.PI * 3
      const a = this.calm ? 0 : 0.35 * Math.min(1, w.shake)
      this.flaskGroup.position.set(FLASK.x + a * Math.cos(this.rock), 0, a * Math.sin(this.rock))
    }
    this.dropperGroup.visible = this.dropper
    fl.uMix!.value = 0.2 + 0.8 * this.inflow
    fl.uInflow!.value = this.inflow
    fl.uTime!.value = this.time
    ;(fl.uEntry!.value as THREE.Vector3).set(this.entryX, level, 0)

    // the stream
    const n = w.n
    const pos = this.stream.geometry.attributes.position!.array as Float32Array
    const nor = this.stream.geometry.attributes.normal!.array as Float32Array
    const same = (a: number, b: number) => n.on[a] && n.on[b] && n.chain[a] === n.chain[b]
    let k = 0
    for (let i = 0; i < MAX_NODES; i++) {
      if (!n.on[i]) continue
      const prev = (i + MAX_NODES - 1) % MAX_NODES
      const next = (i + 1) % MAX_NODES
      const speed = Math.hypot(n.vx[i]!, n.vy[i]!)
      let r = streamRadius(n.q[i]!, speed) * 1.45
      r *= 1 + 0.8 * Math.exp(-n.age[i]! * 50) // a wider tongue where it leaves the lip
      r *= 1 + 0.3 * Math.min(1, n.age[i]! * 7) * Math.max(0, 1 - n.q[i]! / 3) * Math.sin(i * 1.1) // a thin stream starts to bead
      if (!same(prev, i) || !same(i, next)) r *= 0.4
      const tx = n.vx[i]! / (speed || 1)
      const ty = n.vy[i]! / (speed || 1)
      for (let s = 0; s < SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2
        const c = Math.cos(a)
        const z = Math.sin(a)
        const o = (i * SIDES + s) * 3
        nor[o] = -ty * c
        nor[o + 1] = tx * c
        nor[o + 2] = z
        pos[o] = n.x[i]! + nor[o] * r
        pos[o + 1] = n.y[i]! + nor[o + 1]! * r
        pos[o + 2] = z * r
      }
      if (same(i, next)) {
        for (let s = 0; s < SIDES; s++) {
          const a = i * SIDES + s
          const b = i * SIDES + ((s + 1) % SIDES)
          const c = next * SIDES + s
          const d = next * SIDES + ((s + 1) % SIDES)
          this.streamIndex[k++] = a
          this.streamIndex[k++] = c
          this.streamIndex[k++] = b
          this.streamIndex[k++] = b
          this.streamIndex[k++] = c
          this.streamIndex[k++] = d
        }
      }
    }
    const sg = this.stream.geometry
    sg.setDrawRange(0, k)
    sg.index!.needsUpdate = true
    sg.attributes.position!.needsUpdate = true
    sg.attributes.normal!.needsUpdate = true

    for (let i = 0; i < MAX_DROPS; i++) {
      const on = w.d.on[i]
      const stretch = 1 + Math.min(0.7, Math.abs(w.d.vy[i]!) / 160)
      this.m4.makeScale(on ? 0.19 : 0, on ? 0.19 * stretch : 0, on ? 0.19 : 0)
      this.m4.setPosition(w.d.x[i]!, w.d.y[i]!, 0)
      this.drops.setMatrixAt(i, this.m4)
    }
    this.drops.instanceMatrix.needsUpdate = true

    // splashes fall, bubbles rise
    const p = this.p
    for (let i = 0; i < MAX_P; i++) {
      if (p.life[i]! <= 0) {
        p.size[i] = 0
        continue
      }
      p.life[i]! -= dt
      const o = i * 3
      let fade = Math.min(1, p.life[i]! / p.max[i]! / 0.5)
      if (p.kind[i] === 0) {
        p.vel[o + 1]! -= 600 * dt
        if (p.pos[o + 1]! < 0.05) p.life[i] = 0
      } else {
        p.vel[o]! += rnd(8) * dt
        p.vel[o + 1]! += (7 - p.vel[o + 1]!) * Math.min(1, dt * 3)
        const lim = flaskInner(p.pos[o + 1]!) - 0.2
        const off = Math.hypot(p.pos[o]! - FLASK.x, p.pos[o + 2]!)
        if (off > lim) {
          p.pos[o] = FLASK.x + ((p.pos[o]! - FLASK.x) * lim) / off
          p.pos[o + 2]! *= lim / off
        }
        if (p.pos[o + 1]! > level - 0.05) p.life[i] = 0
        fade = Math.min(1, (p.max[i]! - p.life[i]!) * 4)
      }
      for (let c = 0; c < 3; c++) {
        p.pos[o + c]! += p.vel[o + c]! * dt
        p.col[o + c] = p.base[o + c]! * fade
      }
    }
    for (const a of ['position', 'aCol', 'aSize']) this.dots.geometry.attributes[a]!.needsUpdate = true

    // camera: a little above, drifting slowly, far enough to hold the vial at any tilt, in the room the panels leave
    const cx = 0.6
    const cy = 9.6
    const pw = this.canvas.clientWidth || 1
    const ph = this.canvas.clientHeight || 1
    const { dist, dx, dy } = framing(pw, ph, this.inset, this.camera.fov, 26, 27)
    this.camera.setViewOffset(pw, ph, -dx, -dy, pw, ph)
    const az = this.calm ? 0 : Math.sin(this.time * 0.19) * 0.1
    const el = 0.15 + (this.calm ? 0 : Math.sin(this.time * 0.13) * 0.025)
    this.camera.position.set(cx + Math.sin(az) * Math.cos(el) * dist, cy + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist)
    this.camera.lookAt(cx, cy, 0)

    this.onFrame({ q: w.qs, state: w.state, tilt: (w.theta * 180) / Math.PI, left: Math.max(0, w.vol), poured: w.delivered, shade: w.shade, oxygen: w.o2, dye: [w.yellow, w.red, w.green], fill: w.flaskMl > 0 ? (w.level - FLASK.floor) / (FLASK.top - FLASK.floor) : 0, landed: w.hits.length, tint })
  }

  /** Starts or pauses the loop (the page is paused while the experiment is). */
  run(on: boolean) {
    cancelAnimationFrame(this.raf)
    if (on) {
      this.last = performance.now()
      this.raf = requestAnimationFrame(this.frame)
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.renderer.dispose()
  }
}
