// The experiments' stage, the same blueprint look as the labs: a near-black room, a floor ruled in a faint blue grid
// that fades into the dark, a soft gradient behind, and light from the thing in the middle pooling on the floor.
// Every length is a share of the subject's height, so one stage suits any scene's units.
import * as THREE from 'three';

const vert = /* glsl */ `
  varying vec3 vW;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`

const floorFrag = /* glsl */ `
  uniform vec3 uGlow; uniform vec2 uCentre; uniform float uSize;
  varying vec3 vW;
  float grid(vec2 p, float s) {
    vec2 g = abs(fract(p / s - 0.5) - 0.5) / fwidth(p / s);
    return 1.0 - min(min(g.x, g.y), 1.0);
  }
  void main() {
    vec2 p = vW.xz;
    float d = length(p - uCentre) / uSize;
    vec3 col = vec3(0.012, 0.02, 0.05);
    col += vec3(0.25, 0.35, 0.7) * (grid(p, uSize * 0.2) * 0.05 + grid(p, uSize * 0.04) * 0.014);
    col += uGlow * (0.3 * exp(-d * d * 10.0) + 0.35 * smoothstep(0.13, 0.09, d));
    float fall = smoothstep(3.0, 0.56, d);
    gl_FragColor = vec4(mix(vec3(0.006, 0.01, 0.026), col, fall), 1.0);
  }`

const backFrag = /* glsl */ `
  uniform vec2 uCentre; uniform float uSize;
  varying vec3 vW;
  void main() {
    float d = length((vW.xy - uCentre) * vec2(0.7, 1.0)) / uSize;
    gl_FragColor = vec4(mix(vec3(0.03, 0.05, 0.14), vec3(0.006, 0.01, 0.026), smoothstep(0.08, 1.6, d)), 1.0);
  }`

export interface BlueprintOptions {
  /** Height of what the stage holds, in the scene's units: sets the grid, the fall-off and the back wall. */
  size: number;
  /** Where the floor lies (y) and the point on it the light pools around (x, z). */
  floorY?: number;
  centre?: { x: number; z: number };
}

export interface BlueprintStage {
  /** The colour of the light pooling on the floor (black for none); set it in place. */
  glow: THREE.Color;
  /** Move the floor (and the wall behind with it) to height y, e.g. once a model shows where its base is. */
  setFloor(y: number): void;
}

/** Adds the blueprint stage to a scene. */
export function addBlueprintStage(scene: THREE.Scene, { size, floorY = 0, centre = { x: 0, z: 0 } }: BlueprintOptions): BlueprintStage {
  scene.background = new THREE.Color('#03050d');
  const glow = new THREE.Color(0, 0, 0);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 16, size * 16),
    new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: floorFrag,
      uniforms: { uGlow: { value: glow }, uCentre: { value: new THREE.Vector2(centre.x, centre.z) }, uSize: { value: size } },
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  const backCentre = new THREE.Vector2(centre.x, 0);
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 20, size * 10),
    new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: backFrag, uniforms: { uCentre: { value: backCentre }, uSize: { value: size } } }),
  );
  back.position.set(centre.x, 0, centre.z - size * 2.8);
  const setFloor = (y: number) => {
    floor.position.y = y;
    back.position.y = y + size * 2.4;
    backCentre.y = y + size * 1.75;
  };
  setFloor(floorY);
  scene.add(floor, back);
  return { glow, setFloor };
}
