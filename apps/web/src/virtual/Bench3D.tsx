// The 3D Rehearsal bench: a virtual VL53L5CX, draggable objects or a pendulum, the documented field of view,
// one ray per zone and one point per simulated reading. Zone rays are a single line-segment buffer and the
// reading points are one instanced mesh, so the 64 zones cost two draw calls.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Grid, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { GridValue } from '@together/protocol';
import { projectZones, VL53L5CX_FOV, type Vec3 } from '@together/scene';
import { AtechBoard, WINDOW_HEIGHT_ABOVE_BOARD } from '../scene/apparatus/AtechBoard';
import { Label } from '../scene/primitives';
import { useSceneTheme, type SceneTheme } from '../scene/theme';
import '../scene/scene.css';
import { bobPosition, MODEL, pivotPosition, wallDistance, type BenchObject, type BenchScene } from './model';

const ZONES = MODEL.rows * MODEL.cols;

export interface Bench3DProps {
  scene: BenchScene;
  grid: GridValue | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, position: Vec3) => void;
  /** Seconds since the pendulum was released (drives the bob between frames). */
  swingTime: () => number;
}

function Frustum({ h, far, color }: { h: number; far: number; color: string }) {
  const pts = useMemo(() => {
    const tx = Math.tan(VL53L5CX_FOV.horizontalRad / 2) * far;
    const ty = Math.tan(VL53L5CX_FOV.verticalRad / 2) * far;
    const o: Vec3 = [0, h, 0];
    const c: Vec3[] = [[tx, h + ty, far], [-tx, h + ty, far], [-tx, h - ty, far], [tx, h - ty, far]];
    return { edges: c.map((p) => [o, p] as [Vec3, Vec3]), rim: [...c, c[0]!] };
  }, [h, far]);
  return (
    <group>
      {pts.edges.map((e, i) => <Line key={i} points={e} color={color} lineWidth={1} dashed dashSize={0.012} gapSize={0.012} transparent opacity={0.7} />)}
      <Line points={pts.rim} color={color} lineWidth={1} dashed dashSize={0.012} gapSize={0.012} transparent opacity={0.7} />
    </group>
  );
}

/** 64 rays and reading points from the latest simulated grid. */
const ZoneLayer = memo(function ZoneLayer({ grid, h, theme }: { grid: GridValue | null; h: number; theme: SceneTheme }) {
  const invalidate = useThree((s) => s.invalidate);
  const dots = useRef<THREE.InstancedMesh>(null);
  const rays = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ZONES * 2 * 3), 3));
    return g;
  }, []);
  useEffect(() => () => rays.dispose(), [rays]);

  useLayoutEffect(() => {
    const mesh = dots.current;
    if (!mesh) return;
    const pos = rays.getAttribute('position') as THREE.BufferAttribute;
    const m = new THREE.Matrix4();
    const proj = grid ? projectZones(grid, VL53L5CX_FOV, { position: [0, h, 0], rotation: [0, 0, 0, 1] }) : null;
    for (let i = 0; i < ZONES; i++) {
      const p = proj?.zones[i]?.point ?? null;
      // Zones without a reading draw nothing: the dashed frustum already outlines the view.
      const end: Vec3 = p ?? [0, h, 0];
      pos.setXYZ(i * 2, 0, h, 0);
      pos.setXYZ(i * 2 + 1, end[0], end[1], end[2]);
      m.makeScale(p ? 1 : 0, p ? 1 : 0, p ? 1 : 0).setPosition(end[0], end[1], end[2]);
      mesh.setMatrixAt(i, m);
    }
    pos.needsUpdate = true;
    rays.computeBoundingSphere();
    mesh.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [grid, h, rays, invalidate]);

  return (
    <group>
      <lineSegments geometry={rays}>
        <lineBasicMaterial color={theme.muted} transparent opacity={theme.dark ? 0.35 : 0.3} />
      </lineSegments>
      <instancedMesh ref={dots} args={[undefined, undefined, ZONES]} frustumCulled={false}>
        <sphereGeometry args={[0.0065, 10, 8]} />
        <meshBasicMaterial color={theme.accent} />
      </instancedMesh>
    </group>
  );
});

function ObjectMesh({ obj, selected, theme, onSelect, onDragStart, onDrag, onDragEnd }: {
  obj: BenchObject;
  selected: boolean;
  theme: SceneTheme;
  onSelect: () => void;
  onDragStart: (e: ThreeEvent<PointerEvent>) => void;
  onDrag: (e: ThreeEvent<PointerEvent>) => void;
  onDragEnd: (e: ThreeEvent<PointerEvent>) => void;
}) {
  const color = obj.kind === 'card' ? (theme.dark ? '#d9d4c9' : '#fbf8f2') : obj.kind === 'ball' ? theme.wood : theme.module;
  const p = obj.position;
  const s = MODEL.size;
  return (
    <group>
      <mesh
        position={p}
        castShadow
        onPointerDown={(e) => { e.stopPropagation(); onSelect(); onDragStart(e); }}
        onPointerMove={onDrag}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'grab'; }}
        onPointerOut={() => { document.body.style.cursor = ''; }}
      >
        {obj.kind === 'ball' ? <sphereGeometry args={[s.ball, 32, 20]} /> : <boxGeometry args={s[obj.kind]} />}
        <meshStandardMaterial color={color} roughness={0.75} emissive={selected ? theme.accent : '#000000'} emissiveIntensity={selected ? 0.25 : 0} />
      </mesh>
      <Line points={[[p[0], p[1], p[2]], [p[0], 0, p[2]]]} color={theme.muted} lineWidth={1} dashed dashSize={0.01} gapSize={0.01} transparent opacity={0.6} />
      {selected ? <Label position={[p[0], p[1] + 0.1, p[2]]} variant="accent">{`${Math.round(p[2] * 1000)} mm`}</Label> : null}
    </group>
  );
}

function PendulumRig({ scene, swingTime, theme }: { scene: BenchScene; swingTime: () => number; theme: SceneTheme }) {
  const bob = useRef<THREE.Mesh>(null);
  const string = useRef<THREE.BufferGeometry>(null);
  const pivot = pivotPosition(scene);
  // Stand behind the backstop, arm over the top of the view: both stay outside the 45° cone.
  const standZ = wallDistance(scene) + 0.06;
  const armLen = standZ - pivot[2];
  useFrame(() => {
    const b = bobPosition(scene, swingTime());
    bob.current?.position.set(b[0], b[1], b[2]);
    const attr = string.current?.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (attr) {
      attr.setXYZ(0, pivot[0], pivot[1], pivot[2]);
      attr.setXYZ(1, b[0], b[1], b[2]);
      attr.needsUpdate = true;
    }
  });
  return (
    <group>
      <mesh position={[0, pivot[1] / 2, standZ]}><cylinderGeometry args={[0.006, 0.006, pivot[1], 12]} /><meshStandardMaterial color={theme.metal} /></mesh>
      <mesh position={[0, pivot[1], pivot[2] + armLen / 2]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.005, 0.005, armLen, 12]} /><meshStandardMaterial color={theme.metal} /></mesh>
      <lineSegments>
        <bufferGeometry ref={string}>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(6), 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={theme.ink} />
      </lineSegments>
      <mesh ref={bob} castShadow>
        <sphereGeometry args={[MODEL.bobRadiusM, 24, 16]} />
        <meshStandardMaterial color={theme.metal} metalness={0.4} roughness={0.35} />
      </mesh>
    </group>
  );
}

function Stage({ scene, grid, selectedId, onSelect, onMove, swingTime, theme }: Bench3DProps & { theme: SceneTheme }) {
  const [dragging, setDragging] = useState<string | null>(null);
  const plane = useRef(new THREE.Plane());
  const hit = useRef(new THREE.Vector3());
  const h = scene.sensorHeightM;
  const wallZ = wallDistance(scene);
  const showWall = wallZ <= MODEL.maxRangeMm / 1000 + 0.6;
  const pendulum = scene.mode === 'pendulum';
  /** Drawn backstop: a board just larger than the view at its distance (the model treats it as a plane). */
  const backstop = Math.max(0.3, 2 * wallZ * Math.tan(VL53L5CX_FOV.verticalRad / 2) + 0.08);

  const startDrag = (obj: BenchObject) => (e: ThreeEvent<PointerEvent>) => {
    plane.current.set(new THREE.Vector3(0, 1, 0), -obj.position[1]);
    (e.target as unknown as Element).setPointerCapture?.(e.pointerId);
    setDragging(obj.id);
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    if (!dragging) return;
    const obj = scene.objects.find((o) => o.id === dragging);
    if (!obj || !e.ray.intersectPlane(plane.current, hit.current)) return;
    const x = Math.max(-0.8, Math.min(0.8, hit.current.x));
    const z = Math.max(0.05, Math.min(4.5, hit.current.z));
    onMove(obj.id, [Number(x.toFixed(3)), obj.position[1], Number(z.toFixed(3))]);
  };
  const end = (e: ThreeEvent<PointerEvent>) => {
    if (!dragging) return;
    (e.target as unknown as Element).releasePointerCapture?.(e.pointerId);
    setDragging(null);
  };

  return (
    <>
      <hemisphereLight args={[theme.dark ? '#d8d2c8' : '#fffaf2', theme.dark ? '#1b1a18' : '#d9cdbb', theme.dark ? 0.9 : 1.3]} />
      <directionalLight position={[1.5, 2.8, -1.1]} intensity={theme.dark ? 1.2 : 1.4} color="#fff4e6" />
      <directionalLight position={[-1.6, 1.4, 2.0]} intensity={0.4} color="#e8eef5" />
      <Grid position={[0, 0.0005, 0]} args={[10, 10]} cellSize={0.1} cellThickness={0.6} cellColor={theme.grid} sectionSize={0.5} sectionThickness={1} sectionColor={theme.gridMajor} fadeDistance={7} fadeStrength={1.5} infiniteGrid followCamera={false} />
      {showWall ? (
        <mesh position={pendulum ? [0, h, wallZ] : [0, 0.6, wallZ]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={pendulum ? [backstop, backstop] : [2.4, 1.2]} />
          <meshStandardMaterial color={theme.board} transparent opacity={0.55} side={THREE.DoubleSide} />
        </mesh>
      ) : null}
      {showWall ? <Label position={[0, pendulum ? h + backstop / 2 + 0.03 : Math.min(1.25, h + 0.35), wallZ]} variant="ghost">{pendulum ? 'Backstop' : 'Wall'}</Label> : null}
      <group position={[0, h, 0]}>
        <AtechBoard theme={theme} yaw={-Math.PI / 2} standHeight={Math.max(0, h - WINDOW_HEIGHT_ABOVE_BOARD)} selected={false} onSelectSensor={() => onSelect(null)} />
      </group>
      <Frustum h={h} far={Math.min(pendulum ? 0.5 : 1, wallZ)} color={theme.muted} />
      <ZoneLayer grid={grid} h={h} theme={theme} />
      {pendulum ? <PendulumRig scene={scene} swingTime={swingTime} theme={theme} /> : (
        <group>
          {scene.objects.map((o) => (
            <ObjectMesh key={o.id} obj={o} selected={o.id === selectedId} theme={theme} onSelect={() => onSelect(o.id)} onDragStart={startDrag(o)} onDrag={move} onDragEnd={end} />
          ))}
        </group>
      )}
      <OrbitControls makeDefault enabled={!dragging} target={pendulum ? [0, h + 0.08, 0.2] : [0, h - 0.05, 0.7]} enableDamping={false} minDistance={0.2} maxDistance={6} maxPolarAngle={Math.PI * 0.495} />
    </>
  );
}

export function Bench3D(props: Bench3DProps) {
  const root = useRef<HTMLDivElement>(null);
  const theme = useSceneTheme(root);
  const pendulum = props.scene.mode === 'pendulum';
  return (
    <div ref={root} className="tg-scene sbx-canvas">
      <Canvas
        key={props.scene.mode}
        frameloop={pendulum ? 'always' : 'demand'}
        flat
        dpr={[1, 1.75]}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        camera={{ position: pendulum ? [0.75, 0.6, -0.42] : [1.05, 0.85, -0.55], fov: 40, near: 0.005, far: 40 }}
        onPointerMissed={() => props.onSelect(null)}
        aria-label="Rehearsal bench, 3D view"
      >
        <Stage {...props} theme={theme} />
      </Canvas>
    </div>
  );
}
