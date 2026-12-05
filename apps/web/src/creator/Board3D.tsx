// The plan's board in 3D: every module from the plan in its port, and what the children's hands do with the input
// modules. Loaded lazily; the flat BoardDiagram stands in while it loads and wherever WebGL is missing.
// Module shapes are atech.dev's published STLs (scripts/atech-models.mjs); a module without one is a see-through
// block with its name, so nothing pretends to be a part it is not. The board is drawn from the SDK layout.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls, RoundedBox, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoardDef, PortsResult } from '@together/labgen/plan';
import modelsUrl from './assets/atech-modules.glb?url';
import { boardShape, handAction, moduleColour, modulePoses, type BoardShape, type HandAction, type Pose } from './boardPose';

const DEG = Math.PI / 180;
const PCB_T = 1.6;
/** Camera elevation above the board. */
const ELEV = 55 * DEG;
/** Room above the board the view keeps for tall modules and the hands. */
const HEADROOM = 70;
/** Height the camera looks at: a third of the way up the headroom, so the hands stay in view. */
const AIM = HEADROOM / 3;
const SKIN = '#e2ae8a';

export interface Board3DProps {
  board: BoardDef;
  ports: PortsResult;
  /** Label of a pose: its ports and, when focused, the module's name and purpose. */
  describe: (pose: Pose) => { ports: string; name: string; purpose: string };
  /** The module id the teacher points at, here or in the lists beside. */
  focus: string | null;
  onFocus: (module: string | null) => void;
  /** Act out the hands; false shows them still. */
  playing: boolean;
  label: string;
}

/** Width over height of the view, from how the board looks at the camera's elevation. */
export function viewAspect(shape: BoardShape): number {
  const a = shape.length / (shape.width * Math.sin(ELEV) + HEADROOM * Math.cos(ELEV));
  return Math.min(Math.max(a, 1), 1.8);
}

export default function Board3D({ board, ports, describe, focus, onFocus, playing, label }: Board3DProps) {
  const shape = useMemo(() => boardShape(board), [board]);
  const poses = useMemo(() => modulePoses(board, ports), [board, ports]);
  // The page's accent (theme-aware), read where the canvas sits.
  const box = useRef<HTMLDivElement>(null);
  const [accent, setAccent] = useState('#1d5fe0');
  useEffect(() => {
    const v = box.current && getComputedStyle(box.current).getPropertyValue('--cr-accent').trim();
    if (v) setAccent(v);
  }, []);
  return (
    <div ref={box} className="pv3" role="img" aria-label={label} style={{ aspectRatio: String(viewAspect(shape)) }}>
      <Canvas shadows dpr={[1, 1.75]} frameloop={playing ? 'always' : 'demand'} camera={{ fov: 30, near: 5, far: 4000 }} onPointerMissed={() => onFocus(null)}>
        <Env />
        <Fit shape={shape} />
        <hemisphereLight args={['#ffffff', '#b8b4aa', 0.35]} />
        <directionalLight
          position={[-shape.length * 0.6, 260, shape.width * 1.4]}
          intensity={1.3}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-shape.length}
          shadow-camera-right={shape.length}
          shadow-camera-top={shape.length}
          shadow-camera-bottom={-shape.length}
        />
        <mesh rotation-x={-Math.PI / 2} position-y={-0.01} receiveShadow>
          <planeGeometry args={[shape.length * 4, shape.length * 4]} />
          <shadowMaterial opacity={0.18} />
        </mesh>
        <Board board={board} shape={shape} poses={poses} describe={describe} focus={focus} onFocus={onFocus} playing={playing} accent={accent} />
        <OrbitControls makeDefault enablePan={false} enableZoom={false} minPolarAngle={10 * DEG} maxPolarAngle={80 * DEG} target={[0, AIM, 0]} />
      </Canvas>
    </div>
  );
}

function Env() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const tex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = tex;
    scene.environmentIntensity = 0.45;
    return () => {
      scene.environment = null;
      tex.dispose();
      pm.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** Puts the camera where the whole board and the room above it fit the view, whatever its aspect. */
function Fit({ shape }: { shape: BoardShape }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const controls = useThree((s) => s.controls) as unknown as { update(): void } | null;
  useEffect(() => {
    // Half the board's length across the view; its depth and the headroom foreshortened up the view; a third spare
    // for the near edge, which perspective draws larger.
    const vfov = camera.fov * DEG;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const across = shape.length / 2 / Math.tan(hfov / 2);
    const up = (shape.width * Math.sin(ELEV) + HEADROOM * Math.cos(ELEV)) / 2 / Math.tan(vfov / 2);
    const d = 1.35 * Math.max(across, up);
    camera.position.set(0, AIM + d * Math.sin(ELEV), d * Math.cos(ELEV));
    camera.lookAt(0, AIM, 0);
    camera.updateProjectionMatrix();
    controls?.update();
  }, [camera, aspect, controls, shape]);
  return null;
}

/** The STLs, as geometries keyed by module id, moved out of their quantized space, with creased normals. */
function useModuleShapes(): Map<string, { geo: THREE.BufferGeometry; top: number; peak: THREE.Vector3 }> {
  const { scene } = useGLTF(modelsUrl);
  return useMemo(() => {
    const out = new Map<string, { geo: THREE.BufferGeometry; top: number; peak: THREE.Vector3 }>();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.geometry.attributes.position!;
      const arr = new Float32Array(src.count * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < src.count; i++) v.fromBufferAttribute(src, i).applyMatrix4(mesh.matrixWorld).toArray(arr, i * 3);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      if (mesh.geometry.index) g.setIndex(mesh.geometry.index.clone());
      g.computeBoundingBox();
      const box = g.boundingBox!;
      // The highest tenth of the module (a knob's shaft, a button's cap) is where a hand goes.
      const cut = box.max.y - (box.max.y - box.min.y) / 10;
      const peak = new THREE.Vector3();
      let n = 0;
      for (let i = 0; i < src.count; i++) {
        if (arr[i * 3 + 1]! < cut) continue;
        peak.x += arr[i * 3]!;
        peak.z += arr[i * 3 + 2]!;
        n++;
      }
      peak.set(peak.x / n, box.max.y, peak.z / n);
      const name = mesh.name || mesh.parent?.name || '';
      out.set(name, { geo: toCreasedNormals(g, 30 * DEG), top: box.max.y, peak });
    });
    return out;
  }, [scene]);
}

function pcbTexture(board: BoardDef, shape: BoardShape): THREE.CanvasTexture {
  const s = 8;
  const c = document.createElement('canvas');
  c.width = Math.round(shape.length * s);
  c.height = Math.round(shape.width * s);
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3f2ee';
  g.beginPath();
  g.roundRect(0, 0, c.width, c.height, 4 * s);
  g.fill();
  const X = (x: number) => (x + shape.length / 2) * s;
  const Z = (z: number) => (z + shape.width / 2) * s;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [label, { x, z }] of shape.cells) {
    if (board.reserved.some((r) => r.label === label)) {
      g.fillStyle = '#7a7d84';
      g.font = `500 ${3.2 * s}px Inter, system-ui, sans-serif`;
      g.fillText(label, X(x), Z(z));
      continue;
    }
    g.fillStyle = '#2b2d31';
    g.beginPath();
    g.roundRect(X(x - 8), Z(z - 6), 16 * s, 12 * s, 1.2 * s);
    g.fill();
    g.fillStyle = '#f3f2ee';
    g.font = `600 ${5 * s}px Inter, system-ui, sans-serif`;
    g.fillText(label, X(x), Z(z));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

interface BoardProps {
  board: BoardDef;
  shape: BoardShape;
  poses: Pose[];
  describe: Board3DProps['describe'];
  focus: string | null;
  onFocus: (key: string | null) => void;
  playing: boolean;
  accent: string;
}

function Board({ board, shape, poses, describe, focus, onFocus, playing, accent }: BoardProps) {
  const shapes = useModuleShapes();
  const tex = useMemo(() => pcbTexture(board, shape), [board, shape]);
  useEffect(() => () => tex.dispose(), [tex]);
  const root = useRef<THREE.Group>(null);
  const tilts = poses.some((p) => handAction(p.module) === 'tilt');
  useFrame(({ clock }) => {
    if (!root.current) return;
    // A tilt sensor on the board: the children tip the whole board.
    root.current.rotation.z = tilts ? (playing ? 0.12 * Math.sin(clock.elapsedTime * 1.1) : 0.1) : 0;
  });
  return (
    <group ref={root}>
      <RoundedBox args={[shape.length + 0.6, PCB_T, shape.width + 0.6]} radius={0.7} smoothness={3} position-y={PCB_T / 2} castShadow receiveShadow>
        <meshStandardMaterial color="#111214" roughness={0.5} />
      </RoundedBox>
      <mesh rotation-x={-Math.PI / 2} position-y={PCB_T + 0.02} receiveShadow>
        <planeGeometry args={[shape.length, shape.width]} />
        <meshStandardMaterial map={tex} roughness={0.45} alphaTest={0.5} />
      </mesh>
      {poses.map((p) => (
        <Module key={p.key} pose={p} model={shapes.get(p.module)} text={describe(p)} focused={focus === p.module} onFocus={onFocus} playing={playing} accent={accent} />
      ))}
    </group>
  );
}

interface ModuleProps {
  pose: Pose;
  model?: { geo: THREE.BufferGeometry; top: number; peak: THREE.Vector3 };
  text: { ports: string; name: string; purpose: string };
  focused: boolean;
  onFocus: (key: string | null) => void;
  playing: boolean;
  accent: string;
}

/** Height a module falls from when the plan adds it, so the teacher sees what changed. */
const DROP = 40;

function Module({ pose, model, text, focused, onFocus, playing, accent }: ModuleProps) {
  const lift = useRef<THREE.Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const fall = useRef(playing ? DROP : 0);
  useFrame((_, dt) => {
    if (!lift.current || fall.current === 0) return;
    fall.current = fall.current < 0.05 ? 0 : fall.current * Math.exp(-dt * 9);
    lift.current.position.y = PCB_T + fall.current;
    invalidate();
  });
  const top = model?.top ?? 7;
  const peak = model?.peak ?? new THREE.Vector3(0, top, 0);
  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onFocus(pose.module);
  };
  const action = handAction(pose.module);
  return (
    <group position={[pose.x, 0, pose.z]}>
      <group ref={lift} position-y={PCB_T + fall.current} rotation-y={pose.ry}>
        <group
          onPointerOver={over}
          onPointerOut={() => onFocus(null)}
          onClick={(e) => {
            e.stopPropagation();
            onFocus(focused ? null : pose.module);
          }}
        >
          {model ? (
            <mesh geometry={model.geo} castShadow receiveShadow>
              <meshStandardMaterial color={moduleColour(pose.module)} roughness={0.5} metalness={0.05} emissive="#ffffff" emissiveIntensity={focused ? 0.28 : 0} />
            </mesh>
          ) : (
            <RoundedBox args={[pose.size[0], 7, pose.size[1]]} radius={1.5} smoothness={3} position-y={3.5}>
              <meshStandardMaterial color={moduleColour(pose.module)} transparent opacity={0.4} emissive="#ffffff" emissiveIntensity={focused ? 0.28 : 0} depthWrite={false} />
            </RoundedBox>
          )}
        </group>
        {action && <HandCue action={action} pose={pose} peak={peak} playing={playing} accent={accent} />}
      </group>
      <Html position={[0, top + PCB_T + 5, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
        <div className={`pv3-tag${focused ? ' is-focus' : ''}${model ? '' : ' is-ghost'}`}>
          <span className="pv3-tag__ports">{text.ports}</span>
          {(focused || !model) && <span className="pv3-tag__name">{text.name}</span>}
          {focused && text.purpose && <span className="pv3-tag__purpose">{text.purpose}</span>}
        </div>
      </Html>
    </group>
  );
}

interface CueProps {
  action: HandAction;
  pose: Pose;
  peak: THREE.Vector3;
  playing: boolean;
  accent: string;
}

/** What the children do, acted out over the module (in its own turned frame; y up). */
function HandCue({ action, pose, peak, playing, accent }: CueProps) {
  switch (action) {
    case 'near':
      return <HandOver peak={peak} playing={playing} accent={accent} />;
    case 'sound':
      return <Rings peak={peak} playing={playing} accent={accent} />;
    case 'turn':
      return <TurnArrow peak={peak} playing={playing} accent={accent} />;
    case 'press':
      return <PressArrow peak={peak} playing={playing} accent={accent} />;
    case 'other':
      return <Pulse pose={pose} playing={playing} accent={accent} />;
    case 'tilt':
      return null; // the board itself tips
  }
}

/** A hand that comes closer to the sensor and moves away, with the sensor's beam up to it. */
function HandOver({ peak, playing, accent }: { peak: THREE.Vector3; playing: boolean; accent: string }) {
  const hand = useRef<THREE.Group>(null);
  const beam = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const h = peak.y + (playing ? 32 + 14 * Math.sin(clock.elapsedTime * 1.5) : 32);
    hand.current?.position.setY(h);
    if (beam.current) {
      beam.current.scale.y = h - peak.y - 3;
      beam.current.position.y = peak.y + (h - peak.y - 3) / 2;
    }
  });
  const skin = <meshStandardMaterial color={SKIN} roughness={0.7} />;
  return (
    <group position={[peak.x, 0, peak.z]}>
      <mesh ref={beam}>
        <cylinderGeometry args={[0.5, 0.5, 1, 10]} />
        <meshBasicMaterial color={accent} transparent opacity={0.65} />
      </mesh>
      <group ref={hand}>
        <RoundedBox args={[20, 4, 18]} radius={1.8} smoothness={3}>
          {skin}
        </RoundedBox>
        {[-7.2, -2.4, 2.4, 7.2].map((x, i) => (
          <mesh key={x} position={[x, 0, -9 - (i === 0 || i === 3 ? 5 : 7)]} rotation-x={Math.PI / 2}>
            <capsuleGeometry args={[2, i === 0 || i === 3 ? 8 : 12, 4, 10]} />
            {skin}
          </mesh>
        ))}
        <mesh position={[12, 0, 2]} rotation={[Math.PI / 2, 0, -0.9]}>
          <capsuleGeometry args={[2.2, 8, 4, 10]} />
          {skin}
        </mesh>
      </group>
    </group>
  );
}

/** Sound reaching the microphone: rings closing in on it. */
function Rings({ peak, playing, accent }: { peak: THREE.Vector3; playing: boolean; accent: string }) {
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    rings.current.forEach((m, i) => {
      if (!m) return;
      const phase = playing ? (clock.elapsedTime * 0.5 + i / 3) % 1 : (i + 0.5) / 3;
      const k = 3.2 - 2.4 * phase; // from far out to the microphone
      m.scale.set(k, k, k);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.75 * phase;
    });
  });
  return (
    <group position={[peak.x, peak.y + 1.5, peak.z]} rotation-x={-Math.PI / 2}>
      {[0, 1, 2].map((i) => (
        <mesh
          key={i}
          ref={(m) => {
            rings.current[i] = m;
          }}
        >
          <ringGeometry args={[9, 10.2, 48]} />
          <meshBasicMaterial color={accent} transparent depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/** A curved arrow going round the knob's shaft. */
function TurnArrow({ peak, playing, accent }: { peak: THREE.Vector3; playing: boolean; accent: string }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (g.current) g.current.rotation.y = playing ? -clock.elapsedTime * 1.2 : 0;
  });
  const R = 11;
  const ARC = 1.4 * Math.PI;
  return (
    <group position={[peak.x, peak.y + 3, peak.z]}>
      <group ref={g}>
        <mesh rotation-x={Math.PI / 2}>
          <torusGeometry args={[R, 0.9, 8, 48, ARC]} />
          <meshBasicMaterial color={accent} />
        </mesh>
        {/* arrowhead at the arc's end, pointing along the turn */}
        <mesh position={[R * Math.cos(ARC), 0, R * Math.sin(ARC)]} rotation={[0, -(ARC + Math.PI / 2), -Math.PI / 2]}>
          <coneGeometry args={[2.4, 5, 16]} />
          <meshBasicMaterial color={accent} />
        </mesh>
      </group>
    </group>
  );
}

/** An arrow pressing down on the button. */
function PressArrow({ peak, playing, accent }: { peak: THREE.Vector3; playing: boolean; accent: string }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (g.current) g.current.position.y = peak.y + 6 + (playing ? 5 * Math.abs(Math.sin(clock.elapsedTime * 2.2)) : 2);
  });
  return (
    <group ref={g} position={[peak.x, peak.y + 8, peak.z]}>
      <mesh rotation-x={Math.PI}>
        <coneGeometry args={[3, 6, 16]} />
        <meshBasicMaterial color={accent} />
      </mesh>
      <mesh position-y={6}>
        <cylinderGeometry args={[1, 1, 7, 10]} />
        <meshBasicMaterial color={accent} />
      </mesh>
    </group>
  );
}

/** Any other input module: a ring that breathes around its footprint; its sentence says what to do. */
function Pulse({ pose, playing, accent }: { pose: Pose; playing: boolean; accent: string }) {
  const m = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!m.current) return;
    const k = playing ? 1 + 0.12 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 2)) : 1.06;
    m.current.scale.set(k, 1, k);
  });
  const w = pose.size[0] / 2 + 3;
  const d = pose.size[1] / 2 + 3;
  return (
    <mesh ref={m} position-y={0.4} rotation-x={-Math.PI / 2}>
      <ringGeometry args={[Math.hypot(w, d) - 1, Math.hypot(w, d), 48]} />
      <meshBasicMaterial color={accent} transparent opacity={0.7} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

useGLTF.preload(modelsUrl);
