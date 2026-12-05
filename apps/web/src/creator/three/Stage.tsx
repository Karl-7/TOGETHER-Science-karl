/**
 * The shared studio for photoreal labs: physically based lighting from a soft room environment, filmic tone
 * mapping, soft shadows on a lab bench, gentle ambient occlusion and bloom. Every 3D lab renders inside it so the
 * three labs share one look. The default 'blueprint' theme is a dark navy studio with a faint blue grid floor and
 * strong bloom on emissive accents; 'studio' is the bright photo studio with an oak bench.
 */
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import { EffectComposer, Bloom, N8AO, SMAA, Vignette } from '@react-three/postprocessing';
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  PMREMGenerator,
  SRGBColorSpace,
  type ShaderMaterial,
} from 'three';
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

export type StageTheme = 'studio' | 'blueprint';

const ThemeContext = createContext<StageTheme>('blueprint');

/** The look the surrounding Stage was asked for, so props like the bench and rim lights can match it. */
export function useStageTheme(): StageTheme {
  return useContext(ThemeContext);
}

/** Night-sky navy: a vertical gradient on a large inverted sphere, brightest just above the horizon. */
function NavySky() {
  const uniforms = useMemo(
    () => ({
      uLow: { value: new Color('#03050d') },
      uHorizon: { value: new Color('#0a1630') },
      uHigh: { value: new Color('#040814') },
    }),
    [],
  );
  return (
    <mesh renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[30, 32, 16]} />
      <shaderMaterial
        side={BackSide}
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          varying vec3 vDir;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vDir = w.xyz - cameraPosition;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`}
        fragmentShader={/* glsl */ `
          uniform vec3 uLow; uniform vec3 uHorizon; uniform vec3 uHigh;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float up = smoothstep(0.02, 0.75, d.y);
            float down = smoothstep(0.0, -0.35, d.y);
            vec3 col = mix(uHorizon, uHigh, up);
            col = mix(col, uLow, down);
            gl_FragColor = vec4(col, 1.0);
          }`}
      />
    </mesh>
  );
}

/** A faint blue blueprint grid on the floor: fine cells, brighter every fifth line, fading out with distance. */
function GridFloor({ y, cell }: { y: number; cell: number }) {
  const uniforms = useMemo(
    () => ({
      uCell: { value: cell },
      uLine: { value: new Color('#2f63d8') },
      uBase: { value: new Color('#071029') },
      uFade: { value: cell * 26 },
    }),
    [cell],
  );
  return (
    <mesh position={[0, y, 0]} rotation-x={-Math.PI / 2} renderOrder={-5}>
      <planeGeometry args={[cell * 120, cell * 120]} />
      <shaderMaterial
        transparent
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          varying vec2 vXZ;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vXZ = w.xz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`}
        fragmentShader={/* glsl */ `
          uniform float uCell; uniform vec3 uLine; uniform vec3 uBase; uniform float uFade;
          varying vec2 vXZ;
          float grid(vec2 p, float s) {
            vec2 q = p / s;
            vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q);
            return 1.0 - min(min(g.x, g.y), 1.0);
          }
          void main() {
            float r = length(vXZ);
            float fade = 1.0 - smoothstep(uFade * 0.15, uFade, r);
            float minor = grid(vXZ, uCell);
            float major = grid(vXZ, uCell * 5.0);
            vec3 col = uBase * (0.6 + 0.8 * fade) + uLine * (minor * 0.12 + major * 0.34) * fade;
            float a = fade * 0.92 + (minor * 0.1 + major * 0.3) * fade;
            gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
          }`}
      />
    </mesh>
  );
}

/**
 * A soft holographic ring on the floor under a key object: a bright thin band with a glow either side and a faint
 * disc inside, drawn additively so bloom picks it up.
 */
export function HoloRing({
  position = [0, 0.0006, 0],
  radius = 0.05,
  width,
  color = '#5b8cff',
  intensity = 1,
  pulse = false,
  reducedMotion = false,
}: {
  position?: [number, number, number];
  radius?: number;
  width?: number;
  color?: string;
  intensity?: number;
  /** A slow breathing glow; held still when reduced motion is on. */
  pulse?: boolean;
  reducedMotion?: boolean;
}) {
  const mat = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({ uColor: { value: new Color(color) }, uIntensity: { value: intensity }, uWidth: { value: (width ?? radius * 0.05) / (radius * 1.5) } }),
    [color, intensity, width, radius],
  );
  useFrame(({ clock }) => {
    if (!mat.current) return;
    mat.current.uniforms.uIntensity!.value = pulse && !reducedMotion ? intensity * (0.85 + 0.15 * Math.sin(clock.elapsedTime * 1.6)) : intensity;
  });
  return (
    <mesh position={position} rotation-x={-Math.PI / 2} renderOrder={4}>
      <planeGeometry args={[radius * 3, radius * 3]} />
      <shaderMaterial
        ref={mat}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
        toneMapped={false}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`}
        fragmentShader={/* glsl */ `
          uniform vec3 uColor; uniform float uIntensity; uniform float uWidth;
          varying vec2 vUv;
          void main() {
            float r = length(vUv - 0.5) * 2.0 * 1.5; // 1.0 at the ring radius
            float d = abs(r - 1.0);
            float core = exp(-pow(d / uWidth, 2.0));
            float glow = exp(-d * 7.0) * 0.35;
            float disc = (1.0 - smoothstep(0.0, 1.0, r)) * 0.12;
            float outer = 1.0 - smoothstep(1.3, 1.5, r);
            float a = (core * 1.6 + glow + disc) * outer * uIntensity;
            gl_FragColor = vec4(uColor * a, a);
          }`}
      />
    </mesh>
  );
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
  /** 'blueprint' is the navy grid studio with glowing accents; 'studio' is the bright photo studio. */
  theme?: StageTheme;
  /** Blueprint grid: floor height and the size of one fine cell, in metres. */
  floorY?: number;
  gridCell?: number;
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
  theme = 'blueprint',
  floorY = -0.051,
  gridCell = 0.1,
}: StageProps) {
  const blue = theme === 'blueprint';
  const bg = blue ? '#03050d' : background;
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: camera, fov, near: 0.01, far: 50 }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = ACESFilmicToneMapping;
        gl.toneMappingExposure = blue ? 1.05 : 1.0;
        gl.outputColorSpace = SRGBColorSpace;
      }}
      style={{ background: bg }}
    >
      <ThemeContext.Provider value={theme}>
      <color attach="background" args={[bg]} />
      <Environment intensity={blue ? 0.45 : 0.9} />
      {blue && <NavySky />}
      {blue && <GridFloor y={floorY} cell={gridCell} />}
      {blue && <spotLight position={[-1.6, 1.4, -1.4]} angle={0.7} penumbra={1} decay={0} intensity={1.4} color="#4f86ff" />}
      {blue && <spotLight position={[1.6, 1.0, -1.2]} angle={0.7} penumbra={1} decay={0} intensity={0.9} color="#ff8a3d" />}
      <directionalLight
        position={[1.2, 2.2, 1.4]}
        intensity={blue ? 1.5 : 1.6}
        color={blue ? '#e4ecff' : '#ffffff'}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0002}
        shadow-camera-left={-1.2}
        shadow-camera-right={1.2}
        shadow-camera-top={1.2}
        shadow-camera-bottom={-1.2}
      />
      <ambientLight intensity={blue ? 0.1 : 0.15} color={blue ? '#9db4ff' : '#ffffff'} />
      {children}
      <ContactShadows position={[0, 0.0005, 0]} opacity={blue ? 0.6 : 0.45} scale={3} blur={2.4} far={1.2} resolution={1024} />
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
        <N8AO aoRadius={blue ? 0.1 : 0.12} intensity={blue ? 1.0 : 1.6} distanceFalloff={0.6} halfRes />
        <Bloom intensity={blue ? 0.6 : bloom} luminanceThreshold={blue ? 0.6 : 0.85} luminanceSmoothing={blue ? 0.3 : 0.2} mipmapBlur />
        <Vignette offset={blue ? 0.3 : 0.25} darkness={blue ? 0.6 : 0.35} />
        <SMAA />
      </EffectComposer>
      </ThemeContext.Provider>
    </Canvas>
  );
}

/**
 * A seamless photo-studio sweep behind and under the scene (a floor that curves up into a back wall), so labs
 * read like product renders instead of objects floating in a coloured void. It receives soft shadows.
 */
export function Studio({ color = '#d9d4cb', radius = 0.9, depth = 1.6, width = 6 }: { color?: string; radius?: number; depth?: number; width?: number }) {
  const theme = useStageTheme();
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
  // The blueprint look has an open navy floor and sky instead of a paper sweep.
  if (theme === 'blueprint') return null;
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial color={color} roughness={0.92} metalness={0} side={DoubleSide} />
    </mesh>
  );
}

/** A soft rim light from behind that separates glass, metal and liquids from the backdrop. */
export function RimLight({ intensity = 2.2 }: { intensity?: number }) {
  const theme = useStageTheme();
  if (theme === 'blueprint')
    return (
      <>
        <spotLight position={[-1.4, 1.6, -1.6]} angle={0.6} penumbra={1} intensity={intensity * 0.9} color="#6f9bff" />
        <spotLight position={[1.5, 1.2, -1.5]} angle={0.6} penumbra={1} intensity={intensity * 0.6} color="#ff9a52" />
      </>
    );
  return <spotLight position={[-1.4, 1.6, -1.6]} angle={0.6} penumbra={1} intensity={intensity} color="#fff4e6" />;
}

/** A lab bench top: a slab of pale oak with a soft sheen. Its top surface is y = 0. */
export function Bench({ width = 2.4, depth = 1.2 }: { width?: number; depth?: number }) {
  const theme = useStageTheme();
  if (theme === 'blueprint')
    return (
      <mesh position={[0, -0.025, 0]} receiveShadow>
        <boxGeometry args={[Math.min(width, 0.62), 0.05, Math.min(depth, 0.36)]} />
        <meshPhysicalMaterial color="#0b1326" roughness={0.22} metalness={0.4} clearcoat={1} clearcoatRoughness={0.12} />
      </mesh>
    );
  return (
    <mesh position={[0, -0.025, 0]} receiveShadow>
      <boxGeometry args={[width, 0.05, depth]} />
      <meshPhysicalMaterial color="#cdb48f" roughness={0.55} clearcoat={0.35} clearcoatRoughness={0.4} />
    </mesh>
  );
}
