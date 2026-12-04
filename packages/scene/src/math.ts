/** Minimal vector/quaternion helpers. Plain tuples so scene state stays serialisable. */

export type Vec3 = [number, number, number];
/** Unit quaternion as [x, y, z, w]. */
export type Quat = [number, number, number, number];

/** Position and orientation of a frame or object, expressed in the apparatus frame. */
export interface Pose {
  position: Vec3;
  rotation: Quat;
}

/** Pose plus scale; what a renderer applies to a node. */
export interface Transform extends Pose {
  scale: Vec3;
}

export const IDENTITY_QUAT: Quat = [0, 0, 0, 1];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l === 0 ? [0, 0, 0] : scale(a, 1 / l);
};

export function quatFromAxisAngle(axis: Vec3, angleRad: number): Quat {
  const n = normalize(axis);
  const s = Math.sin(angleRad / 2);
  return [n[0] * s, n[1] * s, n[2] * s, Math.cos(angleRad / 2)];
}

/** Rotate vector v by unit quaternion q. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const u: Vec3 = [q[0], q[1], q[2]];
  const w = q[3];
  const t = scale(cross(u, v), 2);
  return add(add(v, scale(t, w)), cross(u, t));
}

/** Transform a point from a local frame (given by pose) into the parent frame. */
export const applyPose = (pose: Pose, p: Vec3): Vec3 => add(pose.position, rotate(pose.rotation, p));

/** Quaternion that rotates +y onto direction d (used for strings, rays and arrows). */
export function quatFromYTo(d: Vec3): Quat {
  const n = normalize(d);
  const y: Vec3 = [0, 1, 0];
  const c = dot(y, n);
  if (c > 1 - 1e-12) return [...IDENTITY_QUAT];
  if (c < -1 + 1e-12) return [1, 0, 0, 0];
  const axis = cross(y, n);
  return quatFromAxisAngle(axis, Math.acos(c));
}

export const transform = (position: Vec3, rotation: Quat = IDENTITY_QUAT, s: Vec3 = [1, 1, 1]): Transform => ({
  position: [...position],
  rotation: [...rotation],
  scale: [...s],
});

export const deg = (d: number): number => (d * Math.PI) / 180;
