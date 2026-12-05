/**
 * The shared studio for photoreal labs: physically based lighting from a soft room environment, filmic tone
 * mapping, soft shadows on a lab bench, gentle ambient occlusion and bloom. Every 3D lab renders inside it so the
 * three labs share one look.
 */
import { Canvas, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import { EffectComposer, Bloom, N8AO, SMAA, Vignette } from '@react-three/postprocessing';
import { useEffect, useMemo, type ReactNode } from 'react';
import { ACESFilmicToneMapping, BufferGeometry, DoubleSide, Float32BufferAttribute, PMREMGenerator, SRGBColorSpace } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

function Environment({ intensity = 0.9 }: { intensity?: number }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = intensity;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, intensity]);
  return null;
}

export interface StageProps {
  children: ReactNode;
  /** Camera position in metres; the scene's origin is the centre of the bench top. */
  camera?: [number, number, number];
  target?: [number, number, number];
  fov?: number;
  /** Background colour behind the bench. */
  background?: string;
  bloom?: number;
  reducedMotion?: boolean;
  /** Lets the person orbit the camera. */
  orbit?: boolean;
}

export function Stage({
  children,
  camera = [0, 0.45, 1.25],
  target = [0, 0.25, 0],
  fov = 35,
  background = '#e9e6df',
  bloom = 0.35,
  reducedMotion = false,
  orbit = true,
}: StageProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: camera, fov, near: 0.01, far: 50 }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.0;
        gl.outputColorSpace = SRGBColorSpace;
      }}
      style={{ background }}
    >
      <color attach="background" args={[background]} />
      <Environment />
      <directionalLight
        position={[1.2, 2.2, 1.4]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0002}
        shadow-camera-left={-1.2}
        shadow-camera-right={1.2}
        shadow-camera-top={1.2}
        shadow-camera-bottom={-1.2}
      />
      <ambientLight intensity={0.15} />
      {children}
      <ContactShadows position={[0, 0.0005, 0]} opacity={0.45} scale={3} blur={2.4} far={1.2} resolution={1024} />
      {orbit && (
        <OrbitControls
          target={target}
          enablePan={false}
          minDistance={0.5}
          maxDistance={3}
          minPolarAngle={0.25}
          maxPolarAngle={Math.PI / 2.05}
          enableDamping={!reducedMotion}
        />
      )}
      <EffectComposer multisampling={0}>
        <N8AO aoRadius={0.12} intensity={1.6} distanceFalloff={0.6} halfRes />
        <Bloom intensity={bloom} luminanceThreshold={0.85} luminanceSmoothing={0.2} mipmapBlur />
        <Vignette offset={0.25} darkness={0.35} />
        <SMAA />
      </EffectComposer>
    </Canvas>
  );
}

/**
 * A seamless photo-studio sweep behind and under the scene (a floor that curves up into a back wall), so labs
 * read like product renders instead of objects floating in a coloured void. It receives soft shadows.
 */
export function Studio({ color = '#d9d4cb', radius = 0.9, depth = 1.6, width = 6 }: { color?: string; radius?: number; depth?: number; width?: number }) {
  const geometry = useMemo(() => {
    const shape: [number, number][] = [];
    // Profile in (z, y): flat floor from the front to the curve, a quarter circle, then the back wall.
    const steps = 24;
    shape.push([depth, -0.051]);
    shape.push([-depth * 0.4, -0.051]);
    for (let i = 1; i <= steps; i++) {
      const a = (i / steps) * (Math.PI / 2);
      shape.push([-depth * 0.4 - Math.sin(a) * radius, -0.051 + (1 - Math.cos(a)) * radius]);
    }
    shape.push([-depth * 0.4 - radius, 4]);
    const positions: number[] = [];
    const indices: number[] = [];
    shape.forEach(([z, y]) => positions.push(-width / 2, y, z, width / 2, y, z));
    for (let i = 0; i < shape.length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }, [radius, depth, width]);
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial color={color} roughness={0.92} metalness={0} side={DoubleSide} />
    </mesh>
  );
}

/** A soft rim light from behind that separates glass, metal and liquids from the backdrop. */
export function RimLight({ intensity = 2.2 }: { intensity?: number }) {
  return <spotLight position={[-1.4, 1.6, -1.6]} angle={0.6} penumbra={1} intensity={intensity} color="#fff4e6" />;
}

/** A lab bench top: a slab of pale oak with a soft sheen. Its top surface is y = 0. */
export function Bench({ width = 2.4, depth = 1.2 }: { width?: number; depth?: number }) {
  return (
    <mesh position={[0, -0.025, 0]} receiveShadow>
      <boxGeometry args={[width, 0.05, depth]} />
      <meshPhysicalMaterial color="#cdb48f" roughness={0.55} clearcoat={0.35} clearcoatRoughness={0.4} />
    </mesh>
  );
}
