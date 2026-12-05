// Shared stage for every scene (lab scenes and the rehearsal bench): soft studio lighting, a quiet
// environment for readable materials, the bench floor with a metric grid, and grounded shadows.
import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { Grid } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { SceneTheme } from './theme';
import type { QualityTier } from './types';

/** A neutral studio environment so metal, glass and matte parts read as themselves. Built once per canvas. */
function StudioEnvironment({ dark }: { dark: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const tex = pmrem.fromScene(room, 0.04).texture;
    scene.environment = tex;
    invalidate();
    return () => {
      scene.environment = null;
      tex.dispose();
      pmrem.dispose();
      room.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
    };
  }, [gl, scene, invalidate]);
  useEffect(() => {
    (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = dark ? 0.32 : 0.55;
    invalidate();
  }, [scene, dark, invalidate]);
  return null;
}

export function StageLights({ theme, tier, shadowBox = 1.2 }: { theme: SceneTheme; tier: QualityTier; shadowBox?: number }) {
  const shadows = tier !== 'low';
  return (
    <>
      <StudioEnvironment dark={theme.dark} />
      <hemisphereLight args={[theme.dark ? '#cfd3da' : '#ffffff', theme.dark ? '#0b0b0d' : '#d8d8d2', theme.dark ? 0.5 : 0.85]} />
      <directionalLight
        position={[1.4, 2.6, -1.2]}
        intensity={theme.dark ? 1.15 : 1.35}
        color="#fffaf2"
        castShadow={shadows}
        shadow-mapSize={tier === 'high' ? [2048, 2048] : [1024, 1024]}
        shadow-camera-left={-shadowBox}
        shadow-camera-right={shadowBox}
        shadow-camera-top={shadowBox}
        shadow-camera-bottom={-shadowBox}
        shadow-camera-near={0.5}
        shadow-camera-far={8}
        shadow-bias={-0.0003}
        shadow-normalBias={0.002}
        shadow-radius={5}
      />
      <directionalLight position={[-1.8, 1.2, 1.8]} intensity={theme.dark ? 0.28 : 0.38} color="#eef2f8" />
    </>
  );
}

/** Bench surface: shadow catcher plus a centimetre grid (cell) with a decimetre section grid. */
export function BenchFloor({ theme, cell = 0.1 }: { theme: SceneTheme; cell?: number }) {
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.0004, 0]} receiveShadow>
        <planeGeometry args={[14, 14]} />
        <shadowMaterial transparent opacity={theme.dark ? 0.42 : 0.14} />
      </mesh>
      <Grid
        position={[0, 0, 0]}
        args={[10, 10]}
        cellSize={cell}
        cellThickness={0.55}
        cellColor={theme.grid}
        sectionSize={cell * 5}
        sectionThickness={0.9}
        sectionColor={theme.gridMajor}
        fadeDistance={5}
        fadeStrength={1.8}
        infiniteGrid
        followCamera={false}
      />
    </>
  );
}
