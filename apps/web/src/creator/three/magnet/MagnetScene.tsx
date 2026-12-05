/**
 * Two neodymium bar magnets on a sheet of paper strewn with iron filings, in real metres on the lab bench. The hand
 * sets the gap; the filings, field lines and compasses all follow the analytic field of the two magnets, and the
 * arrows show the force from the lab's own dipole formula.
 */
import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, RoundedBox } from '@react-three/drei';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  ShaderMaterial,
  type Mesh,
  type Texture,
} from 'three';
import { RimLight, Stage, Studio } from '../Stage';
import type { Lab3DProps } from '../types';
import {
  AXIS_Y,
  A_X,
  MAG_H,
  MAG_L,
  MAG_W,
  PAPER_D,
  PAPER_W,
  PAPER_Y,
  fieldAt,
  fluxAt,
  makePair,
  setPair,
  traceLine,
  underMagnet,
  type MagnetPair,
} from './field';
import { blobShadow, brushedNormal, compassDial, paperTextures, poleLetter } from './textures';

const FILINGS = 24000;
const LINES = 6;
const LINE_PTS = 300;
const RADIAL = 8;
const COMPASSES: [number, number][] = [
  [-0.083, 0.04],
  [0.035, -0.054],
];
const LINE_COLOR = new Color(0.42, 0.7, 1.0);

/* ------------------------------------------------------------------------------------------------ materials */

function useMaterials() {
  return useMemo(() => {
    const brushed = brushedNormal();
    brushed.repeat.set(1, 3);
    const nickel = new MeshPhysicalMaterial({
      color: '#d6d8db',
      metalness: 1,
      roughness: 0.2,
      normalMap: brushed,
      envMapIntensity: 1.25,
      clearcoat: 0.3,
      clearcoatRoughness: 0.15,
    });
    nickel.normalScale.set(0.35, 0.35);
    const paint = (color: string) =>
      new MeshPhysicalMaterial({ color, metalness: 0.05, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1 });
    const red = paint('#c8211f');
    const blue = paint('#1f4fbf');
    const letterN = poleLetter('N');
    const letterS = poleLetter('S');
    const mkLetter = (map: Texture) =>
      new MeshStandardMaterial({ map, transparent: true, roughness: 0.3, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
    const brass = new MeshPhysicalMaterial({ color: '#c7a25a', metalness: 1, roughness: 0.28, normalMap: brushed, clearcoat: 0.4 });
    brass.normalScale.set(0.2, 0.2);
    const glass = new MeshPhysicalMaterial({
      color: '#ffffff',
      metalness: 0,
      roughness: 0.02,
      transparent: true,
      opacity: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0,
      envMapIntensity: 2,
      depthWrite: false,
    });
    const dial = new MeshStandardMaterial({ map: compassDial(), roughness: 0.6 });
    const needleN = new MeshPhysicalMaterial({ color: '#d0262b', roughness: 0.35, metalness: 0.2, clearcoat: 0.6 });
    const needleS = new MeshPhysicalMaterial({ color: '#e9ecef', roughness: 0.25, metalness: 0.8 });
    const arrow = new MeshPhysicalMaterial({ color: '#f0a01a', emissive: '#ff7a00', emissiveIntensity: 0.25, roughness: 0.3, clearcoat: 0.8 });
    const ink = new MeshStandardMaterial({ color: '#2b3038', roughness: 0.7 });
    const { map, bump } = paperTextures();
    const paper = new MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 0.6, roughness: 0.93, color: '#bdbab3' });
    const blob = new MeshBasicMaterial({ map: blobShadow(), transparent: true, depthWrite: false, color: '#000000', polygonOffset: true, polygonOffsetFactor: -1 });
    return { brushed, nickel, red, blue, letterN: mkLetter(letterN), letterS: mkLetter(letterS), brass, glass, dial, needleN, needleS, arrow, ink, paper, blob };
  }, []);
}

type Mats = ReturnType<typeof useMaterials>;

/* ------------------------------------------------------------------------------------------------ magnet */

/** One bar magnet along local +x (north end at +x): nickel-plated pole pieces, a red north half and a blue south half. */
function BarMagnet({ m }: { m: Mats }) {
  const cap = 0.003;
  const half = (MAG_L - 2 * cap) / 2;
  return (
    <group>
      <mesh name="blob" position={[0, -AXIS_Y + PAPER_Y + 0.00004, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.blob}>
        <planeGeometry args={[MAG_L * 1.35, MAG_W * 2.6]} />
      </mesh>
      <RoundedBox args={[half, MAG_H * 0.985, MAG_W * 0.985]} radius={0.0007} smoothness={4} position={[half / 2, 0, 0]} material={m.red} castShadow receiveShadow />
      <RoundedBox args={[half, MAG_H * 0.985, MAG_W * 0.985]} radius={0.0007} smoothness={4} position={[-half / 2, 0, 0]} material={m.blue} castShadow receiveShadow />
      <RoundedBox args={[cap, MAG_H, MAG_W]} radius={0.0008} smoothness={4} position={[half + cap / 2, 0, 0]} material={m.nickel} castShadow receiveShadow />
      <RoundedBox args={[cap, MAG_H, MAG_W]} radius={0.0008} smoothness={4} position={[-half - cap / 2, 0, 0]} material={m.nickel} castShadow receiveShadow />
      <mesh position={[half * 0.55, MAG_H * 0.4926 + 0.00002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.letterN}>
        <planeGeometry args={[0.0072, 0.0072]} />
      </mesh>
      <mesh position={[-half * 0.55, MAG_H * 0.4926 + 0.00002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.letterS}>
        <planeGeometry args={[0.0072, 0.0072]} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------------------------------------ filings */

interface FilingData {
  x: Float32Array;
  z: Float32Array;
  len: Float32Array;
  thick: Float32Array;
  keep: Float32Array;
  jitter: Float32Array;
  phase: Float32Array;
}

function makeFilings(): FilingData {
  let s = 987654321;
  const r = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const d: FilingData = {
    x: new Float32Array(FILINGS),
    z: new Float32Array(FILINGS),
    len: new Float32Array(FILINGS),
    thick: new Float32Array(FILINGS),
    keep: new Float32Array(FILINGS),
    jitter: new Float32Array(FILINGS),
    phase: new Float32Array(FILINGS),
  };
  const mx = PAPER_W / 2 - 0.008;
  const mz = PAPER_D / 2 - 0.008;
  for (let i = 0; i < FILINGS; i++) {
    if (i % 5 < 2) {
      // Two in five scattered near the axis, where the field is strongest.
      const u = r() * 2 - 1;
      const x = -0.01 + u * 0.13;
      const z = (r() + r() + r() - 1.5) * 0.045;
      d.x[i] = Math.abs(x) < mx ? x : (r() * 2 - 1) * mx;
      d.z[i] = Math.abs(z) < mz ? z : (r() * 2 - 1) * mz;
    } else {
      d.x[i] = (r() * 2 - 1) * mx;
      d.z[i] = (r() * 2 - 1) * mz;
    }
    d.len[i] = 0.0011 + Math.pow(r(), 1.5) * 0.0028;
    d.thick[i] = 0.00022 + r() * 0.00018;
    d.keep[i] = r();
    d.jitter[i] = (r() - 0.5) * Math.PI;
    d.phase[i] = r();
  }
  return d;
}

const B = { x: 0, y: 0, z: 0 };

/** Writes every filing's matrix for the current field: aligned where the field is strong, scattered where weak. */
function layFilings(mesh: InstancedMesh, d: FilingData, pair: MagnetPair): void {
  const a = mesh.instanceMatrix.array as Float32Array;
  const y = PAPER_Y + 0.00012;
  for (let i = 0; i < FILINGS; i++) {
    const x = d.x[i]!;
    const z = d.z[i]!;
    const o = i * 16;
    const mag = fieldAt(pair, x, y, z, B);
    let visible = !underMagnet(pair, x, z, 0.0009);
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let c = 1;
    let s = 0;
    if (visible) {
      // Filings gather along field lines (contours of the flux function) and crowd where the field is strong.
      const psi = fluxAt(pair, x, y, z) + (d.phase[i]! - 0.5) * 0.05;
      const streak = 0.5 + 0.5 * Math.cos(psi * Math.PI * 2 * 7);
      const strong = Math.min(1, Math.max(0, Math.log10(mag / 2.5e-4) / 2));
      const p = (0.03 + 0.97 * Math.pow(strong, 1.3)) * (0.2 + 0.8 * streak * streak);
      visible = d.keep[i]! < p;
      if (visible) {
        const align = Math.min(1, Math.max(0, Math.log10(mag / 6e-5) / 1.2));
        const ang = Math.atan2(-B.z, B.x) + d.jitter[i]! * (1 - align) * 1.2 + d.jitter[i]! * 0.06;
        c = Math.cos(ang);
        s = Math.sin(ang);
        sx = d.len[i]! * (0.55 + 0.6 * strong);
        sy = d.thick[i]!;
        sz = d.thick[i]! * 1.3;
      }
    }
    a[o] = c * sx;
    a[o + 1] = 0;
    a[o + 2] = -s * sx;
    a[o + 3] = 0;
    a[o + 4] = 0;
    a[o + 5] = sy;
    a[o + 6] = 0;
    a[o + 7] = 0;
    a[o + 8] = s * sz;
    a[o + 9] = 0;
    a[o + 10] = c * sz;
    a[o + 11] = 0;
    a[o + 12] = x;
    a[o + 13] = y + sy * 0.5;
    a[o + 14] = z;
    a[o + 15] = 1;
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/* ------------------------------------------------------------------------------------------------ field lines */

const lineVert = /* glsl */ `
attribute vec2 aArc;
uniform float uWiden;
varying vec2 vArc;
varying vec3 vN;
varying vec3 vV;
void main() {
  vArc = aArc;
  vec4 mv = modelViewMatrix * vec4(position + normal * uWiden, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const lineFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uHalo;
varying vec2 vArc;
varying vec3 vN;
varying vec3 vV;
void main() {
  float fade = smoothstep(0.0, 0.006, vArc.x) * smoothstep(0.0, 0.02, vArc.y);
  float d = fract(vArc.x / 0.014 - uTime * 0.3);
  float dash = smoothstep(0.0, 0.2, d) * (1.0 - smoothstep(0.32, 0.7, d));
  float facing = abs(dot(normalize(vN), normalize(vV)));
  vec3 col;
  float alpha;
  if (uHalo > 0.5) {
    col = uColor * (1.1 + 0.8 * dash);
    alpha = fade * pow(facing, 1.5) * (0.1 + 0.2 * dash);
  } else {
    col = uColor * (0.55 + 0.9 * dash) + vec3(1.0, 0.97, 0.92) * pow(facing, 5.0) * (0.2 + 0.8 * dash);
    alpha = fade * (0.45 + 0.5 * dash);
  }
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface LineBuffers {
  geo: BufferGeometry;
  pos: Float32Array;
  nor: Float32Array;
  arc: Float32Array;
  idx: Uint16Array;
  xs: Float32Array;
  zs: Float32Array;
  len: Float32Array;
}

function makeLineBuffers(): LineBuffers {
  const verts = LINES * LINE_PTS * RADIAL;
  const geo = new BufferGeometry();
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const arc = new Float32Array(verts * 2);
  const idx = new Uint16Array(LINES * (LINE_PTS - 1) * RADIAL * 6);
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nor, 3));
  geo.setAttribute('aArc', new BufferAttribute(arc, 2));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.boundingSphere = null;
  return { geo, pos, nor, arc, idx, xs: new Float32Array(LINE_PTS), zs: new Float32Array(LINE_PTS), len: new Float32Array(LINE_PTS) };
}

const SEEDS: [number, number][] = [
  // [magnet: 0 fixed, 1 moving], angle from the north end's outward direction (radians)
  [0, 0.38],
  [0, -0.38],
  [0, 1.05],
  [0, -1.05],
  [1, 1.75],
  [1, -1.75],
];

/** Traces the field lines from both north poles and rebuilds the tube mesh in place. */
function buildLines(L: LineBuffers, pair: MagnetPair): void {
  const R = 0.0005;
  let idxCount = 0;
  for (let li = 0; li < LINES; li++) {
    const [which, ang] = SEEDS[li]!;
    const pole = pair.poles[which === 0 ? 0 : 2];
    const ox = which === 0 ? 1 : pair.bdx;
    const oz = which === 0 ? 0 : pair.bdz;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const dx = ox * c - oz * s;
    const dz = ox * s + oz * c;
    const n = traceLine(pair, pole.x + dx * 0.0036, pole.z + dz * 0.0036, 0.0009, L.xs, L.zs, PAPER_W / 2 - 0.02, PAPER_D / 2 - 0.02);
    let total = 0;
    L.len[0] = 0;
    for (let i = 1; i < n; i++) {
      total += Math.hypot(L.xs[i]! - L.xs[i - 1]!, L.zs[i]! - L.zs[i - 1]!);
      L.len[i] = total;
    }
    const base = li * LINE_PTS * RADIAL;
    for (let i = 0; i < LINE_PTS; i++) {
      const k = Math.min(i, n - 1);
      const k0 = Math.max(0, k - 1);
      const k1 = Math.min(n - 1, k + 1);
      let tx = L.xs[k1]! - L.xs[k0]!;
      let tz = L.zs[k1]! - L.zs[k0]!;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      // Side vector in the paper plane; the other axis of the tube's cross-section is straight up.
      const sx = -tz;
      const sz = tx;
      const cx = L.xs[k]!;
      const cz = L.zs[k]!;
      for (let j = 0; j < RADIAL; j++) {
        const a = (j / RADIAL) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const nx = sx * ca;
        const ny = sa;
        const nz = sz * ca;
        const v = base + i * RADIAL + j;
        L.pos[v * 3] = cx + nx * R;
        L.pos[v * 3 + 1] = AXIS_Y + ny * R;
        L.pos[v * 3 + 2] = cz + nz * R;
        L.nor[v * 3] = nx;
        L.nor[v * 3 + 1] = ny;
        L.nor[v * 3 + 2] = nz;
        L.arc[v * 2] = L.len[k]!;
        L.arc[v * 2 + 1] = total - L.len[k]!;
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < RADIAL; j++) {
        const j1 = (j + 1) % RADIAL;
        const a0 = base + i * RADIAL + j;
        const a1 = base + i * RADIAL + j1;
        const b0 = a0 + RADIAL;
        const b1 = a1 + RADIAL;
        L.idx[idxCount++] = a0;
        L.idx[idxCount++] = b0;
        L.idx[idxCount++] = a1;
        L.idx[idxCount++] = a1;
        L.idx[idxCount++] = b0;
        L.idx[idxCount++] = b1;
      }
    }
  }
  const g = L.geo;
  (g.getAttribute('position') as BufferAttribute).needsUpdate = true;
  (g.getAttribute('normal') as BufferAttribute).needsUpdate = true;
  (g.getAttribute('aArc') as BufferAttribute).needsUpdate = true;
  g.index!.needsUpdate = true;
  g.setDrawRange(0, idxCount);
  g.computeBoundingSphere();
}

/* ------------------------------------------------------------------------------------------------ compass */

function makeNeedle(): [ExtrudeGeometry, ExtrudeGeometry] {
  const w = 0.0013;
  const l = 0.0078;
  const north = new Shape();
  north.moveTo(0, -w);
  north.lineTo(l, 0);
  north.lineTo(0, w);
  north.closePath();
  const south = new Shape();
  south.moveTo(0, -w);
  south.lineTo(-l, 0);
  south.lineTo(0, w);
  south.closePath();
  const opts = { depth: 0.0003, bevelEnabled: true, bevelThickness: 0.0001, bevelSize: 0.0001, bevelSegments: 2 };
  const gn = new ExtrudeGeometry(north, opts);
  const gs = new ExtrudeGeometry(south, opts);
  gn.rotateX(-Math.PI / 2);
  gs.rotateX(-Math.PI / 2);
  return [gn, gs];
}

function Compass({ m, position, needleRef, geos }: { m: Mats; position: [number, number]; needleRef: (g: Group | null) => void; geos: [ExtrudeGeometry, ExtrudeGeometry] }) {
  const R = 0.0098;
  const H = 0.0052;
  return (
    <group position={[position[0], PAPER_Y, position[1]]}>
      <mesh position={[0, 0.00004, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.blob}>
        <planeGeometry args={[R * 3, R * 3]} />
      </mesh>
      <mesh position={[0, H / 2, 0]} material={m.brass} castShadow receiveShadow>
        <cylinderGeometry args={[R, R * 1.02, H, 64, 1, true]} />
      </mesh>
      <mesh position={[0, H - 0.0002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.brass}>
        <ringGeometry args={[R * 0.9, R, 64]} />
      </mesh>
      <mesh position={[0, 0.0003, 0]} material={m.brass} castShadow>
        <cylinderGeometry args={[R, R, 0.0006, 64]} />
      </mesh>
      <mesh position={[0, 0.0026, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.dial} receiveShadow>
        <circleGeometry args={[R * 0.9, 64]} />
      </mesh>
      <group ref={needleRef} position={[0, 0.0038, 0]}>
        <mesh geometry={geos[0]} material={m.needleN} castShadow />
        <mesh geometry={geos[1]} material={m.needleS} castShadow />
        <mesh position={[0, 0.0004, 0]} material={m.brass}>
          <sphereGeometry args={[0.0009, 16, 12]} />
        </mesh>
      </group>
      <mesh position={[0, H - 0.0062, 0]} material={m.glass}>
        <sphereGeometry args={[0.0105, 48, 16, 0, Math.PI * 2, 0, 0.98]} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------------------------------------ force arrow */

function Arrow({ m, arrowRef }: { m: Mats; arrowRef: (g: Group | null) => void }) {
  // Points along local +x; scale.x sets the shaft length in metres, the head keeps its size.
  return (
    <group ref={arrowRef}>
      <mesh name="shaft" material={m.arrow} rotation={[0, 0, -Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.00075, 0.00075, 1, 16]} />
      </mesh>
      <mesh name="head" material={m.arrow} rotation={[0, 0, -Math.PI / 2]} castShadow>
        <coneGeometry args={[0.0022, 0.005, 24]} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------------------------------------ labels */

const labelStyle: CSSProperties = {
  font: '600 10.5px/1.2 system-ui, -apple-system, Segoe UI, sans-serif',
  color: '#1c2129',
  background: 'rgba(255,255,255,0.88)',
  padding: '2px 6px',
  borderRadius: 5,
  boxShadow: '0 1px 3px rgba(0,0,0,0.18)',
  whiteSpace: 'nowrap',
  fontVariantNumeric: 'tabular-nums',
  pointerEvents: 'none',
  userSelect: 'none',
};

/* ------------------------------------------------------------------------------------------------ scene */

function fmtForce(f: number): string {
  return f >= 1 ? f.toFixed(2) : f >= 0.1 ? f.toFixed(3) : f.toFixed(4);
}

/** A grey epoxy-resin lab worktop, the usual surface of a school physics bench. Its top is y = 0. */
function Worktop() {
  return (
    <mesh position={[0, -0.025, 0]} receiveShadow castShadow>
      <boxGeometry args={[0.9, 0.05, 0.56]} />
      <meshPhysicalMaterial color="#5d636b" roughness={0.42} clearcoat={0.5} clearcoatRoughness={0.3} />
    </mesh>
  );
}

/** The bright paper needs a little less exposure than the studio default to keep its grain and the filings' contrast. */
function Exposure({ value }: { value: number }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const prev = gl.toneMappingExposure;
    gl.toneMappingExposure = value;
    return () => {
      gl.toneMappingExposure = prev;
    };
  }, [gl, value]);
  return null;
}

function MagnetRig({ frame, reducedMotion }: Pick<Lab3DProps, 'frame' | 'reducedMotion'>) {
  const m = useMaterials();
  const pair = useMemo(makePair, []);
  const filings = useMemo(makeFilings, []);
  const lines = useMemo(makeLineBuffers, []);
  const needleGeos = useMemo(makeNeedle, []);
  const filingGeo = useMemo(() => {
    const g = new CylinderGeometry(0.42, 0.5, 1, 4, 1, true);
    g.rotateZ(Math.PI / 2);
    return g;
  }, []);
  const filingMat = useMemo(() => new MeshStandardMaterial({ color: '#34363b', metalness: 0.75, roughness: 0.4, envMapIntensity: 1.3, side: DoubleSide }), []);
  const lineCore = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: lineVert,
        fragmentShader: lineFrag,
        uniforms: { uTime: { value: 0 }, uColor: { value: LINE_COLOR }, uHalo: { value: 0 }, uWiden: { value: 0 } },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );
  const lineHalo = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: lineVert,
        fragmentShader: lineFrag,
        uniforms: { uTime: { value: 0 }, uColor: { value: LINE_COLOR }, uHalo: { value: 1 }, uWiden: { value: 0.0019 } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      }),
    [],
  );

  const filingRef = useRef<InstancedMesh>(null);
  const moverRef = useRef<Group>(null);
  const needles = useRef<(Group | null)[]>([null, null]);
  const needleAng = useRef([0, 0]);
  const arrows = useRef<(Group | null)[]>([null, null]);
  const gapLine = useRef<Mesh>(null);
  const gapTickB = useRef<Mesh>(null);
  const gapLabelAnchor = useRef<Group>(null);
  const forceAnchor = useRef<Group>(null);
  const fieldAnchor = useRef<Group>(null);
  const gapText = useRef<HTMLDivElement>(null);
  const forceText = useRef<HTMLDivElement>(null);
  const fieldText = useRef<HTMLDivElement>(null);
  const st = useRef({ gap: -1, flip: 0, br: 0, laidGap: -1, laidFlip: -1, laidBr: -1, shownGap: '', shownForce: '', shownField: '', first: true });

  useEffect(() => {
    const mesh = filingRef.current;
    if (!mesh) return;
    const col = new Color();
    let s = 42;
    for (let i = 0; i < FILINGS; i++) {
      s = (s * 16807) % 2147483647;
      const k = 0.55 + ((s - 1) / 2147483646) * 0.6;
      mesh.setColorAt(i, col.setRGB(k, k, k * 1.02));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, []);

  useEffect(
    () => () => {
      for (const v of Object.values(m)) (v as { dispose?: () => void }).dispose?.();
      lines.geo.dispose();
      filingGeo.dispose();
      filingMat.dispose();
      lineCore.dispose();
      lineHalo.dispose();
      needleGeos[0].dispose();
      needleGeos[1].dispose();
    },
    [m, lines, filingGeo, filingMat, lineCore, lineHalo, needleGeos],
  );

  useFrame((_, dt) => {
    const f = frame();
    const s = st.current;
    const gapT = Math.min(0.2, Math.max(0.001, f.vars.gap ?? 0.03));
    const repel = (f.controls.repel ?? 0) >= 0.5;
    const br = f.controls.remanence ?? 1.2;
    const force = f.vars.force ?? 0;
    const fieldMid = f.vars.fieldMid ?? 0;
    const flipT = repel ? Math.PI : 0;
    if (s.first || reducedMotion) {
      s.gap = gapT;
      s.flip = flipT;
      s.first = false;
    } else {
      const k = 1 - Math.exp(-Math.min(dt, 0.1) * 7);
      s.gap += (gapT - s.gap) * k;
      s.flip += (flipT - s.flip) * (1 - Math.exp(-Math.min(dt, 0.1) * 5));
      if (Math.abs(gapT - s.gap) < 2e-6) s.gap = gapT;
      if (Math.abs(flipT - s.flip) < 1e-4) s.flip = flipT;
    }
    s.br = br;
    setPair(pair, s.gap, s.flip, br);

    if (Math.abs(s.gap - s.laidGap) > 1e-6 || Math.abs(s.flip - s.laidFlip) > 1e-5 || s.br !== s.laidBr) {
      if (filingRef.current) layFilings(filingRef.current, filings, pair);
      buildLines(lines, pair);
      s.laidGap = s.gap;
      s.laidFlip = s.flip;
      s.laidBr = s.br;
    }

    const mover = moverRef.current;
    if (mover) {
      mover.position.set(pair.bx, AXIS_Y, 0);
      mover.rotation.y = -s.flip;
      // A small hop while turning over, so the magnet clears the paper as it spins.
      mover.position.y = AXIS_Y + Math.sin(s.flip) * 0.006;
    }

    // Compass needles turn toward the local field (plus Earth's weak horizontal field toward -z).
    for (let i = 0; i < 2; i++) {
      const g = needles.current[i];
      const c = COMPASSES[i]!;
      if (!g) continue;
      fieldAt(pair, c[0], AXIS_Y, c[1], B);
      const target = Math.atan2(-(B.z - 2e-5), B.x);
      let cur = needleAng.current[i]!;
      let diff = target - cur;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      cur += reducedMotion ? diff : diff * (1 - Math.exp(-Math.min(dt, 0.1) * 6));
      needleAng.current[i] = cur;
      g.rotation.y = cur;
    }

    // Force arrows: log scale so 0.01 N and 3 N both read.
    const len = Math.min(0.02, (pair.bx - A_X) / 2 - 0.0095, Math.max(0.004, 0.007 + 0.0048 * Math.log10(Math.max(force, 1e-4) / 0.01)));
    const sign = repel ? -1 : 1;
    const ay = MAG_H + 0.009;
    for (let i = 0; i < 2; i++) {
      const g = arrows.current[i];
      if (!g) continue;
      const cx = i === 0 ? A_X : pair.bx;
      const dir = i === 0 ? sign : -sign;
      g.position.set(cx - dir * 0.004, ay, 0);
      g.scale.x = dir;
      const shaft = g.children[0]!;
      const head = g.children[1]!;
      shaft.scale.y = len;
      shaft.position.x = len / 2;
      head.position.x = len + 0.0025;
    }

    // Gap dimension printed on the paper in front of the magnets.
    const x0 = A_X + MAG_L / 2;
    const x1 = pair.bx - (MAG_L / 2) * Math.abs(pair.bdx) - (MAG_W / 2) * Math.abs(pair.bdz);
    const gw = Math.max(0.0002, x1 - x0);
    if (gapLine.current) {
      gapLine.current.scale.x = gw;
      gapLine.current.position.x = x0 + gw / 2;
    }
    if (gapTickB.current) gapTickB.current.position.x = x0 + gw;
    if (gapLabelAnchor.current) gapLabelAnchor.current.position.x = x0 + gw / 2;
    if (forceAnchor.current) forceAnchor.current.position.x = (A_X + pair.bx) / 2;
    if (fieldAnchor.current) fieldAnchor.current.position.x = x0 + gw / 2;

    const g1 = `${(gapT * 1000).toFixed(1)} mm`;
    if (g1 !== s.shownGap && gapText.current) {
      gapText.current.textContent = g1;
      s.shownGap = g1;
    }
    const f1 = `${repel ? 'Repel' : 'Attract'} ${fmtForce(force)} N`;
    if (f1 !== s.shownForce && forceText.current) {
      forceText.current.textContent = f1;
      s.shownForce = f1;
    }
    const b1 = `B midpoint ${fieldMid < 10 ? fieldMid.toFixed(2) : fieldMid.toFixed(1)} mT`;
    if (b1 !== s.shownField && fieldText.current) {
      fieldText.current.textContent = b1;
      s.shownField = b1;
    }

    const t = reducedMotion ? 0 : f.t;
    lineCore.uniforms.uTime!.value = t;
    lineHalo.uniforms.uTime!.value = t;
  });

  const dimZ = MAG_W / 2 + 0.008;
  return (
    <group>
      {/* Paper */}
      <mesh position={[0, PAPER_Y / 2, 0]} material={m.paper} receiveShadow>
        <boxGeometry args={[PAPER_W, PAPER_Y, PAPER_D]} />
      </mesh>

      {/* Iron filings */}
      <instancedMesh ref={filingRef} args={[filingGeo, filingMat, FILINGS]} receiveShadow frustumCulled={false} />

      {/* Field lines: a bright core with a soft halo */}
      <mesh geometry={lines.geo} material={lineHalo} renderOrder={2} frustumCulled={false} />
      <mesh geometry={lines.geo} material={lineCore} renderOrder={3} frustumCulled={false} />

      {/* Magnets */}
      <group position={[A_X, AXIS_Y, 0]}>
        <BarMagnet m={m} />
      </group>
      <group ref={moverRef}>
        <BarMagnet m={m} />
      </group>

      {/* Compasses */}
      {COMPASSES.map((c, i) => (
        <Compass key={i} m={m} position={c} geos={needleGeos} needleRef={(g) => (needles.current[i] = g)} />
      ))}

      {/* Force arrows */}
      <Arrow m={m} arrowRef={(g) => (arrows.current[0] = g)} />
      <Arrow m={m} arrowRef={(g) => (arrows.current[1] = g)} />

      {/* Gap dimension */}
      <mesh position={[A_X + MAG_L / 2, PAPER_Y + 0.00005, dimZ]} material={m.ink}>
        <boxGeometry args={[0.0003, 0.0001, 0.005]} />
      </mesh>
      <mesh ref={gapTickB} position={[0, PAPER_Y + 0.00005, dimZ]} material={m.ink}>
        <boxGeometry args={[0.0003, 0.0001, 0.005]} />
      </mesh>
      <mesh ref={gapLine} position={[0, PAPER_Y + 0.00005, dimZ]} material={m.ink}>
        <boxGeometry args={[1, 0.0001, 0.00025]} />
      </mesh>
      <group ref={gapLabelAnchor} position={[0, PAPER_Y, dimZ + 0.009]}>
        <Html center zIndexRange={[20, 0]}>
          <div ref={gapText} style={labelStyle} />
        </Html>
      </group>
      <group ref={forceAnchor} position={[0, MAG_H + 0.026, 0]}>
        <Html center zIndexRange={[20, 0]}>
          <div ref={forceText} style={{ ...labelStyle, color: '#8a4b00' }} />
        </Html>
      </group>
      <group ref={fieldAnchor} position={[0, PAPER_Y, dimZ + 0.024]}>
        <Html center zIndexRange={[20, 0]}>
          <div ref={fieldText} style={{ ...labelStyle, color: '#0b5394' }} />
        </Html>
      </group>
    </group>
  );
}

export default function MagnetScene({ frame, reducedMotion }: Lab3DProps) {
  return (
    <Stage camera={[-0.005, 0.236, 0.442]} target={[-0.005, 0.004, 0]} fov={19} bloom={0.12} background="#d6d1c8" reducedMotion={reducedMotion}>
      <Studio color="#d6d1c8" />
      <RimLight />
      <Worktop />
      <directionalLight position={[-0.8, 0.6, -0.9]} intensity={0.55} color="#dfe8ff" />
      <Exposure value={0.55} />
      <MagnetRig frame={frame} reducedMotion={reducedMotion} />
    </Stage>
  );
}
