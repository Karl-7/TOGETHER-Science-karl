/**
 * The ready-made models of the generic 3D studio and their materials: a real leaf, a real crown of leaves and a glass
 * beaker (Poly Haven, CC0, baked by scripts/lab-models.mjs into models/), oak and bark textures for wood. Loaded only
 * when a scene needs them; the textures are grey so the object's own colour tints them, as the 2D tints its look.
 * Plain physical materials: no glow, no transmission pass.
 */
import { useLoader } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Material } from '@together/labspec';
import modelsUrl from './models/lab-models.glb?url';
import crownUrl from './models/crown.jpg?url';
import leafUrl from './models/leaf.jpg?url';
import woodUrl from './models/wood.jpg?url';
import barkUrl from './models/bark.jpg?url';
import type { Bounds3 } from './models';

export type ModelName = 'crown' | 'leaf' | 'beaker';
const TEXTURES = { crown: crownUrl, leaf: leafUrl, wood: woodUrl, bark: barkUrl } as const;
export type TextureName = keyof typeof TEXTURES;

/** The geometry of one baked model and its bounds (suspends while the file loads). */
export function useModel(name: ModelName): { geometry: THREE.BufferGeometry; bounds: Bounds3 } {
  const gltf = useLoader(GLTFLoader, modelsUrl, (l) => {
    l.setMeshoptDecoder(MeshoptDecoder);
  });
  return useMemo(() => {
    let mesh: THREE.Mesh | undefined;
    gltf.scene.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh && (o.name === name || o.parent?.name === name)) mesh = o as THREE.Mesh;
    });
    if (!mesh) throw new Error(`lab-models.glb has no ${name}`);
    const g = mesh.geometry;
    g.computeBoundingBox();
    const b = g.boundingBox!;
    return { geometry: g, bounds: { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] } };
  }, [gltf, name]);
}

/** A grey texture to tint (suspends while it loads). Each user gets its own copy for its repeat; the image is shared. */
export function useTexture(name: TextureName): THREE.Texture {
  const t = useLoader(THREE.TextureLoader, TEXTURES[name]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const WHITE = new THREE.Color('#ffffff');

/** Clear glass: a faint tint of its colour, reflections from the room, see-through without a transmission pass. */
export function glassMaterial(hex: string) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hex).lerp(WHITE, 0.7),
    metalness: 0,
    roughness: 0.04,
    transparent: true,
    opacity: 0.1,
    specularIntensity: 1,
    envMapIntensity: 0.8,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

/**
 * A liquid: its own colour, a soft sheen (a mirror-bright surface would wash the colour out to the room's white), and
 * see-through enough that what stands in it shows.
 */
export function liquidMaterial(hex: string) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex),
    metalness: 0,
    roughness: 0.35,
    transparent: true,
    opacity: 0.5,
    envMapIntensity: 0.15,
    depthWrite: false,
  });
}

/** A tinted, textured surface: leaves and wood. */
export function texturedMaterial(hex: string, map: THREE.Texture, material: Material, repeat: [number, number] = [1, 1], rotate = false) {
  const m = map.clone();
  m.needsUpdate = true;
  m.repeat.set(repeat[0], repeat[1]);
  if (rotate) {
    m.center.set(0.5, 0.5);
    m.rotation = Math.PI / 2;
  }
  const leaf = material === 'leaf';
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex),
    map: m,
    roughness: leaf ? 0.55 : 0.62,
    metalness: 0,
    side: leaf ? THREE.DoubleSide : THREE.FrontSide,
  });
}
