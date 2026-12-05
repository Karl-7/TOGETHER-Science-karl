/**
 * Any LabSpec scene as a 3D studio: the 100 x 62.5 stage stands upright like a lab board over a faint grid floor,
 * every object becomes a shaded model (painted, metal, glass, water) or a glowing line, and bloom picks up the
 * emissive parts. Expressions are compiled once and evaluated every frame straight into the three.js objects.
 */
import { createContext, useContext, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { Canvas, useFrame, useThree, type RootState } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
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
const BLUE = new THREE.Color('#3d6dff');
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
} | null = null;
function geo() {
  if (!shared) {
    shared = {
      sphere: new THREE.SphereGeometry(1, 48, 32),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 14, 1),
      cone: new THREE.ConeGeometry(1, 1, 18),
      plane: new THREE.PlaneGeometry(1, 1),
      box: new THREE.BoxGeometry(1, 1, 1),
      ball: new THREE.SphereGeometry(1, 12, 8),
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

/** The material a spec leaves out, picked from its color: pale greys are metal, water blue is water, greens are leaf. */
function autoMaterial(hex: string, c: THREE.Color): Material | 'paint' {
  if (hex.toLowerCase() === PALETTE.water) return 'water';
  if (hex.toLowerCase() === PALETTE.leaf) return 'leaf';
  const { s, l } = hsl(c);
  if (s < 0.16 && l > 0.5) return 'metal';
  return 'paint';
}

function glowMaterial(c: THREE.Color, intensity: number) {
  return new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(0.25), emissive: c, emissiveIntensity: intensity, roughness: 0.4 });
}

function surface(material: Material | undefined, hex: string, depth: number): THREE.Material {
  const c = new THREE.Color(hex);
  const m = material ?? autoMaterial(hex, c);
  switch (m) {
    case 'metal':
      return new THREE.MeshPhysicalMaterial({ color: c, metalness: 1, roughness: 0.3, envMapIntensity: 1.6, clearcoat: 0.4, clearcoatRoughness: 0.2 });
    case 'glass':
      return new THREE.MeshPhysicalMaterial({
        color: c.clone().lerp(WHITE, 0.75),
        metalness: 0,
        roughness: 0.04,
        transmission: 1,
        ior: 1.5,
        thickness: Math.max(0.01, depth * 0.5),
        specularIntensity: 1,
        envMapIntensity: 1.2,
        attenuationColor: c,
        attenuationDistance: 0.6,
      });
    case 'water':
      return new THREE.MeshPhysicalMaterial({
        color: c.clone().lerp(WHITE, 0.3),
        metalness: 0,
        roughness: 0.06,
        transmission: 0.92,
        ior: 1.33,
        thickness: Math.max(0.02, depth),
        attenuationColor: c,
        attenuationDistance: 0.35,
        emissive: c,
        emissiveIntensity: 0.08,
        envMapIntensity: 1,
      });
    case 'wood':
      return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.62, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.45, sheen: 0.2 });
    case 'rubber':
      return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.88, metalness: 0, sheen: 0.5, sheenRoughness: 0.8, sheenColor: c.clone().lerp(WHITE, 0.3) });
    case 'plastic':
      return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 });
    case 'matte':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, metalness: 0 });
    case 'leaf':
      return new THREE.MeshPhysicalMaterial({
        color: c,
        roughness: 0.5,
        metalness: 0,
        sheen: 0.6,
        sheenColor: new THREE.Color('#c8ff8a'),
        clearcoat: 0.3,
        clearcoatRoughness: 0.3,
        emissive: c,
        emissiveIntensity: 0.06,
      });
    case 'glow':
      return glowMaterial(c, 2.6);
    default:
      return new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.05, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.2 });
  }
}

const additive = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

/* ------------------------------------------------------------------------------------------------ studio */

const floorVert = /* glsl */ `
  varying vec3 vW;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const floorFrag = /* glsl */ `
  uniform float uTime;
  varying vec3 vW;
  float grid(vec2 p, float s) {
    vec2 g = abs(fract(p / s - 0.5) - 0.5) / fwidth(p / s);
    return 1.0 - min(min(g.x, g.y), 1.0);
  }
  void main() {
    vec2 p = vW.xz;
    float d = length(p - vec2(0.0, 0.2));
    float fall = smoothstep(14.0, 2.0, d);
    vec3 horizon = vec3(0.006, 0.012, 0.034);
    vec3 col = vec3(0.004, 0.007, 0.018);
    col += vec3(0.006, 0.014, 0.045) * exp(-d * d * 0.35);
    col += vec3(0.25, 0.38, 0.85) * (grid(p, 0.25) * 0.05 + grid(p, 0.05) * 0.014) * smoothstep(7.0, 1.0, d);
    gl_FragColor = vec4(mix(horizon, col, fall), 1.0);
  }`;
const skyVert = /* glsl */ `
  varying vec3 vD;
  void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const skyFrag = /* glsl */ `
  varying vec3 vD;
  void main() {
    vec3 top = vec3(0.0012, 0.002, 0.006);
    vec3 horizon = vec3(0.006, 0.012, 0.034);
    vec3 col = mix(horizon, top, smoothstep(-0.02, 0.55, vD.y));
    float spot = exp(-pow(length(vD - normalize(vec3(0.0, 0.32, -1.0))) * 1.7, 2.0));
    col += vec3(0.006, 0.014, 0.042) * spot;
    col = mix(horizon, col, smoothstep(0.0, 0.2, vD.y));
    gl_FragColor = vec4(col, 1.0);
  }`;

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
  const floorMat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: floorVert, fragmentShader: floorFrag, uniforms: { uTime: { value: 0 } } }), []);
  const skyMat = useMemo(() => new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false }), []);
  return (
    <>
      <mesh material={skyMat} renderOrder={-10}>
        <sphereGeometry args={[40, 32, 16]} />
      </mesh>
      <mesh material={floorMat} rotation-x={-Math.PI / 2} position-y={-0.001}>
        <planeGeometry args={[40, 40]} />
      </mesh>
      <ambientLight intensity={0.12} color="#8fb0ff" />
      <directionalLight position={[1.6, 3.2, 2.6]} intensity={1.5} color="#ffffff" />
      <directionalLight position={[-2.5, 1.2, 1.5]} intensity={0.35} color="#9db8ff" />
      <directionalLight position={[0, 2.2, -3]} intensity={1.6} color="#5c86ff" />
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

/* ------------------------------------------------------------------------------------------------ holo ring */

const ringFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uAlpha; uniform float uTime;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float core = exp(-pow((d - 0.66) / 0.028, 2.0));
    float halo = exp(-pow((d - 0.66) / 0.13, 2.0)) * 0.35;
    float outer = exp(-pow((d - 0.86) / 0.012, 2.0)) * (0.35 + 0.15 * sin(uTime * 1.4));
    float fill = smoothstep(0.66, 0.0, d) * 0.12;
    float a = (core * 1.3 + halo + outer + fill) * uAlpha * smoothstep(1.0, 0.92, d);
    gl_FragColor = vec4(uColor * a, 1.0);
  }`;
const uvVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

function makeRing(hex: string) {
  const c = new THREE.Color(hex).lerp(BLUE, 0.45);
  const { l } = hsl(c);
  if (l < 0.5) c.offsetHSL(0, 0, 0.5 - l);
  return additive(uvVert, ringFrag, { uColor: { value: c }, uAlpha: { value: 1 }, uTime: { value: 0 } });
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
  textShadow: '0 0 6px rgba(80, 130, 255, 0.5)',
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
    out.h = h;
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

function Body({ o }: { o: BodyObject }) {
  const { expr, scope, first, reduced } = useLab();
  const f = useMemo(() => ({ x: expr(o.x), y: expr(o.y), w: expr(o.w), h: expr(o.h) }), [o, expr]);
  const box = useMemo<Box2>(() => ({ x: 0, y: 0, w: 0, h: 0 }), []);
  const init = useMemo(() => bodyBox(o, f, first, { x: 0, y: 0, w: 0, h: 0 }), [o, f, first]);
  const base = useMemo(() => ({ w: Math.max(init.w, 0.5), h: Math.max(init.h, 0.5) }), [init]);
  const baseD = depthOf(base.w, base.h);
  const hex = colorHex(o.color);
  const geometry = useMemo(() => {
    if (o.shape === 'circle') return geo().sphere;
    const r = Math.min(base.w, base.h, baseD) * K * 0.2;
    return new RoundedBoxGeometry(base.w * K, base.h * K, baseD * K, 4, r);
  }, [o.shape, base, baseD]);
  const material = useMemo(() => surface(o.material, hex, baseD * K), [o.material, hex, baseD]);
  const main = init.w <= 24 && init.h <= 24 && Math.min(init.w, init.h) >= 3.5;
  const ringMat = useMemo(() => (main ? makeRing(hex) : null), [main, hex]);
  useEffect(
    () => () => {
      if (geometry !== geo().sphere) geometry.dispose();
      material.dispose();
      ringMat?.dispose();
    },
    [geometry, material, ringMat],
  );
  const mesh = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const label = useRef<THREE.Group>(null);

  useFrame((state) => {
    const s = scope(state);
    const b = bodyBox(o, f, s, box);
    const m = mesh.current;
    if (!m) return;
    const visible = b.w > 0.01 && b.h > 0.01 && b.y < SCENE_H + 40 && b.y > -60 && b.x > -60 && b.x < 160;
    m.visible = visible;
    const d = depthOf(b.w, b.h);
    m.position.set(wx(b.x), wy(b.y), 0);
    if (o.shape === 'circle') m.scale.set((b.w / 2) * K, (b.h / 2) * K, (Math.min(b.w, b.h) / 2) * K);
    else m.scale.set(b.w / base.w, b.h / base.h, d / baseD);
    if (label.current) {
      label.current.visible = visible;
      label.current.position.set(wx(b.x), wy(b.y - b.h / 2) + 0.035, (d / 2) * K);
    }
    if (ring.current && ringMat) {
      const bottom = Math.max(0, wy(b.y + b.h / 2));
      ring.current.visible = visible;
      ring.current.position.set(wx(b.x), 0.002, 0);
      const r = (Math.max(b.w, d) / 2) * K * 1.5 + 0.03;
      ring.current.scale.set(r * 2, r * 2, 1);
      ringMat.uniforms.uAlpha!.value = 0.95 * Math.exp(-bottom * 1.6);
      if (!reduced) ringMat.uniforms.uTime!.value = state.clock.elapsedTime;
    }
  });

  return (
    <>
      <mesh ref={mesh} geometry={geometry} material={material} />
      {ringMat && <mesh ref={ring} geometry={geo().plane} material={ringMat} rotation-x={-Math.PI / 2} renderOrder={2} />}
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

function Line({ o }: { o: LineObject }) {
  const { expr, scope } = useLab();
  const f = useMemo(
    () => ({ x1: expr(o.x1), y1: expr(o.y1), x2: expr(o.x2), y2: expr(o.y2), w: expr(o.width ?? '0.4') }),
    [o, expr],
  );
  const hex = colorHex(o.color);
  const material = useMemo(() => {
    const c = new THREE.Color(hex);
    if (o.arrow && !o.material) return glowMaterial(c.clone().lerp(WHITE, 0.1), 2.2);
    if (!o.material && autoMaterial(hex, c) === 'paint' && hsl(c).s > 0.35) return glowMaterial(c, 1.5);
    return surface(o.material, hex, 0.01);
  }, [hex, o.arrow, o.material]);
  useEffect(() => () => material.dispose(), [material]);
  const shaft = useRef<THREE.Mesh>(null);
  const head = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const s = scope(state);
    const sh = shaft.current;
    if (!sh) return;
    tmpA.set(wx(fin(f.x1(s))), wy(fin(f.y1(s))), 0);
    tmpB.set(wx(fin(f.x2(s))), wy(fin(f.y2(s))), 0);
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

  return (
    <>
      <mesh ref={shaft} geometry={geo().cyl} material={material} />
      {o.arrow && <mesh ref={head} geometry={geo().cone} material={material} />}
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
const glowFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uStrength; uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - 0.5;
    float d = length(p) * 2.0;
    float ang = atan(p.y, p.x);
    float shimmer = 0.85 + 0.15 * sin(ang * 7.0 + uTime * 1.3) * sin(d * 9.0 - uTime * 2.0);
    float a = exp(-d * d * 4.5) * shimmer + exp(-d * d * 40.0) * 0.8;
    gl_FragColor = vec4(uColor * a * uStrength * smoothstep(1.0, 0.85, d), 1.0);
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
  const glowMat = useMemo(() => additive(uvVert, glowFrag, { uTime: { value: 0 }, uStrength: { value: 1 }, uColor: { value: color } }), [color]);
  const arrowMat = useMemo(() => glowMaterial(color, 2), [color]);
  const arrows = useRef<THREE.InstancedMesh>(null);
  const glow = useRef<THREE.Mesh>(null);
  useEffect(
    () => () => {
      lines?.dispose();
      lineMat.dispose();
      glowMat.dispose();
      arrowMat.dispose();
    },
    [lines, lineMat, glowMat, arrowMat],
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
    if (glow.current) {
      const isHeat = o.kind === 'heat';
      const r = (isHeat ? 10 + 22 * Math.min(str, 1.5) : 4 + 6 * Math.min(str, 1.5)) * K;
      glow.current.scale.set(r * 2, r * 2, 1);
      glowMat.uniforms.uStrength!.value = (isHeat ? 1.6 : 1.2) * Math.min(str, 1.5);
      glowMat.uniforms.uTime!.value = time;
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
      <mesh ref={glow} geometry={geo().plane} material={glowMat} renderOrder={3} />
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
    const { l } = hsl(c);
    const dim = l < 0.35;
    if (dim) c.lerp(new THREE.Color('#4a6cff'), 0.4);
    const m = new THREE.ShaderMaterial({
      vertexShader: waveVert,
      fragmentShader: waveFrag,
      uniforms: {
        uA: { value: 0 },
        uL: { value: 50 },
        uPhase: { value: 0 },
        uK: { value: K },
        uColor: { value: c },
        uGlow: { value: dim ? 0.6 : 1.6 },
      },
      transparent: dim,
      depthWrite: !dim,
      blending: dim ? THREE.AdditiveBlending : THREE.NormalBlending,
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
    if (style === 'glow') return glowMaterial(c, 2.4);
    if (style === 'bubble')
      return new THREE.MeshPhysicalMaterial({
        color: c.clone().lerp(WHITE, 0.6),
        roughness: 0,
        metalness: 0,
        transmission: 1,
        ior: 1.33,
        thickness: 0.01,
        emissive: c,
        emissiveIntensity: 0.25,
        envMapIntensity: 2,
        clearcoat: 1,
      });
    return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.25, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, emissive: c, emissiveIntensity: 0.35 });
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

function Liquid({ o }: { o: LiquidObject }) {
  const { expr, scope } = useLab();
  const f = useMemo(() => ({ l: expr(o.level), x: expr(o.x), w: expr(o.w) }), [o, expr]);
  const hex = colorHex(o.color);
  const { body, top, edge } = useMemo(() => {
    const c = new THREE.Color(hex);
    const bodyMat = surface('water', hex, 0.2) as THREE.MeshPhysicalMaterial;
    bodyMat.transmission = 0.96;
    bodyMat.attenuationDistance = 1.4;
    bodyMat.emissiveIntensity = 0.04;
    const topMat = new THREE.MeshPhysicalMaterial({ color: c.clone().lerp(WHITE, 0.35), roughness: 0.05, transmission: 0.6, emissive: c, emissiveIntensity: 0.35, transparent: true, opacity: 0.85 });
    const edgeMat = glowMaterial(c.clone().lerp(WHITE, 0.4), 2.2);
    return { body: bodyMat, top: topMat, edge: edgeMat };
  }, [hex]);
  useEffect(
    () => () => {
      body.dispose();
      top.dispose();
      edge.dispose();
    },
    [body, top, edge],
  );
  const vol = useRef<THREE.Mesh>(null);
  const surf = useRef<THREE.Mesh>(null);
  const line = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const s = scope(state);
    if (!vol.current || !surf.current || !line.current) return;
    const level = clamp(fin(f.l(s)), 0, 1);
    const w = Math.max(0.2, Math.abs(fin(f.w(s))));
    const cx = fin(f.x(s)) + w / 2;
    const h = level * SCENE_H;
    const d = Math.min(w * 0.5, 16) * K;
    const visible = h > 0.05;
    vol.current.visible = surf.current.visible = line.current.visible = visible;
    vol.current.position.set(wx(cx), (h / 2) * K, 0);
    vol.current.scale.set(w * K, h * K, d);
    surf.current.position.set(wx(cx), h * K + 0.0005, 0);
    surf.current.scale.set(w * K, d, 1);
    line.current.position.set(wx(cx), h * K, d / 2);
    line.current.scale.set(w * K, 0.0025, 0.0025);
  });

  return (
    <>
      <mesh ref={vol} geometry={geo().box} material={body} />
      <mesh ref={surf} geometry={geo().plane} material={top} rotation-x={-Math.PI / 2} />
      <mesh ref={line} geometry={geo().box} material={edge} />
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

const gaugeFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uFrac; uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - 0.5;
    float d = length(p) * 2.0;
    float ang = atan(p.x, -p.y); // 0 at the bottom, clockwise positive
    float sweep = (ang + 3.14159265) / 6.2831853; // 0..1 starting at the bottom
    float u = (sweep - 0.125) / 0.75; // the dial covers 270 degrees
    float inDial = step(0.0, u) * step(u, 1.0);
    float track = exp(-pow((d - 0.78) / 0.03, 2.0)) * inDial;
    float lit = exp(-pow((d - 0.78) / 0.045, 2.0)) * inDial * step(u, uFrac);
    float ticks = step(0.92, fract(u * 10.0 + 0.04)) * smoothstep(0.62, 0.66, d) * smoothstep(0.72, 0.68, d) * inDial;
    float halo = exp(-pow((d - 0.78) / 0.2, 2.0)) * 0.12;
    float a = track * 0.28 + lit * 1.5 + ticks * 0.35 + halo;
    gl_FragColor = vec4(uColor * a, 1.0);
  }`;

function Gauge({ o }: { o: GaugeObject }) {
  const { expr, scope } = useLab();
  const f = useMemo(() => ({ v: expr(o.value), x: expr(o.x), y: expr(o.y) }), [o, expr]);
  const mat = useMemo(() => additive(uvVert, gaugeFrag, { uColor: { value: new THREE.Color('#5ea8ff') }, uFrac: { value: 0 }, uTime: { value: 0 } }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const digits = o.digits ?? (Math.abs(o.max - o.min) >= 100 ? 0 : Math.abs(o.max - o.min) >= 10 ? 1 : 2);
  const mesh = useRef<THREE.Mesh>(null);
  const label = useRef<THREE.Group>(null);
  const text = useRef<HTMLSpanElement>(null);
  const shown = useRef('');

  useFrame((state) => {
    const s = scope(state);
    if (!mesh.current) return;
    const v = fin(f.v(s));
    const span = o.max - o.min || 1;
    mat.uniforms.uFrac!.value = clamp((v - o.min) / span, 0, 1);
    const x = wx(fin(f.x(s))),
      y = wy(fin(f.y(s)));
    mesh.current.position.set(x, y, 0);
    const sz = 13 * K;
    mesh.current.scale.set(sz, sz, 1);
    if (label.current) label.current.position.set(x, y, 0.001);
    const str = v.toFixed(digits);
    if (text.current && str !== shown.current) {
      shown.current = str;
      text.current.textContent = str;
    }
  });

  return (
    <>
      <mesh ref={mesh} geometry={geo().plane} material={mat} renderOrder={3} />
      <group ref={label}>
        <Html center zIndexRange={[20, 0]}>
          <div style={{ pointerEvents: 'none', textAlign: 'center', whiteSpace: 'nowrap', color: '#dbe6ff', font: '600 13px/1.1 Inter, system-ui, sans-serif', textShadow: '0 0 8px rgba(80,140,255,0.7)' }}>
            <span ref={text} />
            <div style={{ font: '500 9px/1.3 Inter, system-ui, sans-serif', color: '#8fa8d8', letterSpacing: '0.04em', marginTop: 2 }}>{o.label}</div>
          </div>
        </Html>
      </group>
    </>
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
  return (
    <>
      {spec.scene.objects.map((o, i) => {
        const key = o.id ?? `${o.type}-${i}`;
        switch (o.type) {
          case 'body':
            return <Body key={key} o={o} />;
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
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur luminanceThreshold={0.7} luminanceSmoothing={0.2} intensity={0.85} radius={0.72} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Vignette offset={0.3} darkness={0.55} />
        </EffectComposer>
      </Canvas>
    </div>
  );
}
