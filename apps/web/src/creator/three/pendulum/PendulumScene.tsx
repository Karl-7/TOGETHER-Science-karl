/**
 * A school-lab pendulum on the bench, in real metres: a cast-iron retort stand, a boss-head clamp holding a steel
 * arm, a braided cord and a polished brass bob swinging in front of an acrylic protractor. The length follows the
 * lab's L variable and the swing uses the lab's own period, so the 3D view always agrees with the readouts.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls, RoundedBox } from '@react-three/drei';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  CanvasTexture,
  ExtrudeGeometry,
  InstancedBufferAttribute,
  Object3D,
  Shape,
  SRGBColorSpace,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
  type MeshBasicMaterial,
  type MeshPhysicalMaterial,
  type PerspectiveCamera,
  type SpotLight,
} from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { Bench, RimLight, Stage, Studio } from '../Stage';
import type { Lab3DProps, LabFrame } from '../types';
import { benchTextures, braidTexture, castIronTextures, knurlTexture, protractorTexture } from './textures';

const BOB_R = 0.03;
const HOOK = 0.012;
/** Gap between the bottom of the bob and the top of the cast-iron base. */
const CLEAR = 0.035;
const BASE_TOP = 0.028;
const ROD_X = -0.155;
const ROD_Z = -0.032;
const ROD_H = 1.74;
const BASE_W = 0.34;
const BASE_D = 0.2;
const BASE_X = ROD_X + 0.13;
const PROT_R = 0.11;
const TRAIL = 22;
const FOV = 27;
/** Three-quarter view from the front right, a little below the pivot and looking slightly up. */
const VIEW_DIR = new Vector3(0.5, -0.09, 1).normalize();

const pivotHeight = (L: number) => L + BOB_R + BASE_TOP + CLEAR;

function readLab(f: LabFrame) {
  const g = f.controls.g ?? 9.8;
  const vL = f.vars.L;
  const vT = f.vars.period;
  const L = vL !== undefined && Number.isFinite(vL) ? vL : 0.8;
  const T = vT !== undefined && Number.isFinite(vT) && vT > 0 ? vT : 2 * Math.PI * Math.sqrt(L / g);
  const amp = ((f.controls.amplitude ?? 20) * Math.PI) / 180;
  return { L, T, amp };
}

const labelStyle: React.CSSProperties = {
  font: '500 11px/1 "Inter Variable", Inter, system-ui, sans-serif',
  fontVariantNumeric: 'tabular-nums',
  color: '#2a3038',
  background: 'rgba(255,255,255,0.72)',
  padding: '4px 6px',
  borderRadius: 4,
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
  userSelect: 'none',
};

function WornBench() {
  const ref = useRef<Group>(null);
  const t = useMemo(benchTextures, []);
  useLayoutEffect(() => {
    ref.current?.traverse((o) => {
      const m = (o as Mesh).material as MeshPhysicalMaterial | undefined;
      if (!m || !('clearcoat' in m)) return;
      m.map = t.map;
      m.roughnessMap = t.roughnessMap;
      m.roughness = 1;
      m.bumpMap = t.bumpMap;
      m.bumpScale = 0.05;
      m.needsUpdate = true;
    });
  }, [t]);
  return (
    <group ref={ref}>
      <Bench />
    </group>
  );
}

function useCastIron() {
  return useMemo(castIronTextures, []);
}

function IronMaterial() {
  const iron = useCastIron();
  return <meshStandardMaterial color="#2a2d32" metalness={0.65} roughness={0.85} map={iron.map} normalMap={iron.normalMap} roughnessMap={iron.roughnessMap} />;
}

/** The heavy base and the vertical rod: static. */
function StandBase() {
  const baseGeo = useMemo(() => {
    const w = BASE_W;
    const d = BASE_D;
    const r = 0.03;
    const s = new Shape();
    s.moveTo(-w / 2 + r, -d / 2);
    s.lineTo(w / 2 - r, -d / 2);
    s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
    s.lineTo(w / 2, d / 2 - r);
    s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
    s.lineTo(-w / 2 + r, d / 2);
    s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
    s.lineTo(-w / 2, -d / 2 + r);
    s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
    const g = new ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 4, curveSegments: 12 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0.006, 0);
    // Box-project the UVs so the cast texture keeps its scale on the top and around the bevelled sides.
    const pos = g.attributes.position!;
    const nrm = g.attributes.normal!;
    const uv = g.attributes.uv!;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (Math.abs(nrm.getY(i)) > 0.6) uv.setXY(i, x, z);
      else uv.setXY(i, Math.abs(nrm.getX(i)) > Math.abs(nrm.getZ(i)) ? z : x, y);
    }
    uv.needsUpdate = true;
    return g;
  }, []);
  return (
    <group>
      <mesh geometry={baseGeo} position={[BASE_X, 0, ROD_Z]} castShadow receiveShadow>
        <IronMaterial />
      </mesh>
      {/* Cast boss where the rod screws into the base. */}
      <mesh position={[ROD_X, 0.04, ROD_Z]} castShadow receiveShadow>
        <cylinderGeometry args={[0.017, 0.022, 0.026, 40]} />
        <IronMaterial />
      </mesh>
      <mesh position={[ROD_X, ROD_H / 2, ROD_Z]} castShadow>
        <cylinderGeometry args={[0.0063, 0.0063, ROD_H, 32]} />
        <meshPhysicalMaterial color="#d4d7dc" metalness={1} roughness={0.14} clearcoat={0.4} />
      </mesh>
      {(
        [
          [-0.14, -0.075],
          [0.14, -0.075],
          [-0.14, 0.075],
          [0.14, 0.075],
        ] as const
      ).map(([x, z], i) => (
        <mesh key={i} position={[BASE_X + x, 0.002, ROD_Z + z]}>
          <cylinderGeometry args={[0.009, 0.009, 0.004, 16]} />
          <meshStandardMaterial color="#141414" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function KnurledScrew({ position, rotation }: { position: [number, number, number]; rotation: [number, number, number] }) {
  const knurl = useMemo(knurlTexture, []);
  return (
    <group position={position} rotation={rotation}>
      <mesh position={[0, 0.006, 0]} castShadow>
        <cylinderGeometry args={[0.0035, 0.0035, 0.012, 16]} />
        <meshStandardMaterial color="#b9bcc1" metalness={1} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.019, 0]} castShadow>
        <cylinderGeometry args={[0.011, 0.011, 0.014, 48, 1]} />
        <meshStandardMaterial color="#c4c7cc" metalness={1} roughness={0.32} bumpMap={knurl} bumpScale={2.5} />
      </mesh>
      <mesh position={[0, 0.0265, 0]}>
        <cylinderGeometry args={[0.0095, 0.011, 0.0012, 48]} />
        <meshStandardMaterial color="#d8dbe0" metalness={1} roughness={0.15} />
      </mesh>
    </group>
  );
}

/** Boss head on the rod, a short steel arm out to the pivot block, and the protractor: rides with the pivot height. */
function Clamp() {
  const prot = useMemo(protractorTexture, []);
  const acrylicGeo = useMemo(() => {
    const s = new Shape();
    s.moveTo(-PROT_R, 0);
    s.absarc(0, 0, PROT_R, Math.PI, 2 * Math.PI, false);
    s.lineTo(-PROT_R, 0);
    return new ExtrudeGeometry(s, { depth: 0.003, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 2, curveSegments: 96 });
  }, []);
  const armStart = ROD_X + 0.01;
  const armLen = -armStart + 0.006;
  return (
    <group>
      <RoundedBox args={[0.05, 0.038, 0.05]} radius={0.004} smoothness={3} position={[ROD_X + 0.008, 0.012, ROD_Z + 0.012]} castShadow receiveShadow>
        <IronMaterial />
      </RoundedBox>
      <KnurledScrew position={[ROD_X, 0.012, ROD_Z + 0.037]} rotation={[Math.PI / 2, 0, 0]} />
      <KnurledScrew position={[ROD_X + 0.02, 0.031, 0]} rotation={[0, 0, 0]} />
      {/* Steel arm from the boss head out to the pivot. */}
      <mesh position={[armStart + armLen / 2, 0.012, 0]} rotation-z={Math.PI / 2} castShadow>
        <cylinderGeometry args={[0.005, 0.005, armLen, 28]} />
        <meshPhysicalMaterial color="#d4d7dc" metalness={1} roughness={0.14} clearcoat={0.4} />
      </mesh>
      {/* Pivot block on the end of the arm; the cord is clamped in its slot. */}
      <RoundedBox args={[0.02, 0.022, 0.018]} radius={0.003} smoothness={3} position={[0, 0.011, 0]} castShadow>
        <meshStandardMaterial color="#9a9da3" metalness={1} roughness={0.28} />
      </RoundedBox>
      <mesh position={[0, 0.0005, 0]}>
        <cylinderGeometry args={[0.0028, 0.0028, 0.002, 20]} />
        <meshStandardMaterial color="#2a2a2a" roughness={0.6} />
      </mesh>
      {/* Acrylic protractor hanging behind the cord. */}
      <group position={[0, -0.002, -0.014]}>
        <mesh geometry={acrylicGeo} renderOrder={1}>
          <meshPhysicalMaterial color="#eef7fa" transparent opacity={0.2} roughness={0.04} metalness={0} clearcoat={1} clearcoatRoughness={0.05} depthWrite={false} envMapIntensity={1.4} />
        </mesh>
        <mesh position={[0, 0, 0.0038]} renderOrder={2}>
          <circleGeometry args={[PROT_R, 128, Math.PI, Math.PI]} />
          <meshStandardMaterial map={prot} transparent depthWrite={false} roughness={0.5} metalness={0} />
        </mesh>
      </group>
    </group>
  );
}

function Bob() {
  return (
    <group>
      <mesh castShadow>
        <sphereGeometry args={[BOB_R, 96, 64]} />
        <meshPhysicalMaterial color="#e6bb68" metalness={1} roughness={0.2} clearcoat={0.6} clearcoatRoughness={0.06} envMapIntensity={1.3} />
      </mesh>
      {/* Threaded neck and the hook eye the cord ties to. */}
      <mesh position={[0, BOB_R + 0.002, 0]} castShadow>
        <cylinderGeometry args={[0.0045, 0.0056, 0.006, 24]} />
        <meshStandardMaterial color="#c99a50" metalness={1} roughness={0.28} />
      </mesh>
      <mesh position={[0, BOB_R + HOOK * 0.62, 0]} rotation-y={Math.PI / 2} castShadow>
        <torusGeometry args={[0.0042, 0.0011, 12, 32]} />
        <meshStandardMaterial color="#d6dade" metalness={1} roughness={0.2} />
      </mesh>
    </group>
  );
}

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.35, 'rgba(0,0,0,0.75)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function Pendulum({ frame, reducedMotion, maxAmp }: { frame: Lab3DProps['frame']; reducedMotion: boolean; maxAmp: number }) {
  const clamp = useRef<Group>(null);
  const swing = useRef<Group>(null);
  const cord = useRef<Mesh>(null);
  const bob = useRef<Group>(null);
  const blob = useRef<Mesh>(null);
  const lLabelAnchor = useRef<Group>(null);
  const lText = useRef<HTMLSpanElement>(null);
  const tText = useRef<HTMLSpanElement>(null);
  const trail = useRef<InstancedMesh>(null);
  const controls = useRef<OrbitControlsImpl>(null);
  const pool = useRef<SpotLight>(null);
  const poolTarget = useRef<Object3D>(null);
  useLayoutEffect(() => {
    if (pool.current && poolTarget.current) pool.current.target = poolTarget.current;
  }, []);
  const braid = useMemo(() => braidTexture(), []);
  const blobTex = useMemo(blobTexture, []);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const prev = gl.toneMappingExposure;
    gl.toneMappingExposure = 0.9;
    return () => {
      gl.toneMappingExposure = prev;
    };
  }, [gl]);

  const st = useMemo(
    () => ({
      L: -1,
      fitL: -1,
      lStr: '',
      tStr: '',
      dummy: new Object3D(),
      target: new Vector3(),
      prevTarget: new Vector3(),
      offset: new Vector3(),
    }),
    [],
  );

  const fadeAttr = useMemo(() => new InstancedBufferAttribute(new Float32Array(TRAIL), 1), []);

  const fit = (L: number, out: Vector3) => {
    // From just above the pivot block to just below the bob's lowest point, filling about 85% of the height.
    const top = pivotHeight(L) + 0.035;
    const bottom = BASE_TOP + CLEAR - 0.02;
    out.set(0, (top + bottom) / 2, 0);
    const halfH = (top - bottom) / 2 / 0.85;
    const halfW = Math.max(L * Math.sin(maxAmp) + BOB_R, 0.14) * 1.05;
    const tanV = Math.tan(((camera.fov ?? FOV) * Math.PI) / 360);
    const aspect = size.width / Math.max(1, size.height);
    return Math.max(halfH / tanV, halfW / (tanV * aspect));
  };

  useFrame((_s, dt) => {
    const f = frame();
    const { L: Lt, T, amp } = readLab(f);
    if (st.L < 0 || reducedMotion) st.L = Lt;
    else st.L += (Lt - st.L) * (1 - Math.exp(-Math.min(dt, 0.1) * 5));
    const L = st.L;
    const theta = reducedMotion ? amp : amp * Math.cos((2 * Math.PI * f.t) / T);
    const py = pivotHeight(L);

    if (clamp.current) clamp.current.position.y = py;
    if (poolTarget.current) poolTarget.current.position.set(0.05, py - L * 0.45, -1.54);
    if (swing.current) swing.current.rotation.z = theta;
    const cordLen = L - BOB_R - HOOK * 0.62 - 0.004;
    if (cord.current) {
      // Keep the cord about two pixels wide at any zoom, never thinner than the real 1.2 mm cord.
      const r = Math.max(1, (camera.position.distanceTo(controls.current?.target ?? st.target) * 0.00062) / 0.0012);
      cord.current.scale.set(r, cordLen, r);
      cord.current.position.y = -cordLen / 2;
      braid.repeat.set(1, cordLen * 120);
    }
    if (bob.current) bob.current.position.y = -L;
    if (lLabelAnchor.current) lLabelAnchor.current.position.y = -L * 0.5;

    // Soft contact shadow under the bob: darker and tighter the closer it is to the surface below.
    if (blob.current) {
      const bx = L * Math.sin(theta);
      const by = py - L * Math.cos(theta) - BOB_R;
      const overBase = Math.abs(bx - BASE_X) < BASE_W / 2 && Math.abs(ROD_Z) < BASE_D / 2;
      const floor = overBase ? BASE_TOP + 0.0008 : 0.0008;
      const h = Math.max(0, by - floor);
      blob.current.position.set(bx, floor, 0);
      const s = BOB_R * (2.2 + h * 14);
      blob.current.scale.set(s, s, 1);
      (blob.current.material as MeshBasicMaterial).opacity = Math.max(0, 0.55 - h * 5);
    }

    const lStr = `L = ${Lt.toFixed(2)} m`;
    if (lStr !== st.lStr && lText.current) lText.current.textContent = st.lStr = lStr;
    const tStr = `T = ${T.toFixed(2)} s`;
    if (tStr !== st.tStr && tText.current) tText.current.textContent = st.tStr = tStr;

    // Ghost trail: where the bob was over the last tenth of a period, fading with age.
    const tm = trail.current;
    if (tm) {
      tm.visible = !reducedMotion;
      if (!reducedMotion) {
        const span = T * 0.11;
        for (let k = 0; k < TRAIL; k++) {
          const age = (k + 1) / TRAIL;
          const th = amp * Math.cos((2 * Math.PI * (f.t - age * span)) / T);
          st.dummy.position.set(L * Math.sin(th), -L * Math.cos(th), 0);
          st.dummy.scale.setScalar(0.94 - age * 0.22);
          st.dummy.updateMatrix();
          tm.setMatrixAt(k, st.dummy.matrix);
          fadeAttr.setX(k, (1 - age) * (1 - age) * 0.38);
        }
        tm.instanceMatrix.needsUpdate = true;
        fadeAttr.needsUpdate = true;
      }
    }

    // Camera auto-fit: follow the pendulum's height while keeping the person's orbit angle and zoom.
    const ctl = controls.current;
    if (st.fitL < 0) {
      const d = fit(L, st.target);
      camera.position.copy(st.target).addScaledVector(VIEW_DIR, d);
      if (ctl) ctl.target.copy(st.target);
      camera.lookAt(st.target);
      st.fitL = L;
    } else if (Math.abs(L - st.fitL) > 1e-5) {
      const d0 = fit(st.fitL, st.prevTarget);
      const d1 = fit(L, st.target);
      const center = ctl ? ctl.target : st.prevTarget;
      st.offset.copy(camera.position).sub(center).multiplyScalar(d1 / d0);
      if (ctl) ctl.target.add(st.target).sub(st.prevTarget);
      camera.position.copy(ctl ? ctl.target : st.target).add(st.offset);
      if (!ctl) camera.lookAt(st.target);
      st.fitL = L;
    }
  });

  const trailMat = useRef<MeshBasicMaterial>(null);
  useLayoutEffect(() => {
    const m = trailMat.current;
    if (!m) return;
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a *= vFade;');
    };
    m.needsUpdate = true;
  }, []);

  return (
    <>
      {/* Soft pool of light on the backdrop behind the pendulum, for depth. */}
      <object3D ref={poolTarget} />
      <spotLight ref={pool} position={[0.9, 2.6, 1.6]} angle={0.3} penumbra={1} decay={0} intensity={1.1} color="#fff3e2" />
      <OrbitControls
        ref={controls}
        makeDefault
        enablePan={false}
        minDistance={0.35}
        maxDistance={7}
        minPolarAngle={0.25}
        maxPolarAngle={Math.PI / 2 + 0.3}
        enableDamping={!reducedMotion}
      />
      <mesh ref={blob} rotation-x={-Math.PI / 2} renderOrder={1}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={blobTex} transparent depthWrite={false} opacity={0.5} />
      </mesh>
      <group ref={clamp}>
        <Clamp />
        <instancedMesh ref={trail} args={[undefined, undefined, TRAIL]} frustumCulled={false} renderOrder={3}>
          <sphereGeometry args={[BOB_R, 24, 16]}>
            <primitive attach="attributes-aFade" object={fadeAttr} />
          </sphereGeometry>
          <meshBasicMaterial ref={trailMat} color="#f0c27c" transparent depthWrite={false} />
        </instancedMesh>
        <group ref={swing}>
          <mesh ref={cord} castShadow>
            <cylinderGeometry args={[0.0012, 0.0012, 1, 12, 1]} />
            <meshPhysicalMaterial color="#f1ebdd" roughness={0.55} sheen={1} sheenRoughness={0.35} sheenColor="#ffffff" map={braid} bumpMap={braid} bumpScale={0.6} />
          </mesh>
          <group ref={bob}>
            <Bob />
          </group>
          <group ref={lLabelAnchor} position={[0.01, -0.5, 0]}>
            <Html zIndexRange={[20, 0]} style={{ transform: 'translate(16px, -50%)' }}>
              <span ref={lText} style={labelStyle} />
            </Html>
          </group>
        </group>
        <group position={[PROT_R + 0.01, -0.01, 0]}>
          <Html zIndexRange={[20, 0]} style={{ transform: 'translate(8px, -50%)' }}>
            <span ref={tText} style={labelStyle} />
          </Html>
        </group>
      </group>
    </>
  );
}

export default function PendulumScene({ spec, frame, reducedMotion }: Lab3DProps) {
  const ampCtl = spec.controls?.find((c) => c.id === 'amplitude');
  const maxAmp = ((ampCtl?.max ?? 40) * Math.PI) / 180;
  return (
    <Stage orbit={false} fov={FOV} bloom={0.3} reducedMotion={reducedMotion} background="#8e8880" camera={[-0.9, 0.8, 3.4]} target={[0, 0.7, 0]}>
      <Studio color="#8e8880" width={14} />
      <RimLight />
      <WornBench />
      <StandBase />
      <Pendulum frame={frame} reducedMotion={reducedMotion} maxAmp={maxAmp} />
    </Stage>
  );
}
