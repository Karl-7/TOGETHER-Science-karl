// Live 3D pour: a vial poured into a flask, the dye turning colour with the air it takes in, by the TOGETHER-Science teammates (branch `pitch-video`, commit 6edd4a8, David Daniels),
// taken over as it is. Changed here: the model is imported with ?url so it is a hashed, precached asset;
// `run(on)` pauses the loop; `calm` (reduced motion) holds the camera, shake and flicker still; non-null
// assertions where this project's noUncheckedIndexedAccess asks for them.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import glassware from './glassware.glb?url'
import { FLASK, MAX_DROPS, MAX_NODES, PIVOT, PourWorld, VIAL, CHEM, aeration, flaskInner, streamRadius, type PourState, type Shade } from './pourPhysics'

export type PourTelemetry = {
  q: number // ml per second leaving the vial
  state: PourState
  tilt: number // degrees
  left: number // ml still in the vial
  poured: number // ml that have landed in the flask
  shade: Shade // the colour the flask is closest to
  oxygen: number // dissolved oxygen in the flask, 0 to 1
}

// linear colours of the three forms of the dye
const COL_YELLOW = new THREE.Color(1.0, 0.6, 0.02)
const COL_RED = new THREE.Color(0.8, 0.025, 0.02)
const COL_GREEN = new THREE.Color(0.02, 0.5, 0.07)
const COL_AIR = new THREE.Color(0.9, 0.95, 1.0)
// The colour of a mix of the three. The largest share is given extra weight, the way the eye reads a flask.
function dyeColor(out: THREE.Color, y: number, r: number, g: number) {
  const a = y ** 1.6
  const b = r ** 1.6
  const c = g ** 1.6
  const n = a + b + c || 1
  return out.setRGB(
    (COL_YELLOW.r * a + COL_RED.r * b + COL_GREEN.r * c) / n,
    (COL_YELLOW.g * a + COL_RED.g * b + COL_GREEN.g * c) / n,
    (COL_YELLOW.b * a + COL_RED.b * b + COL_GREEN.b * c) / n,
  )
}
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
  uniform float uMix; uniform float uInflow; uniform float uTime; uniform vec3 uEntry;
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
      col += base * 0.6 * smoothstep(0.09, 0.0, depth); // the bright line where the surface meets the glass
    }
    gl_FragColor = vec4(col, 1.0);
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
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vCol * a * a * 1.6, 1.0);
  }`

const floorVert = /* glsl */ `
  varying vec3 vW;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const floorFrag = /* glsl */ `
  uniform vec3 uGlow; uniform float uFlaskX;
  varying vec3 vW;
  float grid(vec2 p, float s) {
    vec2 g = abs(fract(p / s - 0.5) - 0.5) / fwidth(p / s);
    return 1.0 - min(min(g.x, g.y), 1.0);
  }
  void main() {
    vec2 p = vW.xz;
    vec2 f = p - vec2(uFlaskX, 0.0);
    float d = length(f);
    vec3 col = vec3(0.012, 0.02, 0.05);
    col += vec3(0.25, 0.35, 0.7) * (grid(p, 5.0) * 0.05 + grid(p, 1.0) * 0.014);
    // light from the liquid in the flask
    col += uGlow * (0.3 * exp(-d * d / 60.0) + 0.35 * smoothstep(3.3, 2.3, d));
    float fall = smoothstep(75.0, 14.0, length(p - vec2(-1.0, 0.0)));
    gl_FragColor = vec4(mix(vec3(0.006, 0.01, 0.026), col, fall), 1.0);
  }`

const backFrag = /* glsl */ `
  varying vec3 vW;
  void main() {
    float d = length((vW.xy - vec2(-4.0, 44.0)) * vec2(0.7, 1.0));
    vec3 col = mix(vec3(0.03, 0.05, 0.14), vec3(0.006, 0.01, 0.026), smoothstep(2.0, 40.0, d));
    gl_FragColor = vec4(col, 1.0);
  }`

function liquidMaterial(a: THREE.Color, b: THREE.Color, p: THREE.Color) {
  return new THREE.ShaderMaterial({
    vertexShader: liquidVert,
    fragmentShader: liquidFrag,
    side: THREE.DoubleSide,
    uniforms: {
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
  private composer: EffectComposer
  private bloom: UnrealBloomPass
  private vial = new THREE.Group()
  private vialLiquid = liquidMaterial(COL_YELLOW, COL_YELLOW, COL_YELLOW)
  private now = COL_YELLOW.clone() // the colour of the flask, and the colour it is on its way to
  private next = COL_YELLOW.clone()
  private flaskLiquid = liquidMaterial(COL_YELLOW, this.now, this.next)
  private vialLiquidMesh: THREE.Object3D | null = null
  private stream: THREE.Mesh
  private streamMat: THREE.ShaderMaterial
  private streamIndex: Uint16Array
  private drops: THREE.InstancedMesh
  private dots: THREE.Points
  private dotMat: THREE.ShaderMaterial
  private floorMat: THREE.ShaderMaterial
  private glowCol = COL_YELLOW.clone()
  private inflow = 0
  private entryX = FLASK.x
  private time = 0
  /** Reduced motion: the camera holds still. */
  calm = false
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
    this.scene.background = new THREE.Color('#03050d')
    const pmrem = new THREE.PMREMGenerator(r)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.45
    this.scene.environmentRotation.y = 2.2 // keeps the reflection of the room's lamp off the front of the flask
    pmrem.dispose()
    const key = new THREE.DirectionalLight('#ffffff', 0.25)
    key.position.set(-50, 40, 25)
    this.scene.add(key)

    this.floorMat = new THREE.ShaderMaterial({
      vertexShader: floorVert,
      fragmentShader: floorFrag,
      uniforms: {
        uGlow: { value: this.glowCol },
        uFlaskX: { value: FLASK.x },
      },
    })
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), this.floorMat)
    floor.rotation.x = -Math.PI / 2
    this.scene.add(floor)
    const back = new THREE.Mesh(new THREE.PlaneGeometry(500, 260), new THREE.ShaderMaterial({ vertexShader: floorVert, fragmentShader: backFrag }))
    back.position.set(0, 60, -70)
    this.scene.add(back)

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
      stand.add(gltf.scene.getObjectByName('Flask')!, gltf.scene.getObjectByName('FlaskLiquid')!)
      this.scene.add(stand)
    })

    // the stream: a tube through the falling parcels
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_NODES * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage))
    sg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(MAX_NODES * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage))
    this.streamIndex = new Uint16Array(MAX_NODES * SIDES * 6)
    sg.setIndex(new THREE.BufferAttribute(this.streamIndex, 1).setUsage(THREE.DynamicDrawUsage))
    this.streamMat = new THREE.ShaderMaterial({ vertexShader: liquidVert, fragmentShader: streamFrag, uniforms: { uColA: { value: COL_YELLOW } }, side: THREE.DoubleSide })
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
    this.dotMat = new THREE.ShaderMaterial({ vertexShader: dotVert, fragmentShader: dotFrag, uniforms: { uPx: { value: 300 } }, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
    this.dots = new THREE.Points(dg, this.dotMat)
    this.dots.frustumCulled = false
    this.dots.renderOrder = 4
    this.scene.add(this.dots)

    this.composer = new EffectComposer(r)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.6, 0.7)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())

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
    this.composer.setSize(w, h)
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
    this.composer.render()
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
      if (Math.random() < 0.15) this.spawn(0, h.x, level + 0.05, rnd(0.2), rnd(10), 14 + Math.random() * 16, rnd(10), 0.35, 0.12, COL_YELLOW, 1.2)
    }
    this.inflow += ((dt > 0 ? Math.min(1, inMl / dt / 3.5) : 0) - this.inflow) * Math.min(1, dt * 6)
    // the air the stream drags under: this is the oxygen going in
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
    // the colour now, and the colour this much oxygen is taking it to
    dyeColor(this.now, w.yellow, w.red, w.green)
    const r1 = (CHEM.toRed * w.o2) / CHEM.fromRed
    const g1 = (CHEM.toGreen * w.o2) / CHEM.fromGreen
    const sum = 1 + r1 + r1 * g1
    dyeColor(this.next, 1 / sum, r1 / sum, (r1 * g1) / sum)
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

    this.glowCol.copy(this.now).multiplyScalar(0.45 + 0.25 * this.inflow)

    // camera: a little above, drifting slowly, far enough to hold the vial at any tilt
    const cx = 0.6
    const cy = 9.6
    const half = Math.tan((this.camera.fov * Math.PI) / 360)
    const dist = Math.max(27 / (2 * half), 26 / (2 * half * this.camera.aspect))
    const az = this.calm ? 0 : Math.sin(this.time * 0.19) * 0.1
    const el = 0.15 + (this.calm ? 0 : Math.sin(this.time * 0.13) * 0.025)
    this.camera.position.set(cx + Math.sin(az) * Math.cos(el) * dist, cy + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist)
    this.camera.lookAt(cx, cy, 0)

    this.onFrame({ q: w.qs, state: w.state, tilt: (w.theta * 180) / Math.PI, left: Math.max(0, w.vol), poured: w.delivered, shade: w.shade, oxygen: w.o2 })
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
