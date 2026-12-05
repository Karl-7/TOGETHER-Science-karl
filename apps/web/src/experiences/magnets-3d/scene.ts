// Live 3D magnets: two bar magnets, their field, and the force between them, by the TOGETHER-Science teammates (branch `pitch-video`, commit 6edd4a8, David Daniels),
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
import magnet from './magnet.glb?url'
import { ATTRACT_HEX, REPEL_HEX } from './colours'
import { FieldLines, LINE_PTS, MAG_L, MAG_W, MAG_Y, N_LINES, World, clackStrength } from './physics'

export type Telemetry = {
  gap: number // metres between the faces, as simulated
  handGap: number
  force: number // newtons on the right magnet, negative = pulled together
  torque: number
  field: number // tesla at the midpoint
  angle: number // degrees, right magnet
  touching: boolean
}

const S = 100 // scene units are centimetres
const ATTRACT = new THREE.Color(ATTRACT_HEX)
const REPEL = new THREE.Color(REPEL_HEX)
const N_PARTICLES = 1100
const ARCS = 4
const ARC_SEG = 14

const lineVert = /* glsl */ `
  attribute float aArc; attribute float aStr; attribute float aFade;
  varying float vArc; varying float vStr; varying float vFade; varying float vY;
  void main() {
    vArc = aArc; vStr = aStr; vFade = aFade; vY = position.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`
const lineFrag = /* glsl */ `
  uniform float uTime; uniform float uEnergy; uniform vec3 uTint;
  varying float vArc; varying float vStr; varying float vFade; varying float vY;
  void main() {
    vec3 cool = vec3(0.10, 0.22, 0.95);
    vec3 warm = vec3(1.0, 0.36, 0.06);
    vec3 col = mix(cool, warm, smoothstep(0.15, 0.85, vStr));
    col = mix(col, uTint, 0.22 * uEnergy);
    // energy travels from north to south along every line
    float wave = fract(vArc * 22.0 - uTime * (0.55 + 1.6 * uEnergy));
    float pulse = pow(1.0 - wave, 6.0);
    float a = (0.3 + 0.6 * vStr) * (0.6 + 1.8 * pulse) * vFade;
    a *= vY < 0.0 ? 0.3 : 1.0;
    gl_FragColor = vec4(col * a * (0.8 + 0.9 * uEnergy), 1.0);
  }`

const dotVert = /* glsl */ `
  attribute float aStr; attribute float aFade;
  uniform float uPx;
  varying float vStr; varying float vFade;
  void main() {
    vStr = aStr; vFade = aFade;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uPx * (0.45 + 0.55 * aStr) / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`
const dotFrag = /* glsl */ `
  varying float vStr; varying float vFade;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    vec3 col = mix(vec3(0.35, 0.55, 1.0), vec3(1.0, 0.72, 0.4), smoothstep(0.2, 0.8, vStr));
    gl_FragColor = vec4(col * a * a * vFade * 0.75, 1.0);
  }`

// The table shows the magnetic potential: rings of equal potential, orange near north, blue near south.
const floorVert = /* glsl */ `
  varying vec3 vW;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const floorFrag = /* glsl */ `
  uniform vec4 uPole[4]; uniform float uTime; uniform float uEnergy;
  varying vec3 vW;
  float grid(vec2 p, float s) {
    vec2 g = abs(fract(p / s - 0.5) - 0.5) / fwidth(p / s);
    return 1.0 - min(min(g.x, g.y), 1.0);
  }
  void main() {
    vec2 p = vW.xz;
    float phi = 0.0; float mag = 0.0;
    for (int i = 0; i < 4; i++) {
      vec3 d = vec3(p.x - uPole[i].x, uPole[i].y, p.y - uPole[i].z);
      float r = length(d) + 0.4;
      phi += uPole[i].w / r;
      mag += 1.0 / (r * r);
    }
    float f = sign(phi) * log(1.0 + abs(phi) * 14.0);
    float band = f * 3.2 - uTime * 0.22 * sign(phi);
    float w = fwidth(band);
    float ring = 1.0 - smoothstep(0.0, w * 1.6, abs(fract(band) - 0.5) * 2.0 * 0.5);
    vec3 tone = phi > 0.0 ? vec3(1.0, 0.36, 0.08) : vec3(0.16, 0.32, 1.0);
    float near = smoothstep(0.0, 2.2, abs(f));
    float fall = smoothstep(62.0, 12.0, length(p));
    vec3 col = vec3(0.012, 0.02, 0.05);
    col += tone * (0.035 + 0.05 * uEnergy) * near;
    col += tone * ring * (0.1 + 0.3 * near) * (0.55 + 0.6 * uEnergy);
    col += vec3(0.25, 0.35, 0.7) * (grid(p, 5.0) * 0.045 + grid(p, 1.0) * 0.014);
    gl_FragColor = vec4(col * fall, 1.0);
  }`

function fallbackMagnet(): THREE.Object3D {
  const g = new THREE.Group()
  const half = new THREE.BoxGeometry(MAG_L / 2, MAG_W, MAG_W)
  const n = new THREE.Mesh(half, new THREE.MeshPhysicalMaterial({ color: '#e8590c', metalness: 0.5, roughness: 0.3, clearcoat: 1 }))
  const s = new THREE.Mesh(half, new THREE.MeshPhysicalMaterial({ color: '#2545d3', metalness: 0.5, roughness: 0.3, clearcoat: 1 }))
  n.position.x = MAG_L / 4
  s.position.x = -MAG_L / 4
  g.add(n, s)
  return g
}

function arrow(): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshBasicMaterial({ color: ATTRACT.clone(), transparent: true, opacity: 0.9, depthWrite: false })
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0011, 1, 12), mat)
  shaft.rotation.z = -Math.PI / 2
  shaft.name = 'shaft'
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.0034, 0.009, 16), mat)
  head.rotation.z = -Math.PI / 2
  head.name = 'head'
  g.add(shaft, head)
  return g
}

export class MagnetScene {
  world = new World()
  onClack: (speed: number) => void = () => {}
  private lines = new FieldLines()
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(32, 1, 0.5, 600)
  private composer: EffectComposer
  private bloom: UnrealBloomPass
  private root = new THREE.Group()
  private magnets: THREE.Group[] = []
  private ghosts: THREE.LineLoop[] = []
  private arrows: THREE.Group[] = []
  private lineMesh: THREE.LineSegments
  private lineMat: THREE.ShaderMaterial
  private dotMat: THREE.ShaderMaterial
  private floorMat: THREE.ShaderMaterial
  private dots: THREE.Points
  private arcs: THREE.LineSegments
  private flash: THREE.PointLight
  private glow: THREE.Sprite
  private pLine = new Int32Array(N_PARTICLES)
  private pArc = new Float32Array(N_PARTICLES)
  private index: Uint32Array
  private energy = 0
  private tint = ATTRACT.clone()
  private shake = 0
  private time = 0
  /** Reduced motion: the camera, the tremble, the impact shake and the crackling arcs hold still. */
  calm = false
  private raf = 0
  private last = 0
  private tmp = new Float64Array(3)
  private ro: ResizeObserver

  constructor(private canvas: HTMLCanvasElement, private onFrame: (t: Telemetry) => void) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }))
    r.setPixelRatio(Math.min(devicePixelRatio, 2))
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.05
    this.scene.background = new THREE.Color('#03050d')
    const pmrem = new THREE.PMREMGenerator(r)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.3
    pmrem.dispose()

    this.root.scale.setScalar(S)
    this.scene.add(this.root)
    const key = new THREE.DirectionalLight('#ffffff', 1.3)
    key.position.set(20, 60, 40)
    this.scene.add(key)

    this.floorMat = new THREE.ShaderMaterial({
      vertexShader: floorVert,
      fragmentShader: floorFrag,
      uniforms: {
        uPole: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
        uTime: { value: 0 },
        uEnergy: { value: 0 },
      },
    })
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), this.floorMat)
    floor.rotation.x = -Math.PI / 2
    this.scene.add(floor)

    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group()
      g.add(fallbackMagnet())
      this.root.add(g)
      this.magnets.push(g)

      const hx = MAG_L / 2
      const hz = MAG_W / 2
      const pts = [new THREE.Vector3(-hx, 0, -hz), new THREE.Vector3(hx, 0, -hz), new THREE.Vector3(hx, 0, hz), new THREE.Vector3(-hx, 0, hz)]
      const ghost = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: '#8fa3ff', transparent: true, opacity: 0.35 }),
      )
      this.root.add(ghost)
      this.ghosts.push(ghost)

      const a = arrow()
      this.root.add(a)
      this.arrows.push(a)
    }
    new GLTFLoader().load(
      magnet,
      (gltf) => {
        this.magnets.forEach((g) => {
          g.clear()
          g.add(gltf.scene.clone(true))
        })
        gltf.scene.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
          if (m?.name === 'Mark') m.emissiveIntensity = 0.35
        })
      },
      undefined,
      () => {}, // keep the plain boxes if the Blender model is missing
    )

    // field lines
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.lines.pos, 3).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('aArc', new THREE.BufferAttribute(this.lines.arc, 1).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('aStr', new THREE.BufferAttribute(this.lines.str, 1).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('aFade', new THREE.BufferAttribute(this.lines.fade, 1).setUsage(THREE.DynamicDrawUsage))
    this.index = new Uint32Array(N_LINES * (LINE_PTS - 1) * 2)
    geo.setIndex(new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage))
    const additive = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }
    this.lineMat = new THREE.ShaderMaterial({
      vertexShader: lineVert,
      fragmentShader: lineFrag,
      uniforms: { uTime: { value: 0 }, uEnergy: { value: 0 }, uTint: { value: this.tint } },
      ...additive,
    })
    this.lineMesh = new THREE.LineSegments(geo, this.lineMat)
    this.lineMesh.frustumCulled = false
    this.root.add(this.lineMesh)

    // sparks that ride the lines
    const dg = new THREE.BufferGeometry()
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_PARTICLES * 3), 3).setUsage(THREE.DynamicDrawUsage))
    dg.setAttribute('aStr', new THREE.BufferAttribute(new Float32Array(N_PARTICLES), 1).setUsage(THREE.DynamicDrawUsage))
    dg.setAttribute('aFade', new THREE.BufferAttribute(new Float32Array(N_PARTICLES), 1).setUsage(THREE.DynamicDrawUsage))
    this.dotMat = new THREE.ShaderMaterial({ vertexShader: dotVert, fragmentShader: dotFrag, uniforms: { uPx: { value: 300 } }, ...additive })
    this.dots = new THREE.Points(dg, this.dotMat)
    this.dots.frustumCulled = false
    this.root.add(this.dots)
    for (let i = 0; i < N_PARTICLES; i++) {
      this.pLine[i] = i % N_LINES
      this.pArc[i] = Math.random() * 0.2
    }

    // arcs that jump the gap when the pull gets strong
    const ag = new THREE.BufferGeometry()
    ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARCS * ARC_SEG * 6), 3).setUsage(THREE.DynamicDrawUsage))
    this.arcs = new THREE.LineSegments(ag, new THREE.LineBasicMaterial({ color: '#ffffff', ...additive }))
    this.arcs.frustumCulled = false
    this.root.add(this.arcs)

    this.flash = new THREE.PointLight('#ffffff', 0, 60, 1.6)
    this.scene.add(this.flash)
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const ctx = c.getContext('2d')!
    const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.25, 'rgba(255,255,255,0.35)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 128, 128)
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }),
    )
    this.scene.add(this.glow)

    this.composer = new EffectComposer(r)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.55, 0.55)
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
    this.dotMat.uniforms.uPx!.value = h * this.renderer.getPixelRatio() * 0.27
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    this.time += dt
    const w = this.world
    w.step(dt)
    if (w.clack > 0.05) {
      this.shake = this.calm ? 0 : clackStrength(w.clack)
      this.onClack(w.clack)
    }
    this.lines.trace(w)
    this.draw(dt)
    this.composer.render()
  }

  private draw(dt: number) {
    const w = this.world
    const L = this.lines
    const F = Math.abs(w.force)
    const target = Math.min(1, Math.log10(1 + F * 6) / 2.3)
    this.energy += (target - this.energy) * Math.min(1, dt * 8)
    this.tint.lerp(w.force < 0 ? ATTRACT : REPEL, Math.min(1, dt * 6))
    this.shake *= Math.exp(-dt * 7)

    // magnets, the outlines of where the hands hold them, and the force arrows
    // arrows that point at each other must not cross in the middle
    const reach = w.force < 0 ? (w.x[1]! - w.x[0]!) / 2 - 0.012 : 1
    const len = Math.max(0.004, Math.min(0.012 + 0.05 * this.energy, reach))
    for (let i = 0; i < 2; i++) {
      const p = w.pose(i)
      // the magnets strain and tremble with the force, but stay where the sensors put them
      const amp = w.touching || this.calm ? 0 : this.energy * this.energy * 0.0007
      const tt = this.time * (w.force > 0 ? 95 : 60) + i * 1.7
      this.magnets[i]!.position.set(p.x + amp * Math.sin(tt), MAG_Y + amp * 0.7 * Math.sin(tt * 1.31), amp * 0.7 * Math.sin(tt * 0.83))
      this.magnets[i]!.rotation.set(amp * 18 * Math.sin(tt * 0.9), p.th, amp * 14 * Math.sin(tt * 1.13))
      this.ghosts[i]!.visible = false
      const dir = Math.sign(i === 1 ? w.force : -w.force) || 1
      const a = this.arrows[i]
      a!.visible = this.energy > 0.03 && !w.touching
      a!.position.set(p.x, MAG_Y + MAG_W * 1.35, 0)
      a!.scale.x = dir
      const shaft = a!.getObjectByName('shaft') as THREE.Mesh
      const head = a!.getObjectByName('head') as THREE.Mesh
      shaft.scale.y = len
      shaft.position.x = len / 2
      head.position.x = len + 0.0045
      ;(shaft.material as THREE.MeshBasicMaterial).color.copy(this.tint)
    }

    // field lines
    let n = 0
    for (let l = 0; l < N_LINES; l++) {
      const base = l * LINE_PTS
      for (let i = 0; i < L.count[l]! - 1; i++) {
        this.index[n++] = base + i
        this.index[n++] = base + i + 1
      }
    }
    const g = this.lineMesh.geometry
    g.setDrawRange(0, n)
    g.index!.needsUpdate = true
    for (const k of ['position', 'aArc', 'aStr', 'aFade']) g.attributes[k]!.needsUpdate = true
    this.lineMat.uniforms.uTime!.value = this.time
    this.lineMat.uniforms.uEnergy!.value = this.energy

    // sparks
    const dp = this.dots.geometry.attributes.position!.array as Float32Array
    const ds = this.dots.geometry.attributes.aStr!.array as Float32Array
    const df = this.dots.geometry.attributes.aFade!.array as Float32Array
    const speed = 0.035 + 0.11 * this.energy
    for (let i = 0; i < N_PARTICLES; i++) {
      const l = this.pLine[i]
      const base = l! * LINE_PTS
      const cnt = L.count[l!]
      const total = L.arc[base + cnt! - 1]
      this.pArc[i]! += speed * dt * (0.6 + ((i * 7919) % 100) / 125)
      if (this.pArc[i]! >= total! || cnt! < 2) {
        this.pLine[i] = Math.floor(Math.random() * N_LINES)
        this.pArc[i] = 0
        df[i] = 0
        continue
      }
      let lo = 0
      let hi = cnt! - 1
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (L.arc[base + mid]! <= this.pArc[i]!) lo = mid
        else hi = mid
      }
      const span = L.arc[base + hi]! - L.arc[base + lo]! || 1
      const t = (this.pArc[i]! - L.arc[base + lo]!) / span
      const a = (base + lo) * 3
      const b = (base + hi) * 3
      dp[i * 3] = L.pos[a]! + (L.pos[b]! - L.pos[a]!) * t
      dp[i * 3 + 1] = L.pos[a + 1]! + (L.pos[b + 1]! - L.pos[a + 1]!) * t
      dp[i * 3 + 2] = L.pos[a + 2]! + (L.pos[b + 2]! - L.pos[a + 2]!) * t
      ds[i] = L.str[base + lo]!
      df[i] = L.fade[base + lo]! * (dp[i * 3 + 1]! < 0 ? 0.3 : 1)
    }
    for (const k of ['position', 'aStr', 'aFade']) this.dots.geometry.attributes[k]!.needsUpdate = true

    // arcs between the facing ends: only while pulling hard, redrawn every frame so they crackle
    const heat = Math.max(0, (this.energy - 0.42) / 0.58)
    const lit = w.force < 0 && heat > 0 && !w.touching && !this.calm
    this.arcs.visible = lit
    if (lit) {
      const ap = this.arcs.geometry.attributes.position!.array as Float32Array
      const pa = w.pose(0)
      const pb = w.pose(1)
      const near = (p: { x: number; th: number }, other: number) => {
        const s = Math.sign(Math.cos(p.th) * (other - p.x)) || 1
        return [p.x + (s * Math.cos(p.th) * MAG_L) / 2, (-s * Math.sin(p.th) * MAG_L) / 2]
      }
      const [x0, z0] = near(pa, pb.x)
      const [x1, z1] = near(pb, pa.x)
      const span = Math.hypot(x1! - x0!, z1! - z0!)
      let o = 0
      for (let a = 0; a < ARCS; a++) {
        const oy = (Math.random() - 0.5) * MAG_W * 0.7
        const oz = (Math.random() - 0.5) * MAG_W * 0.7
        let px = x0!, py = MAG_Y + oy, pz = z0! + oz
        for (let k = 1; k <= ARC_SEG; k++) {
          const t = k / ARC_SEG
          const j = Math.sin(t * Math.PI) * span * 0.16
          const nx = x0! + (x1! - x0!) * t
          const ny = MAG_Y + oy + (Math.random() - 0.5) * j
          const nz = z0! + (z1! - z0!) * t + oz + (Math.random() - 0.5) * j
          ap[o++] = px; ap[o++] = py; ap[o++] = pz
          ap[o++] = nx; ap[o++] = ny; ap[o++] = nz
          px = nx; py = ny; pz = nz
        }
      }
      this.arcs.geometry.attributes.position!.needsUpdate = true
      const m = this.arcs.material as THREE.LineBasicMaterial
      m.color.copy(this.tint).lerp(new THREE.Color('#ffffff'), 0.5).multiplyScalar(heat * (0.5 + Math.random() * 0.9))
    }

    // the table
    const poles = this.floorMat.uniforms.uPole!.value as THREE.Vector4[]
    for (let i = 0; i < 2; i++) {
      const p = w.pose(i)
      for (let f = 0; f < 2; f++) {
        const s = f === 0 ? 1 : -1
        poles[i * 2 + f]!.set((p.x + (s * Math.cos(p.th) * MAG_L) / 2) * S, MAG_Y * S, ((-s * Math.sin(p.th) * MAG_L) / 2) * S, s)
      }
    }
    this.floorMat.uniforms.uTime!.value = this.time
    this.floorMat.uniforms.uEnergy!.value = this.energy

    // glow in the gap, and a flash when they meet
    const mid = ((w.x[0]! + w.x[1]!) / 2) * S
    this.glow.position.set(mid, MAG_Y * S, 0)
    const gs = 3 + this.energy * 6 + this.shake * 18
    this.glow.scale.set(gs, gs, 1)
    ;(this.glow.material as THREE.SpriteMaterial).color.copy(this.tint)
    ;(this.glow.material as THREE.SpriteMaterial).opacity = 0.04 + this.energy * 0.16 + this.shake * 0.7
    this.flash.position.set(mid, MAG_Y * S + 2, 3)
    this.flash.color.copy(this.tint)
    this.flash.intensity = this.energy * 6 + this.shake * 120
    this.bloom.strength = 0.45 + this.energy * 0.3 + this.shake * 0.9

    // camera: frame both magnets, drift a little, shake on impact
    const spread = Math.max(0.2, w.x[1]! - w.x[0]! + 0.16)
    const fit = (spread * S) / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * Math.min(1.6, this.camera.aspect))
    const dist = Math.max(34, fit * 1.05)
    const cur = this.camera.position.length() || dist
    const d = cur + (dist - cur) * Math.min(1, dt * 2.5)
    const az = this.calm ? 0 : Math.sin(this.time * 0.17) * 0.16
    const el = 0.62 + (this.calm ? 0 : Math.sin(this.time * 0.11) * 0.04)
    const sh = this.calm ? 0 : this.shake * 0.5 + this.energy * this.energy * 0.05
    this.camera.position.set(
      Math.sin(az) * Math.cos(el) * d + (Math.random() - 0.5) * sh,
      Math.sin(el) * d + (Math.random() - 0.5) * sh,
      Math.cos(az) * Math.cos(el) * d,
    )
    this.camera.lookAt(0, MAG_Y * S * 0.6, 0)

    w.field(0.5 * (w.x[0]! + w.x[1]!), MAG_Y, 0, this.tmp)
    this.onFrame({
      gap: Math.max(0, w.gap),
      handGap: w.handGap,
      force: w.force,
      torque: w.torque[1]!,
      field: Math.hypot(this.tmp[0]!, this.tmp[1]!, this.tmp[2]!),
      angle: (w.pose(1).th * 180) / Math.PI,
      touching: w.touching,
    })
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
