/**
 * Any LabSpec scene as a 3D studio: the 100 x 62.5 stage stands upright like a lab board, every object becomes a model
 * of the real thing (a leaf, a crown of leaves, a glass beaker, a plank, a log, a machined block, a ball, a stem, a
 * dial gauge), picked as the 2D painter picks its look (see models.ts), lit plainly: no glow, bloom or other light
 * effects, only the models. Expressions are compiled once and evaluated every frame straight into the three.js objects.
 */
import { createContext, Suspense, useContext, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { Canvas, useFrame, useThree, type RootState } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  colorHex,
  compileLab,
  PALETTE,
  SCENE_H,
  type BodyObject,
  type CompiledExpr,
  type FieldObject,
  type GaugeObject,
  type LabSpec,
  type LineObject,
  type LiquidObject,
  type Material,
  type ParticlesObject,
  type Scope,
  type TrailObject,
  type WaveObject,
} from '@together/labspec';
import type { Lab3DProps, LabFrame } from '../types';
import { bodyDims, bodyModel, DIAL_SWEEP, dialAngle, dialTicks, fitToBox, lineModel, liquidBeaker, type BodyModel } from './models';
import { glassMaterial, liquidMaterial, texturedMaterial, useModel, useTexture } from './ModelParts';

/* ------------------------------------------------------------------------------------------------ mapping */

/** World units per scene unit: the stage is 2 x 1.25 world units. */
const K = 0.02;
const wx = (x: number) => (x - 50) * K;
const wy = (y: number) => (SCENE_H - y) * K;
const fin = (v: number, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpS = new THREE.Vector3();
const WHITE = new THREE.Color('#ffffff');

/* ------------------------------------------------------------------------------------------------ context */

interface LabCtx {
  expr: (src: string) => CompiledExpr;
  /** The scope of the current frame (evaluated once per frame, shared by every object). */
  scope: (state: RootState) => Scope;
  /** The scope at mount, for sizing geometry. */
  first: Scope;
  reduced: boolean;
  spec: LabSpec;
}
const Ctx = createContext<LabCtx | null>(null);
const useLab = () => useContext(Ctx)!;

/* ------------------------------------------------------------------------------------------------ shared geometry */

let shared: {
  sphere: THREE.SphereGeometry;
  cyl: THREE.CylinderGeometry;
  cone: THREE.ConeGeometry;
  plane: THREE.PlaneGeometry;
  box: THREE.BoxGeometry;
  ball: THREE.SphereGeometry;
  /** A stem or branch: thinner at the top (+y), as a plant tapers from its base. */
  taper: THREE.CylinderGeometry;
  /** A liquid column or a log: a unit cylinder, base at y = -0.5. */
  column: THREE.CylinderGeometry;
  ring: THREE.TorusGeometry;
  disc: THREE.CylinderGeometry;
} | null = null;
function geo() {
  if (!shared) {
    shared = {
      sphere: new THREE.SphereGeometry(1, 48, 32),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 20, 1),
      cone: new THREE.ConeGeometry(1, 1, 18),
      plane: new THREE.PlaneGeometry(1, 1),
      box: new THREE.BoxGeometry(1, 1, 1),
      ball: new THREE.SphereGeometry(1, 12, 8),
      taper: new THREE.CylinderGeometry(0.6, 1, 1, 16, 1),
      column: new THREE.CylinderGeometry(0.5, 0.5, 1, 48, 1),
      ring: new THREE.TorusGeometry(1, 0.07, 12, 64),
      disc: new THREE.CylinderGeometry(1, 1, 1, 64, 1),
    };
  }
  return shared;
}

/* ------------------------------------------------------------------------------------------------ materials */

function hsl(c: THREE.Color) {
  const o = { h: 0, s: 0, l: 0 };
  c.getHSL(o);
  return o;
}

/** A plain painted surface in the object's own colour, lit by the scene's lights only (no glow). */
function paintMaterial(c: THREE.Color) {
  return new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0 });
}

/** The surface of a material picked as the 2D picks it (models.ts): plain physical materials, no glow. */
function surface(material: Material, hex: string): THREE.Material {
  const c = new THREE.Color(hex);
  switch (material) {
    case 'metal':
      // machined, not mirror-polished: the metal's own colour reads in a dim room
      return new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.85, roughness: 0.4, envMapIntensity: 1.6, clearcoat: 0.4, clearcoatRoughness: 0.2 });
    case 'glass':
      return glassMaterial(hex);
    case 'water':
      return liquidMaterial(hex);
    case 'wood':
      return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.62, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.45 });
    case 'rubber':
      return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.88, metalness: 0, sheen: 0.5, sheenRoughness: 0.8, sheenColor: c.clone().lerp(WHITE, 0.3) });
    case 'matte':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, metalness: 0 });
    case 'leaf':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0 });
    case 'glow':
      return paintMaterial(c);
    default:
      return new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.05, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.2 });
  }
}

const additive = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

/* ------------------------------------------------------------------------------------------------ studio */

function Studio() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.55;
    scene.background = new THREE.Color('#03050d');
    pmrem.dispose();
    return () => {
      scene.environment = null;
      env.dispose();
    };
  }, [gl, scene]);
  return (
    <>
      <hemisphereLight args={['#ffffff', '#3a3f4a', 0.7]} />
      <directionalLight position={[1.6, 3.2, 2.6]} intensity={1.6} color="#ffffff" />
    </>
  );
}

/** Keeps the whole stage in view at any aspect, from a slightly raised eye. */
function Rig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const dist = Math.max(1.22 / (Math.tan(half) * aspect), 0.82 / Math.tan(half));
    camera.position.set(0, 0.62 + dist * 0.2, dist);
    camera.lookAt(0, 0.6, 0);
    camera.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}

/* ------------------------------------------------------------------------------------------------ label */

const labelStyle: CSSProperties = {
  pointerEvents: 'none',
  whiteSpace: 'nowrap',
  font: '600 11px/1.2 Inter, system-ui, sans-serif',
  letterSpacing: '0.02em',
  color: '#dbe6ff',
  background: 'rgba(6, 12, 32, 0.62)',
  border: '1px solid rgba(120, 160, 255, 0.28)',
  borderRadius: 5,
  padding: '2px 6px',
};

/* ------------------------------------------------------------------------------------------------ body */

interface Box2 {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A body's centre and size in scene units; rects are cropped to the stage so off-stage ground slabs stay neat. */
function bodyBox(o: BodyObject, f: { x: CompiledExpr; y: CompiledExpr; w: CompiledExpr; h: CompiledExpr }, s: Scope, out: Box2) {
  const x = fin(f.x(s)),
    y = fin(f.y(s)),
    w = Math.abs(fin(f.w(s))),
    h = Math.abs(fin(f.h(s)));
  if (o.shape === 'circle') {
    out.x = x;
    out.y = y;
    out.w = w;
    // a circle is round unless a height is given, as in the 2D (bodyDims)
    out.h = bodyDims('circle', w, h)[1];
    return out;
  }
  const x0 = clamp(x - w / 2, -2, 102),
    x1 = clamp(x + w / 2, -2, 102),
    y0 = clamp(y - h / 2, -2, SCENE_H),
    y1 = clamp(y + h / 2, -2, SCENE_H);
  out.x = (x0 + x1) / 2;
  out.y = (y0 + y1) / 2;
  out.w = Math.max(0, x1 - x0);
  out.h = Math.max(0, y1 - y0);
  return out;
}
const depthOf = (w: number, h: number) => Math.min(Math.min(w, h) * 0.6, 8);

/** How deep (toward the viewer) a body's model is, in scene units: round things as deep as they are wide. */
function modelDepth(model: BodyModel, w: number, h: number, inVessel: boolean): number {
  switch (model) {
    case 'ball':
    case 'crown':
    case 'leaf':
      return Math.min(w, h);
    case 'log':
    case 'vessel':
      return w;
    case 'liquid':
      // in a round vessel the liquid is a round column
      return inVessel ? w : depthOf(w, h);
    default:
      return depthOf(w, h);
  }
}

function useDisposed(...items: ({ dispose(): void } | null | undefined)[]) {
  useEffect(() => () => items.forEach((i) => i?.dispose()), items); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A baked model (Poly Haven) fitted to a box of w x h x d world units. `along` turns a long model upright when h > w. */
function FittedModel({ name, material, w, h, d, upright = false, renderOrder = 0 }: { name: 'crown' | 'leaf' | 'beaker'; material: THREE.Material; w: number; h: number; d: number | null; upright?: boolean; renderOrder?: number }) {
  const { geometry, bounds } = useModel(name);
  const [W, H] = upright ? [h, w] : [w, h];
  // A flat model (d = null) keeps its own thickness in proportion to its height.
  const D = d ?? ((bounds.max[2] - bounds.min[2]) * H) / Math.max(1e-9, bounds.max[1] - bounds.min[1]);
  const fit = fitToBox(bounds, W, H, D);
  return (
    <group rotation-z={upright ? Math.PI / 2 : 0}>
      <mesh geometry={geometry} material={material} scale={fit.scale} position={fit.offset} renderOrder={renderOrder} />
    </group>
  );
}

/** The body's model at its first size (world units); the Body scales it as the size changes. */
function BodyMesh({ model, material, hex, w, h, d, inVessel }: { model: BodyModel; material: Material; hex: string; w: number; h: number; d: number; inVessel: boolean }) {
  const W = w * K,
    H = h * K,
    D = d * K;
  if (model === 'leaf' || model === 'crown' || model === 'plank' || model === 'log') return <TexturedBody model={model} material={material} hex={hex} W={W} H={H} D={D} />;
  return <PlainBody model={model} material={material} hex={hex} W={W} H={H} D={D} column={inVessel} />;
}

function PlainBody({ model, material, hex, W, H, D, column }: { model: BodyModel; material: Material; hex: string; W: number; H: number; D: number; column: boolean }) {
  const mat = useMemo(() => surface(material, hex), [material, hex]);
  const geometry = useMemo(() => {
    if (model === 'machined') return new RoundedBoxGeometry(W, H, D, 2, Math.min(W, H, D) * 0.05);
    if (model === 'block') return new RoundedBoxGeometry(W, H, D, 4, Math.min(W, H, D) * 0.14);
    return null;
  }, [model, W, H, D]);
  useDisposed(mat, geometry);
  switch (model) {
    case 'vessel':
      return <FittedModel name="beaker" material={mat} w={W} h={H} d={D} renderOrder={2} />;
    case 'liquid':
      // a column when it stands in a (round) vessel, else a block: a liquid takes its container's shape
      return <mesh geometry={column ? geo().column : geo().box} material={mat} scale={[W, H, D]} renderOrder={1} />;
    case 'ball':
      return <mesh geometry={geo().sphere} material={mat} scale={[W / 2, H / 2, D / 2]} />;
    default:
      return <mesh geometry={geometry ?? geo().box} material={mat} />;
  }
}

function TexturedBody({ model, material, hex, W, H, D }: { model: 'leaf' | 'crown' | 'plank' | 'log'; material: Material; hex: string; W: number; H: number; D: number }) {
  const map = useTexture(model === 'log' ? 'bark' : model === 'plank' ? 'wood' : model);
  const mat = useMemo(() => {
    if (model === 'plank') {
      // the oak's grain runs along the texture's height: along the plank's long side, not stretched
      const long = W >= H;
      return texturedMaterial(hex, map, material, long ? [Math.min(1, H / W), 1] : [Math.min(1, W / H), 1], long);
    }
    if (model === 'log') return texturedMaterial(hex, map, material, [1, H / (Math.PI * W)]);
    return texturedMaterial(hex, map, 'leaf');
  }, [model, hex, map, material, W, H]);
  const geometry = useMemo(() => (model === 'plank' ? new RoundedBoxGeometry(W, H, D, 3, Math.min(W, H, D) * 0.08) : null), [model, W, H, D]);
  useDisposed(mat, mat.map, geometry);
  if (model === 'leaf') return <FittedModel name="leaf" material={mat} w={W} h={H} d={null} upright={H > W} />;
  if (model === 'crown') return <FittedModel name="crown" material={mat} w={W} h={H} d={D} />;
  if (model === 'log') return <mesh geometry={geo().column} material={mat} scale={[W, H, D]} />;
  return <mesh geometry={geometry!} material={mat} />;
}

function Body({ o, inVessel }: { o: BodyObject; inVessel: boolean }) {
  const { expr, scope, first } = useLab();
  const f = useMemo(() => ({ x: expr(o.x), y: expr(o.y), w: expr(o.w), h: expr(o.h) }), [o, expr]);
  const box = useMemo<Box2>(() => ({ x: 0, y: 0, w: 0, h: 0 }), []);
  const init = useMemo(() => bodyBox(o, f, first, { x: 0, y: 0, w: 0, h: 0 }), [o, f, first]);
  const base = useMemo(() => ({ w: Math.max(init.w, 0.5), h: Math.max(init.h, 0.5) }), [init]);
  const hex = colorHex(o.color);
  const { material, model } = useMemo(() => bodyModel(o, base.w, base.h), [o, base]);
  const baseD = modelDepth(model, base.w, base.h, inVessel);
  const group = useRef<THREE.Group>(null);
  const label = useRef<THREE.Group>(null);

  useFrame((state) => {
    const s = scope(state);
    const b = bodyBox(o, f, s, box);
    const g = group.current;
    if (!g) return;
    const visible = b.w > 0.01 && b.h > 0.01 && b.y < SCENE_H + 40 && b.y > -60 && b.x > -60 && b.x < 160;
    g.visible = visible;
    const d = modelDepth(model, b.w, b.h, inVessel);
    g.position.set(wx(b.x), wy(b.y), 0);
    g.scale.set(b.w / base.w, b.h / base.h, d / baseD);
    if (label.current) {
      label.current.visible = visible;
      label.current.position.set(wx(b.x), wy(b.y - b.h / 2) + 0.035, (d / 2) * K);
    }
  });

  return (
    <>
      <group ref={group}>
        <Suspense fallback={null}>
          <BodyMesh model={model} material={material} hex={hex} w={base.w} h={base.h} d={baseD} inVessel={inVessel} />
        </Suspense>
      </group>
      {o.label && (
        <group ref={label}>
          <Html center zIndexRange={[20, 0]} style={{ transform: 'translateY(-50%)' }}>
            <div style={labelStyle}>{o.label}</div>
          </Html>
        </group>
      )}
    </>
  );
}

/* ------------------------------------------------------------------------------------------------ line */

/** A stem or branch tapers from its lower end up; the 2D's look has no direction, a plant has. */
function LineMaterial({ model, material, hex, children }: { model: 'stem' | 'branch'; material: Material; hex: string; children: (m: THREE.Material) => JSX.Element }) {
  const bark = useTexture('bark');
  const mat = useMemo(() => (model === 'branch' ? texturedMaterial(hex, bark, material, [1, 4]) : surface(material, hex)), [model, bark, material, hex]);
  useDisposed(mat, model === 'branch' ? (mat as THREE.MeshStandardMaterial).map : null);
  return children(mat);
}

function Line({ o }: { o: LineObject }) {
  const { expr, scope } = useLab();
  const f = useMemo(
    () => ({ x1: expr(o.x1), y1: expr(o.y1), x2: expr(o.x2), y2: expr(o.y2), w: expr(o.width ?? '0.4') }),
    [o, expr],
  );
  const hex = colorHex(o.color);
  const { material, model } = useMemo(() => lineModel(o), [o]);
  const plain = useMemo(() => {
    const c = new THREE.Color(hex);
    if (material === 'vector') {
      // a force or ray arrow is a diagram mark, as in the 2D: always seen, never hidden inside a body
      const m = paintMaterial(c.clone().lerp(WHITE, 0.1));
      // drawn with the see-through things, last, so no liquid or glass veils it either
      m.depthTest = false;
      m.transparent = true;
      return m;
    }
    const m = surface(material, hex);
    // a glass rod or wall is seen edge-on, through more glass than a vessel's face: it shows more
    if (material === 'glass') m.opacity = 0.35;
    return m;
  }, [hex, material]);
  useEffect(() => () => plain.dispose(), [plain]);
  const shaft = useRef<THREE.Mesh>(null);
  const head = useRef<THREE.Mesh>(null);
  const tapered = model === 'stem' || model === 'branch';

  useFrame((state) => {
    const s = scope(state);
    const sh = shaft.current;
    if (!sh) return;
    tmpA.set(wx(fin(f.x1(s))), wy(fin(f.y1(s))), 0);
    tmpB.set(wx(fin(f.x2(s))), wy(fin(f.y2(s))), 0);
    // a stem grows from its lower end
    if (tapered && tmpB.y < tmpA.y) {
      tmpDir.copy(tmpA);
      tmpA.copy(tmpB);
      tmpB.copy(tmpDir);
    }
    tmpDir.subVectors(tmpB, tmpA);
    const len = tmpDir.length();
    const r = Math.max(0.0016, (Math.max(0.1, fin(f.w(s), 0.4)) / 2) * K);
    const ok = len > 1e-5 && len < 20;
    sh.visible = ok;
    if (head.current) head.current.visible = ok && !!o.arrow;
    if (!ok) return;
    tmpDir.divideScalar(len);
    tmpQ.setFromUnitVectors(UP, tmpDir);
    let shaftLen = len;
    if (o.arrow && head.current) {
      const hl = Math.min(Math.max(r * 7, 0.022), len * 0.5);
      const hr = Math.max(r * 2.6, 0.008);
      shaftLen = len - hl * 0.9;
      head.current.quaternion.copy(tmpQ);
      head.current.scale.set(hr, hl, hr);
      head.current.position.copy(tmpB).addScaledVector(tmpDir, -hl / 2);
    }
    sh.quaternion.copy(tmpQ);
    sh.scale.set(r, shaftLen, r);
    sh.position.copy(tmpA).addScaledVector(tmpDir, shaftLen / 2);
  });

  if (tapered)
    return (
      <Suspense fallback={null}>
        <LineMaterial model={model} material={material as Material} hex={hex}>
          {(m) => <mesh ref={shaft} geometry={geo().taper} material={m} />}
        </LineMaterial>
      </Suspense>
    );
  const front = material === 'vector' ? 10 : 0;
  return (
    <>
      <mesh ref={shaft} geometry={geo().cyl} material={plain} renderOrder={front} />
      {o.arrow && <mesh ref={head} geometry={geo().cone} material={plain} renderOrder={front} />}
    </>
  );
}

/* ------------------------------------------------------------------------------------------------ field */

const RAYS = 44;
const RAY_SEG = 28;
const rayVert = /* glsl */ `
  attribute float aArc; attribute float aSeed;
  varying float vArc; varying float vSeed;
  void main() { vArc = aArc; vSeed = aSeed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const rayFrag = /* glsl */ `
  uniform float uTime; uniform float uStrength; uniform vec3 uColor;
  varying float vArc; varying float vSeed;
  void main() {
    vec3 cool = vec3(0.12, 0.26, 1.0);
    vec3 col = mix(uColor, cool, smoothstep(0.05, 0.9, vArc));
    float wave = fract(vArc * 5.0 - uTime * 0.45 + vSeed);
    float pulse = pow(1.0 - wave, 6.0);
    float a = (1.0 - vArc) * (0.35 + 0.65 * (1.0 - vArc)) * (0.55 + 1.6 * pulse) * uStrength;
    gl_FragColor = vec4(col * a * 1.6, 1.0);
  }`;

function rayGeometry() {
  const pos = new Float32Array(RAYS * RAY_SEG * 2 * 3);
  const arc = new Float32Array(RAYS * RAY_SEG * 2);
  const seed = new Float32Array(RAYS * RAY_SEG * 2);
  const golden = Math.PI * (3 - Math.sqrt(5));
  let k = 0;
  for (let i = 0; i < RAYS; i++) {
    const yy = 1 - (2 * (i + 0.5)) / RAYS;
    const rad = Math.sqrt(1 - yy * yy);
    const th = i * golden;
    // mostly in the plane of the board, with some depth
    const dx = Math.cos(th) * rad,
      dy = yy,
      dz = Math.sin(th) * rad * 0.45;
    const n = Math.hypot(dx, dy, dz);
    const bend = (i % 2 ? 1 : -1) * 0.18;
    const sd = (i * 0.618) % 1;
    for (let j = 0; j < RAY_SEG; j++) {
      for (const e of [j, j + 1]) {
        const u = e / RAY_SEG;
        const r = 0.05 + 0.95 * u;
        // a gentle curve so the lines read as a field rather than spokes
        const a = bend * u * u;
        const cx = dx / n,
          cy = dy / n;
        pos[k * 3] = r * (cx * Math.cos(a) - cy * Math.sin(a));
        pos[k * 3 + 1] = r * (cx * Math.sin(a) + cy * Math.cos(a));
        pos[k * 3 + 2] = (r * dz) / n;
        arc[k] = u;
        seed[k] = sd;
        k++;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aArc', new THREE.BufferAttribute(arc, 1));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  return g;
}

const ARROW_RINGS = [6, 11, 16];
const ARROW_DIRS = 12;

function Field({ o }: { o: FieldObject }) {
  const { expr, scope, reduced } = useLab();
  const f = useMemo(() => ({ x: expr(o.source[0]), y: expr(o.source[1]), s: expr(o.strength) }), [o, expr]);
  const color = useMemo(() => {
    const c = new THREE.Color(colorHex(o.color));
    const { l } = hsl(c);
    if (l < 0.55) c.offsetHSL(0, 0, 0.55 - l);
    return c;
  }, [o.color]);
  const group = useRef<THREE.Group>(null);
  const lines = useMemo(() => (o.kind === 'lines' ? rayGeometry() : null), [o.kind]);
  const lineMat = useMemo(() => additive(rayVert, rayFrag, { uTime: { value: 0 }, uStrength: { value: 1 }, uColor: { value: color } }), [color]);
  const arrowMat = useMemo(() => paintMaterial(color), [color]);
  const arrows = useRef<THREE.InstancedMesh>(null);
  useEffect(
    () => () => {
      lines?.dispose();
      lineMat.dispose();
      arrowMat.dispose();
    },
    [lines, lineMat, arrowMat],
  );

  useFrame((state) => {
    const s = scope(state);
    const g = group.current;
    if (!g) return;
    const x = fin(f.x(s)),
      y = fin(f.y(s));
    const str = clamp(fin(f.s(s)), 0, 3);
    g.visible = str > 0.002 && x > -40 && x < 140 && y > -40 && y < SCENE_H + 40;
    if (!g.visible) return;
    g.position.set(wx(x), wy(y), 0);
    const time = reduced ? 0 : state.clock.elapsedTime;
    if (o.kind === 'lines' && lines) {
      const reach = (14 + 30 * Math.min(str, 1.5)) * K;
      const ln = g.children[0];
      if (ln) ln.scale.setScalar(reach);
      lineMat.uniforms.uTime!.value = time;
      lineMat.uniforms.uStrength!.value = 0.35 + 0.8 * Math.min(str, 1.5);
    }
    const im = arrows.current;
    if (im) {
      let i = 0;
      for (const rr of ARROW_RINGS) {
        for (let k = 0; k < ARROW_DIRS; k++) {
          const a = (k / ARROW_DIRS) * Math.PI * 2 + (rr === 11 ? Math.PI / ARROW_DIRS : 0);
          const size = (0.9 + 1.8 * Math.min(str, 1.5) * (8 / (rr + 2))) * K;
          tmpDir.set(Math.cos(a), Math.sin(a), 0);
          tmpQ.setFromUnitVectors(UP, tmpDir);
          tmpA.set(tmpDir.x * rr * K, tmpDir.y * rr * K, 0);
          tmpS.set(size * 0.35, size, size * 0.35);
          tmpM.compose(tmpA, tmpQ, tmpS);
          im.setMatrixAt(i++, tmpM);
        }
      }
      im.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={group}>
      {o.kind === 'lines' && lines && <lineSegments geometry={lines} material={lineMat} renderOrder={3} />}
      {o.kind === 'arrows' && <instancedMesh ref={arrows} args={[geo().cone, arrowMat, ARROW_RINGS.length * ARROW_DIRS]} frustumCulled={false} />}
    </group>
  );
}

/* ------------------------------------------------------------------------------------------------ wave */

const waveVert = /* glsl */ `
  uniform float uA; uniform float uL; uniform float uPhase; uniform float uK;
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec3 p = position;
    float x = p.x / uK + 50.0;
    float arg = 6.28318530718 * (x - uPhase) / uL;
    p.y += -uA * sin(arg) * uK;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const waveFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uGlow;
  varying vec3 vN; varying vec3 vV;
  void main() {
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float core = pow(facing, 1.5);
    vec3 col = uColor * (0.55 + 1.1 * core) * uGlow + vec3(1.0) * pow(core, 8.0) * 0.35 * uGlow;
    gl_FragColor = vec4(col, 1.0);
  }`;

function Wave({ o }: { o: WaveObject }) {
  const { expr, scope } = useLab();
  const f = useMemo(() => ({ a: expr(o.amplitude), l: expr(o.wavelength), v: expr(o.speed), y: expr(o.y) }), [o, expr]);
  const { geometry, material } = useMemo(() => {
    const g = new THREE.CylinderGeometry(0.0055, 0.0055, 100 * K, 10, 320, true);
    g.rotateZ(-Math.PI / 2);
    const c = new THREE.Color(colorHex(o.color));
    const m = new THREE.ShaderMaterial({
      vertexShader: waveVert,
      fragmentShader: waveFrag,
      uniforms: {
        uA: { value: 0 },
        uL: { value: 50 },
        uPhase: { value: 0 },
        uK: { value: K },
        uColor: { value: c },
        uGlow: { value: 1 },
      },
    });
    return { geometry: g, material: m };
  }, [o.color]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  const mesh = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    const s = scope(state);
    if (!mesh.current) return;
    const t = fin(s.t ?? 0);
    const lambda = fin(f.l(s), 50);
    material.uniforms.uA!.value = clamp(fin(f.a(s)), -200, 200);
    material.uniforms.uL!.value = Math.abs(lambda) < 0.05 ? 0.05 : lambda;
    material.uniforms.uPhase!.value = fin(f.v(s)) * t;
    mesh.current.position.set(0, wy(fin(f.y(s), SCENE_H / 2)), 0);
  });
  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={1} />;
}

/* ------------------------------------------------------------------------------------------------ particles */

function Particles({ o, bubble }: { o: ParticlesObject; bubble: boolean }) {
  const { expr, scope } = useLab();
  const n = Math.max(1, Math.min(400, Math.floor(o.count)));
  const f = useMemo(
    () => ({ v: expr(o.speed), sp: expr(o.spread), x: expr(o.region[0]), y: expr(o.region[1]), w: expr(o.region[2]), h: expr(o.region[3]) }),
    [o, expr],
  );
  const state0 = useMemo(() => {
    const u = new Float32Array(n),
      v = new Float32Array(n),
      z = new Float32Array(n),
      a = new Float32Array(n),
      vz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      u[i] = Math.random();
      v[i] = Math.random();
      z[i] = Math.random() * 2 - 1;
      a[i] = Math.random() * Math.PI * 2;
      vz[i] = Math.random() * 2 - 1;
    }
    return { u, v, z, a, vz };
  }, [n]);
  const style = o.style ?? (bubble ? 'bubble' : 'ball');
  const material = useMemo(() => {
    const c = new THREE.Color(colorHex(o.color));
    if (style === 'glow') return paintMaterial(c);
    if (style === 'bubble')
      return new THREE.MeshPhysicalMaterial({
        color: c.clone().lerp(WHITE, 0.6),
        roughness: 0,
        metalness: 0,
        transparent: true,
        opacity: 0.45,
        envMapIntensity: 2,
        clearcoat: 1,
        depthWrite: false,
      });
    return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.25, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 });
  }, [o.color, style]);
  useEffect(() => () => material.dispose(), [material]);
  const im = useRef<THREE.InstancedMesh>(null);

  useFrame((state, delta) => {
    const s = scope(state);
    const m = im.current;
    if (!m) return;
    const dt = Math.min(delta, 0.05);
    const speed = Math.max(0, fin(f.v(s)));
    const spread = clamp(fin(f.sp(s)), 0, 1);
    const rx = fin(f.x(s)),
      ry = fin(f.y(s)),
      rw = Math.max(0.2, Math.abs(fin(f.w(s)))),
      rh = Math.max(0.2, Math.abs(fin(f.h(s))));
    const depth = Math.min(Math.min(rw, rh) * 0.3, 5) * K;
    const rad = clamp(Math.sqrt((rw * rh) / n) * 0.2, 0.3, 1.1) * K;
    const { u, v, z, a, vz } = state0;
    tmpQ.identity();
    tmpS.setScalar(rad);
    for (let i = 0; i < n; i++) {
      let ai = a[i]! + (Math.random() - 0.5) * spread * dt * 14;
      let ui = u[i]! + (Math.cos(ai) * speed * dt) / rw;
      let vi = v[i]! + (Math.sin(ai) * speed * dt) / rh;
      let zi = z[i]! + (vz[i]! * speed * dt * 0.5) / Math.max(rw, rh) * 2;
      if (ui < 0) {
        ui = -ui;
        ai = Math.PI - ai;
      } else if (ui > 1) {
        ui = 2 - ui;
        ai = Math.PI - ai;
      }
      if (vi < 0) {
        vi = -vi;
        ai = -ai;
      } else if (vi > 1) {
        vi = 2 - vi;
        ai = -ai;
      }
      if (zi < -1 || zi > 1) {
        zi = clamp(zi, -1, 1);
        vz[i] = -vz[i]!;
      }
      ui = clamp(ui, 0, 1);
      vi = clamp(vi, 0, 1);
      u[i] = ui;
      v[i] = vi;
      z[i] = zi;
      a[i] = ai;
      tmpA.set(wx(rx + ui * rw), wy(ry + vi * rh), zi * depth);
      tmpM.compose(tmpA, tmpQ, tmpS);
      m.setMatrixAt(i, tmpM);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={im} args={[geo().ball, material, n]} frustumCulled={false} />;
}

/* ------------------------------------------------------------------------------------------------ liquid */

/** A liquid in its glass beaker, where the 2D draws them (liquidBeaker): a real beaker, the liquid a round column in it. */
function Liquid({ o }: { o: LiquidObject }) {
  const { expr, scope, first } = useLab();
  const f = useMemo(() => ({ l: expr(o.level), x: expr(o.x), w: expr(o.w) }), [o, expr]);
  const hex = colorHex(o.color);
  const body = useMemo(() => liquidMaterial(hex), [hex]);
  const glass = useMemo(() => glassMaterial('#e8f2f8'), []);
  useDisposed(body, glass);
  // the beaker's first size; the group scales it as the width changes
  const b0 = useMemo(() => liquidBeaker(fin(f.l(first)), fin(f.x(first)), fin(f.w(first))), [f, first]);
  const beaker = useRef<THREE.Group>(null);
  const col = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const s = scope(state);
    if (!beaker.current || !col.current) return;
    const b = liquidBeaker(fin(f.l(s)), fin(f.x(s)), fin(f.w(s)));
    const cx = wx((b.left + b.right) / 2);
    beaker.current.position.set(cx, wy((b.floor + b.top) / 2), 0);
    beaker.current.scale.set(b.width / b0.width, 1, b.width / b0.width);
    // the liquid fills the beaker inside its walls and base, up to the surface
    const wall = b.width * 0.04;
    const bottom = b.floor - (b.floor - b.top) * 0.02;
    const h = Math.max(0, bottom - b.surface);
    col.current.visible = h > 0.05;
    col.current.position.set(cx, wy((bottom + b.surface) / 2), 0);
    col.current.scale.set((b.width - 2 * wall) * K, h * K, (b.width - 2 * wall) * K);
  });

  return (
    <>
      <mesh ref={col} geometry={geo().column} material={body} renderOrder={1} />
      <group ref={beaker}>
        <Suspense fallback={null}>
          <FittedModel name="beaker" material={glass} w={b0.width * K} h={(b0.floor - b0.top) * K} d={b0.width * K} renderOrder={2} />
        </Suspense>
      </group>
    </>
  );
}

/* ------------------------------------------------------------------------------------------------ trail */

const TRAIL = 160;
const trailVert = /* glsl */ `
  attribute float aAge; uniform float uPx;
  varying float vAge;
  void main() {
    vAge = aAge;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uPx * aAge / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const trailFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uDots;
  varying float vAge;
  void main() {
    float a = pow(vAge, 1.6);
    if (uDots > 0.5) {
      float d = length(gl_PointCoord - 0.5);
      a *= smoothstep(0.5, 0.0, d);
    }
    gl_FragColor = vec4(uColor * a * 1.8, 1.0);
  }`;

function Trail({ o }: { o: TrailObject }) {
  const { expr, scope } = useLab();
  const f = useMemo(() => ({ x: expr(o.x), y: expr(o.y) }), [o, expr]);
  const { geometry, lineMat, dotMat, ring } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(TRAIL * 3);
    const age = new Float32Array(TRAIL);
    for (let i = 0; i < TRAIL; i++) age[i] = i / (TRAIL - 1);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aAge', new THREE.BufferAttribute(age, 1));
    const c = new THREE.Color(colorHex(o.color));
    const uni = (dots: number) => ({ uColor: { value: c }, uDots: { value: dots }, uPx: { value: 9 * Math.min(devicePixelRatio, 2) } });
    return {
      geometry: g,
      lineMat: additive(trailVert, trailFrag, uni(0)),
      dotMat: additive(trailVert, trailFrag, uni(1)),
      ring: { xs: new Float32Array(TRAIL), ys: new Float32Array(TRAIL), head: 0, filled: false },
    };
  }, [o.color]);
  const lineObj = useMemo(() => {
    const l = new THREE.Line(geometry, lineMat);
    l.frustumCulled = false;
    l.renderOrder = 3;
    return l;
  }, [geometry, lineMat]);
  useEffect(
    () => () => {
      geometry.dispose();
      lineMat.dispose();
      dotMat.dispose();
    },
    [geometry, lineMat, dotMat],
  );

  useFrame((state) => {
    const s = scope(state);
    const x = wx(fin(f.x(s))),
      y = wy(fin(f.y(s)));
    const last = (ring.head - 1 + TRAIL) % TRAIL;
    const jump = Math.hypot(x - ring.xs[last]!, y - ring.ys[last]!);
    if (!ring.filled || jump > 0.3) {
      ring.xs.fill(x);
      ring.ys.fill(y);
      ring.filled = true;
    } else if (jump > 0.002) {
      ring.xs[ring.head] = x;
      ring.ys[ring.head] = y;
      ring.head = (ring.head + 1) % TRAIL;
    } else return;
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < TRAIL; i++) {
      const k = (ring.head + i) % TRAIL;
      arr[i * 3] = ring.xs[k]!;
      arr[i * 3 + 1] = ring.ys[k]!;
      arr[i * 3 + 2] = 0;
    }
    pos.needsUpdate = true;
  });

  return (
    <>
      <primitive object={lineObj} />
      <points geometry={geometry} material={dotMat} frustumCulled={false} renderOrder={3} />
    </>
  );
}

/* ------------------------------------------------------------------------------------------------ gauge */

/** The dial's radius in scene units, as the 2D's (R = 8 u in drawGauge). */
const DIAL_R = 8;
const ARC_SEGMENTS = 72;

/** A physical dial gauge like the 2D's: a metal bezel, a dark face with ticks, a blue arc up to the value, a needle. */
function Gauge({ o }: { o: GaugeObject }) {
  const { expr, scope } = useLab();
  const f = useMemo(() => ({ v: expr(o.value), x: expr(o.x), y: expr(o.y) }), [o, expr]);
  const mats = useMemo(
    () => ({
      bezel: new THREE.MeshPhysicalMaterial({ color: '#c0c6cf', metalness: 1, roughness: 0.28, envMapIntensity: 1.4 }),
      case: new THREE.MeshStandardMaterial({ color: '#2a2c31', roughness: 0.5, metalness: 0.2 }),
      face: new THREE.MeshStandardMaterial({ color: '#15171b', roughness: 0.8, metalness: 0 }),
      ink: new THREE.MeshStandardMaterial({ color: '#e8ecf2', roughness: 0.7, metalness: 0 }),
      arc: new THREE.MeshStandardMaterial({ color: '#5aa9ff', roughness: 0.5, metalness: 0 }),
      needle: new THREE.MeshStandardMaterial({ color: '#e5484d', roughness: 0.45, metalness: 0 }),
    }),
    [],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const ticks = useMemo(() => dialTicks(o.min, o.max), [o.min, o.max]);
  const digits = o.digits ?? (Math.abs(o.max - o.min) >= 100 ? 0 : Math.abs(o.max - o.min) >= 10 ? 1 : 2);
  const group = useRef<THREE.Group>(null);
  const tickMesh = useRef<THREE.InstancedMesh>(null);
  const arcMesh = useRef<THREE.InstancedMesh>(null);
  const needle = useRef<THREE.Group>(null);
  const text = useRef<HTMLSpanElement>(null);
  const shown = useRef('');
  const R = DIAL_R * K;

  // ticks and arc segments sit still on the face: placed once
  useEffect(() => {
    const t = tickMesh.current;
    const a = arcMesh.current;
    if (!t || !a) return;
    ticks.forEach((tk, i) => {
      const ang = dialAngle(tk.k);
      const len = tk.major ? 0.12 * R : 0.06 * R;
      const r = 0.92 * R - len / 2;
      tmpQ.setFromAxisAngle(tmpDir.set(0, 0, 1), ang - Math.PI / 2);
      tmpA.set(Math.cos(ang) * r, Math.sin(ang) * r, 0.012 * R);
      tmpS.set(tk.major ? 0.024 * R : 0.012 * R, len, 0.01 * R);
      tmpM.compose(tmpA, tmpQ, tmpS);
      t.setMatrixAt(i, tmpM);
    });
    t.instanceMatrix.needsUpdate = true;
    const seg = (DIAL_SWEEP / ARC_SEGMENTS) * 0.8 * R * 1.02;
    for (let i = 0; i < ARC_SEGMENTS; i++) {
      const ang = dialAngle((i + 0.5) / ARC_SEGMENTS);
      tmpQ.setFromAxisAngle(tmpDir.set(0, 0, 1), ang);
      tmpA.set(Math.cos(ang) * 0.8 * R, Math.sin(ang) * 0.8 * R, 0.012 * R);
      tmpS.set(0.06 * R, seg, 0.01 * R);
      tmpM.compose(tmpA, tmpQ, tmpS);
      a.setMatrixAt(i, tmpM);
    }
    a.instanceMatrix.needsUpdate = true;
  }, [ticks, R]);

  useFrame((state) => {
    const s = scope(state);
    if (!group.current) return;
    const v = fin(f.v(s));
    const span = o.max - o.min || 1;
    const k = clamp((v - o.min) / span, 0, 1);
    group.current.position.set(wx(fin(f.x(s))), wy(fin(f.y(s))), 0);
    if (arcMesh.current) arcMesh.current.count = Math.round(k * ARC_SEGMENTS);
    if (needle.current) needle.current.rotation.z = dialAngle(k) - Math.PI / 2;
    const str = v.toFixed(digits);
    if (text.current && str !== shown.current) {
      shown.current = str;
      text.current.textContent = str;
    }
  });

  return (
    <group ref={group}>
      {/* case and face: discs facing the viewer */}
      <mesh geometry={geo().disc} material={mats.case} rotation-x={Math.PI / 2} scale={[1.1 * R, 0.08 * R, 1.1 * R]} position-z={-0.04 * R} />
      <mesh geometry={geo().disc} material={mats.face} rotation-x={Math.PI / 2} scale={[0.975 * R, 0.02 * R, 0.975 * R]} />
      <mesh geometry={geo().ring} material={mats.bezel} scale={[1.04 * R, 1.04 * R, 1.04 * R]} />
      <instancedMesh ref={tickMesh} args={[geo().box, mats.ink, ticks.length]} frustumCulled={false} />
      <instancedMesh ref={arcMesh} args={[geo().box, mats.arc, ARC_SEGMENTS]} frustumCulled={false} />
      <group ref={needle} position-z={0.04 * R}>
        <mesh geometry={geo().box} material={mats.needle} scale={[0.035 * R, 0.85 * R, 0.015 * R]} position-y={0.85 * R * 0.5 - 0.12 * R} />
      </group>
      <mesh geometry={geo().disc} material={mats.bezel} rotation-x={Math.PI / 2} scale={[0.095 * R, 0.06 * R, 0.095 * R]} position-z={0.05 * R} />
      <group position={[0, -0.5 * R, 0.03 * R]}>
        <Html center zIndexRange={[20, 0]}>
          <div style={{ pointerEvents: 'none', textAlign: 'center', whiteSpace: 'nowrap', color: '#ecf0f6', font: '650 13px/1.1 Inter, system-ui, sans-serif', background: '#0b0c0e', borderRadius: 4, padding: '1px 6px' }}>
            <span ref={text} />
          </div>
        </Html>
      </group>
      <group position={[0, -1.25 * R, 0]}>
        <Html center zIndexRange={[20, 0]}>
          <div style={{ pointerEvents: 'none', whiteSpace: 'nowrap', font: '500 10px/1.3 Inter, system-ui, sans-serif', color: '#c9d4e8', letterSpacing: '0.02em' }}>{o.label}</div>
        </Html>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------------------------------------ scene */

function Objects() {
  const { spec, first, expr } = useLab();
  // particles under a liquid surface are bubbles unless the spec says otherwise
  const bubbles = useMemo(
    () =>
      spec.scene.objects.map((o) => {
        if (o.type !== 'particles' || o.style) return false;
        const rx = fin(expr(o.region[0])(first)),
          ry = fin(expr(o.region[1])(first)),
          rw = fin(expr(o.region[2])(first));
        return spec.scene.objects.some((l) => {
          if (l.type !== 'liquid') return false;
          const lx = fin(expr(l.x)(first)),
            lw = fin(expr(l.w)(first)),
            top = SCENE_H * (1 - clamp(fin(expr(l.level)(first)), 0, 1));
          return ry >= top - 1 && rx >= lx - 1 && rx + rw <= lx + lw + 1;
        });
      }),
    [spec, first, expr],
  );
  // a body of liquid standing inside a glass vessel takes the vessel's round shape
  const inVessel = useMemo(() => {
    const boxes = spec.scene.objects.map((o) => {
      if (o.type !== 'body') return null;
      const f = { x: expr(o.x), y: expr(o.y), w: expr(o.w), h: expr(o.h) };
      const b = bodyBox(o, f, first, { x: 0, y: 0, w: 0, h: 0 });
      return { b, model: bodyModel(o, Math.max(b.w, 0.5), Math.max(b.h, 0.5)).model };
    });
    const inside = (a: Box2, v: Box2) => a.x - a.w / 2 >= v.x - v.w / 2 && a.x + a.w / 2 <= v.x + v.w / 2 && a.y - a.h / 2 >= v.y - v.h / 2 && a.y + a.h / 2 <= v.y + v.h / 2;
    return boxes.map((x) => !!x && x.model === 'liquid' && boxes.some((v) => !!v && v.model === 'vessel' && inside(x.b, v.b)));
  }, [spec, first, expr]);
  return (
    <>
      {spec.scene.objects.map((o, i) => {
        const key = o.id ?? `${o.type}-${i}`;
        switch (o.type) {
          case 'body':
            return <Body key={key} o={o} inVessel={inVessel[i]!} />;
          case 'line':
            return <Line key={key} o={o} />;
          case 'field':
            return <Field key={key} o={o} />;
          case 'wave':
            return <Wave key={key} o={o} />;
          case 'particles':
            return <Particles key={key} o={o} bubble={!!bubbles[i]} />;
          case 'liquid':
            return <Liquid key={key} o={o} />;
          case 'trail':
            return <Trail key={key} o={o} />;
          case 'gauge':
            return <Gauge key={key} o={o} />;
          default:
            return null;
        }
      })}
    </>
  );
}

export default function LabSpecScene({ spec, frame, reducedMotion }: Lab3DProps) {
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const runtime = useMemo(() => compileLab(spec), [spec]);
  const ctx = useMemo<LabCtx>(() => {
    const cache: { stamp: number; f: LabFrame | null } = { stamp: -1, f: null };
    const first = frameRef.current().vars as Scope;
    return {
      expr: runtime.expr,
      first,
      reduced: reducedMotion,
      spec,
      scope: (state) => {
        const stamp = state.clock.elapsedTime;
        if (stamp !== cache.stamp || !cache.f) {
          cache.f = frameRef.current();
          cache.stamp = stamp;
        }
        return cache.f.vars as Scope;
      },
    };
  }, [runtime, spec, reducedMotion]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', minHeight: 320, background: '#03050d', overflow: 'hidden' }}>
      <Canvas flat dpr={[1, 2]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ fov: 34, near: 0.05, far: 120, position: [0, 1, 3] }}>
        <Ctx.Provider value={ctx}>
          <Studio />
          <Rig />
          <Objects />
        </Ctx.Provider>
      </Canvas>
    </div>
  );
}
