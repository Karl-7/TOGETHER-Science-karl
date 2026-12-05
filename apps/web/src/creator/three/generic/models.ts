/**
 * Which model each LabSpec object gets in the generic 3D studio, decided the way the 2D painter decides its look:
 * the material is the spec's or the one autoBodyMaterial / autoLineMaterial pick from the colour and the shape, and
 * the model follows from the material, the shape and the object's own proportions. Pure: no three.js, no loading.
 */
import { colorHex, SCENE_H, type BodyObject, type LineObject, type Material } from '@together/labspec';
import { niceStep } from '../../engine/paint/color';
import { autoBodyMaterial, autoLineMaterial, isElongated } from '../../engine/paint/materials';

export type BodyModel =
  /** A real leaf blade (Poly Haven calathea), along the ellipse: a long leaf ellipse, as the 2D draws a leaf. */
  | 'leaf'
  /** Real foliage (Poly Haven pachira crown) filling the ellipse: a round leaf body, a tree crown or a bush. */
  | 'crown'
  /** An open glass beaker (Poly Haven chemistry set) fitted to the rect. */
  | 'vessel'
  /** A body of liquid: a block, or a column when it stands inside a vessel. */
  | 'liquid'
  /** A wooden block or plank: bevelled, oak grain along its long side. */
  | 'plank'
  /** A round log or post with bark: a wooden rect standing upright and elongated. */
  | 'log'
  /** A machined metal block: small bevels. */
  | 'machined'
  /** A rounded block of plastic, rubber or matte stuff, rounded like the 2D's rect. */
  | 'block'
  /** A ball (an ellipsoid when the circle is stretched). */
  | 'ball';

export type LineModel = 'arrow' | 'stem' | 'branch' | 'rod';

/** Body size as the 2D sizes it (bodySize in engine/paint/objects.ts): a circle is round unless a height is given. */
export function bodyDims(shape: BodyObject['shape'], w: number, h: number): [number, number] {
  const bw = Math.max(0.3, Math.abs(w));
  const rawH = Math.abs(h);
  return [bw, shape === 'circle' && !(rawH > 0.3) ? bw : Math.max(0.3, rawH)];
}

/** The material the 2D painter gives this body (bodyMaterial in engine/paint/objects.ts). */
export function bodyMaterialOf(o: Pick<BodyObject, 'shape' | 'color' | 'material'>, w: number, h: number): Material {
  return o.material ?? autoBodyMaterial(o.color, colorHex(o.color), o.shape, w, h);
}

export function bodyModel(o: Pick<BodyObject, 'shape' | 'color' | 'material'>, w: number, h: number): { material: Material; model: BodyModel } {
  const material = bodyMaterialOf(o, w, h);
  let model: BodyModel;
  if (o.shape === 'circle') model = material === 'leaf' ? (isElongated(w, h) ? 'leaf' : 'crown') : 'ball';
  else if (material === 'glass') model = 'vessel';
  else if (material === 'water') model = 'liquid';
  else if (material === 'wood') model = h > w && isElongated(w, h) ? 'log' : 'plank';
  else if (material === 'metal') model = 'machined';
  else model = 'block';
  return { material, model };
}

/** The material the 2D painter gives this line ('vector' for arrows), and the model that goes with it. */
export function lineModel(o: Pick<LineObject, 'color' | 'material' | 'arrow'>): { material: Material | 'vector'; model: LineModel } {
  const material = o.arrow ? 'vector' : (o.material ?? autoLineMaterial(o.color, colorHex(o.color), false));
  const model: LineModel = material === 'vector' ? 'arrow' : material === 'leaf' ? 'stem' : material === 'wood' ? 'branch' : 'rod';
  return { material, model };
}

export interface Bounds3 {
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * Scale and offset that put a model with these bounds into a box of size (w, h, d) centred on the origin, every axis
 * filled. A flat axis (zero extent) keeps the scale of the axis given by `flatLike`.
 */
export function fitToBox(b: Bounds3, w: number, h: number, d: number, flatLike: 0 | 1 = 1): { scale: [number, number, number]; offset: [number, number, number] } {
  const size = [0, 1, 2].map((k) => b.max[k]! - b.min[k]!);
  const want = [w, h, d];
  const scale = [0, 1, 2].map((k) => (size[k]! > 1e-9 ? want[k]! / size[k]! : 0)) as [number, number, number];
  for (let k = 0; k < 3; k++) if (!scale[k]) scale[k] = scale[flatLike] || 1;
  const offset = [0, 1, 2].map((k) => -((b.min[k]! + b.max[k]!) / 2) * scale[k]!) as [number, number, number];
  return { scale, offset };
}

/**
 * The beaker a liquid stands in, in scene units, as the 2D draws it (liquidExtent in engine/paint/objects.ts): its
 * floor just above the bottom of the stage, its rim near the top, and the surface `level` of the way up.
 */
export function liquidBeaker(level: number, x: number, w: number) {
  const lv = Math.min(1, Math.max(0, level));
  const width = Math.max(2, Math.abs(w));
  const floor = SCENE_H - 0.6;
  const top = SCENE_H * 0.08;
  return { left: x, right: x + width, width, floor, top, surface: floor - lv * (floor - top) * 0.995 };
}

/** The 2D dial (gaugeArt in engine/paint/objects.ts) starts at 135 degrees on the canvas and sweeps 270 degrees clockwise. */
export const DIAL_START = Math.PI * 0.75;
export const DIAL_SWEEP = Math.PI * 1.5;

/** Angle in the 3D board plane (y up, counter-clockwise) of the dial position k (0..1). */
export const dialAngle = (k: number) => -(DIAL_START + DIAL_SWEEP * Math.min(1, Math.max(0, k)));

/** The dial's ticks as the 2D lays them out: a nice step for about four major marks, five minor marks to a step. */
export function dialTicks(min: number, max: number): { k: number; major: boolean }[] {
  const lo = Number.isFinite(min) ? min : 0;
  const hi = Number.isFinite(max) && max !== lo ? max : lo + 1;
  const step = niceStep(hi - lo, 4);
  const minor = step / 5;
  const out: { k: number; major: boolean }[] = [];
  for (let v = Math.ceil(lo / minor - 1e-9) * minor, n = 0; v <= hi + 1e-9 && n < 100; v += minor, n++)
    out.push({ k: (v - lo) / (hi - lo) + 0, major: Math.abs(v / step - Math.round(v / step)) < 1e-6 });
  return out;
}
