// Camera rig: one camera that moves deliberately between named views (bench, sensor, raw grid), fits the
// apparatus, and offers keyboard-sized orbit and zoom steps. Renders only while moving.
import { forwardRef, useEffect, useImperativeHandle, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';

type V3 = [number, number, number];

export interface CameraView {
  id: string;
  label: string;
  position: V3;
  target: V3;
  fov: number;
  /** "grid" shows the raw depth grid over the canvas once the camera arrives. */
  mode?: 'scene' | 'grid';
  /**
   * How the view adapts to narrow (portrait) canvases: "distance" (default) steps the camera back,
   * "fov" widens the lens instead (for views from a fixed point, such as the sensor's own viewpoint).
   */
  fit?: 'distance' | 'fov';
}

/** Adapt a view authored for a ~16:10 canvas to the actual aspect, so the apparatus stays in frame. */
export function adaptView(view: Pick<CameraView, 'position' | 'target' | 'fov' | 'fit'>, aspect: number): { position: V3; target: V3; fov: number } {
  const A = 1.25;
  if (!(aspect > 0) || aspect >= A) return { position: view.position, target: view.target, fov: view.fov };
  if (view.fit === 'fov') {
    // Keep the horizontal angle the view had at aspect A by widening the vertical angle.
    const half = Math.tan(THREE.MathUtils.degToRad(view.fov) / 2) * A;
    const fov = THREE.MathUtils.radToDeg(2 * Math.atan(half / aspect));
    return { position: view.position, target: view.target, fov: Math.min(96, view.fov + (fov - view.fov) * 0.85) };
  }
  const k = Math.pow(A / aspect, 0.8);
  const [px, py, pz] = view.position;
  const [tx, ty, tz] = view.target;
  return { position: [tx + (px - tx) * k, ty + (py - ty) * k, tz + (pz - tz) * k], target: view.target, fov: view.fov };
}

export interface CameraRigHandle {
  goTo: (view: Pick<CameraView, 'position' | 'target' | 'fov' | 'fit'>, opts?: { instant?: boolean; durationS?: number; raw?: boolean }) => void;
  fit: () => void;
  orbit: (dAzimuth: number, dElevation: number) => void;
  dolly: (factor: number) => void;
}

interface Props {
  initial: CameraView;
  content: RefObject<THREE.Object3D>;
  controlsEnabled: boolean;
  zoomEnabled: boolean;
  reducedMotion: boolean;
  /** Frame durations while the camera moves or the user drags (for adaptive quality). */
  onFrameTime?: (dt: number) => void;
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const MIN_D = 0.12;
const MAX_D = 6;
const tmpBox = new THREE.Box3();
const tmpSphere = new THREE.Sphere();

/** Bounding box of drawable content, skipping anything marked userData.noFit (e.g. far frustum faces). */
export function contentBox(root: THREE.Object3D, out = new THREE.Box3()): THREE.Box3 {
  out.makeEmpty();
  root.updateWorldMatrix(true, true);
  const visit = (o: THREE.Object3D) => {
    if (!o.visible || o.userData.noFit) return;
    const mesh = o as THREE.Mesh & { isInstancedMesh?: boolean; boundingBox?: THREE.Box3 | null; computeBoundingBox?: () => void };
    if (mesh.isInstancedMesh && mesh.computeBoundingBox) {
      mesh.computeBoundingBox();
      if (mesh.boundingBox && !mesh.boundingBox.isEmpty()) out.union(tmpBox.copy(mesh.boundingBox).applyMatrix4(o.matrixWorld));
    } else if (mesh.geometry) {
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox && !g.boundingBox.isEmpty() && Number.isFinite(g.boundingBox.min.x)) out.union(tmpBox.copy(g.boundingBox).applyMatrix4(o.matrixWorld));
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  return out;
}

export const CameraRig = forwardRef<CameraRigHandle, Props>(function CameraRig({ initial, content, controlsEnabled, zoomEnabled, reducedMotion, onFrameTime }, ref) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const invalidate = useThree((s) => s.invalidate);
  const size = useThree((s) => s.size);
  const controls = useRef<OrbitControlsImpl>(null);
  const target = useRef(new THREE.Vector3(...initial.target));
  const dragging = useRef(false);
  const anim = useRef<null | { p0: THREE.Vector3; p1: THREE.Vector3; t0v: THREE.Vector3; t1v: THREE.Vector3; f0: number; f1: number; start: number; dur: number }>(null);

  // Initial pose (once per canvas).
  useEffect(() => {
    const v = adaptView(initial, size.width / Math.max(1, size.height));
    camera.position.set(...v.position);
    camera.fov = v.fov;
    camera.near = 0.005;
    camera.far = 40;
    camera.updateProjectionMatrix();
    target.current.set(...v.target);
    camera.lookAt(target.current);
    if (controls.current) {
      controls.current.target.copy(target.current);
      controls.current.update();
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    c.target.copy(target.current);
    c.update();
    const start = () => { dragging.current = true; anim.current = null; };
    const end = () => { dragging.current = false; target.current.copy(c.target); };
    c.addEventListener('start', start);
    c.addEventListener('end', end);
    return () => { c.removeEventListener('start', start); c.removeEventListener('end', end); };
  }, [controlsEnabled]);

  useFrame((state, dt) => {
    const a = anim.current;
    if (a && a.start < 0) a.start = state.clock.elapsedTime;
    if (a) {
      const p = Math.min(1, (state.clock.elapsedTime - a.start) / a.dur);
      const k = ease(p);
      camera.position.lerpVectors(a.p0, a.p1, k);
      target.current.lerpVectors(a.t0v, a.t1v, k);
      camera.fov = a.f0 + (a.f1 - a.f0) * k;
      camera.updateProjectionMatrix();
      if (controls.current) {
        controls.current.target.copy(target.current);
        controls.current.update();
      } else camera.lookAt(target.current);
      if (p >= 1) anim.current = null;
      else invalidate();
    }
    if ((a || dragging.current) && dt > 0 && dt < 1) onFrameTime?.(dt);
  });

  useImperativeHandle(ref, () => {
    const goTo: CameraRigHandle['goTo'] = (input, opts = {}) => {
      const view = opts.raw ? input : adaptView(input, size.width / Math.max(1, size.height));
      const p1 = new THREE.Vector3(...view.position);
      const t1 = new THREE.Vector3(...view.target);
      if (opts.instant || reducedMotion) {
        anim.current = null;
        camera.position.copy(p1);
        target.current.copy(t1);
        camera.fov = view.fov;
        camera.updateProjectionMatrix();
        if (controls.current) {
          controls.current.target.copy(t1);
          controls.current.update();
        } else camera.lookAt(t1);
        invalidate();
        return;
      }
      const dist = camera.position.distanceTo(p1) + target.current.distanceTo(t1);
      anim.current = {
        p0: camera.position.clone(), p1, t0v: target.current.clone(), t1v: t1, f0: camera.fov, f1: view.fov,
        // start < 0: anchored to the render clock on the next frame.
        start: -1, dur: opts.durationS ?? Math.min(1.1, 0.45 + dist * 0.5),
      };
      invalidate();
    };
    return {
      goTo,
      fit: () => {
        const root = content.current;
        if (!root) return;
        const box = contentBox(root);
        if (box.isEmpty()) return;
        box.getBoundingSphere(tmpSphere);
        const dir = camera.position.clone().sub(target.current).normalize();
        const vfov = THREE.MathUtils.degToRad(camera.fov);
        const aspect = size.width / Math.max(1, size.height);
        const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
        const d = Math.min(MAX_D, Math.max(MIN_D, (tmpSphere.radius / Math.sin(Math.min(vfov, hfov) / 2)) * 1.04));
        const c = tmpSphere.center;
        goTo({ position: [c.x + dir.x * d, c.y + dir.y * d, c.z + dir.z * d], target: [c.x, c.y, c.z], fov: camera.fov }, { raw: true });
      },
      orbit: (dAz, dEl) => {
        const off = camera.position.clone().sub(target.current);
        const s = new THREE.Spherical().setFromVector3(off);
        s.theta += dAz;
        s.phi = THREE.MathUtils.clamp(s.phi - dEl, 0.08, Math.PI * 0.53);
        off.setFromSpherical(s);
        const p = target.current.clone().add(off);
        goTo({ position: [p.x, p.y, p.z], target: target.current.toArray() as V3, fov: camera.fov }, { durationS: 0.22, raw: true });
      },
      dolly: (f) => {
        const off = camera.position.clone().sub(target.current);
        const len = THREE.MathUtils.clamp(off.length() * f, MIN_D, MAX_D);
        off.setLength(len);
        const p = target.current.clone().add(off);
        goTo({ position: [p.x, p.y, p.z], target: target.current.toArray() as V3, fov: camera.fov }, { durationS: 0.22, raw: true });
      },
    };
  }, [camera, content, invalidate, reducedMotion, size.width, size.height]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={controlsEnabled}
      enableZoom={zoomEnabled}
      enablePan={controlsEnabled}
      enableDamping={!reducedMotion}
      dampingFactor={0.12}
      minDistance={MIN_D}
      maxDistance={MAX_D}
      maxPolarAngle={Math.PI * 0.53}
      zoomSpeed={0.7}
      rotateSpeed={0.7}
    />
  );
});
