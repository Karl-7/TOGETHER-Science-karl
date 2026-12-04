// tof-lattice: the 8x8 time-of-flight zones as a live depth lattice in front of our board model.
// Zone points, empty zones and the nearest-target plane come resolved from @together/scene.
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import type { NodeState, SceneTemplate } from '@together/scene';
import { GapMarker, SensorRig } from '../apparatus/SensorRig';
import { EvidenceLine, Label, fmtMm, fmtT } from '../primitives';
import type { LayerDef, SceneSelection, SceneState } from '../types';
import type { OverlayProps, RendererProps, TemplateRenderer } from './contract';

type V3 = [number, number, number];

interface Zone {
  index: number;
  row: number;
  col: number;
  point: V3 | null;
  rangeM: number | null;
}

interface LatticeView {
  mode: 'zones' | 'nearest' | 'none';
  rows: number;
  cols: number;
  origin: V3;
  hRad: number;
  vRad: number;
  zones: Zone[];
  zonesNode?: NodeState;
  planeNode?: NodeState;
  t?: number;
  /** Display depth of the frustum (m), stepped so it does not jitter frame to frame. */
  depth: number;
}

const stepDepth = (m: number) => Math.min(4.25, Math.max(0.5, Math.ceil((m * 1.15) / 0.25) * 0.25));

export function readLattice(state: SceneState, template: SceneTemplate): LatticeView {
  const fr = state.nodes.frustum;
  const origin = (state.nodes.sensor?.transform?.position ?? template.sensorPose.position) as V3;
  const hRad = typeof fr?.params.horizontalRad === 'number' ? fr.params.horizontalRad : template.fov.horizontalRad;
  const vRad = typeof fr?.params.verticalRad === 'number' ? fr.params.verticalRad : template.fov.verticalRad;
  const zonesNode = state.nodes['zone-points'];
  const planeNode = state.nodes['target-plane'];
  const zt = state.targets.zones;
  const rows = typeof zt?.value === 'object' ? zt.value.rows : template.fov.rows;
  const cols = typeof zt?.value === 'object' ? zt.value.cols : template.fov.cols;
  const base = { rows, cols, origin, hRad, vRad, zonesNode, planeNode };

  if (zonesNode && zonesNode.status !== 'unbound') {
    const zones: Zone[] = Array.from({ length: rows * cols }, (_, i) => ({ index: i, row: Math.floor(i / cols), col: i % cols, point: null, rangeM: null }));
    let max = 0;
    if (zonesNode.data?.type === 'points') {
      for (const p of zonesNode.data.points) {
        const z = zones[p.index];
        if (!z) continue;
        z.point = p.point as V3;
        z.rangeM = Math.hypot(p.point[0] - origin[0], p.point[1] - origin[1], p.point[2] - origin[2]);
        if (z.rangeM > max) max = z.rangeM;
      }
    }
    return { ...base, mode: 'zones', zones, t: zt?.sampleT, depth: stepDepth(max || 0.6) };
  }
  if (planeNode && planeNode.status !== 'unbound') {
    const r = typeof planeNode.params.rangeM === 'number' && planeNode.status === 'ok' ? planeNode.params.rangeM : null;
    return { ...base, mode: 'nearest', zones: [], t: state.targets.minDistance?.sampleT, depth: stepDepth(r ?? 0.6) };
  }
  return { ...base, mode: 'none', zones: [], depth: 1 };
}

/** Corners of a zone cell on the plane at depth d along the boresight (sensor frame, +x left). */
function cellCorners(v: LatticeView, row: number, col: number, d: number) {
  const x = (c: number) => Math.tan(-((c / v.cols) * 2 - 1) * (v.hRad / 2)) * d;
  const y = (r: number) => Math.tan((1 - (r / v.rows) * 2) * (v.vRad / 2)) * d;
  return { x0: x(col), x1: x(col + 1), y0: y(row), y1: y(row + 1) };
}

const tmpObj = new THREE.Object3D();
const tmpCol = new THREE.Color();

function zoneSelection(v: LatticeView, i: number): SceneSelection {
  const z = v.zones[i];
  const r = z?.rangeM ?? null;
  return { kind: 'zone', index: i, row: Math.floor(i / v.cols), col: i % v.cols, rangeMm: r === null ? null : Math.round(r * 1000), t: v.t, valid: r !== null };
}

function Lattice({ v, theme, visible, selection, select }: { v: LatticeView } & Pick<RendererProps, 'theme' | 'visible' | 'selection' | 'select'>) {
  const n = v.rows * v.cols;
  const tiles = useRef<THREE.InstancedMesh>(null);
  const hits = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const rayGeom = useMemo(() => new THREE.BufferGeometry(), []);
  const hatchGeom = useMemo(() => new THREE.BufferGeometry(), []);
  useLayoutEffect(() => () => { rayGeom.dispose(); hatchGeom.dispose(); }, [rayGeom, hatchGeom]);
  const [ox, oy, oz] = v.origin;
  const originV = useMemo(() => new THREE.Vector3(ox, oy, oz), [ox, oy, oz]);

  useLayoutEffect(() => {
    const t = tiles.current;
    const h = hits.current;
    if (!t || !h) return;
    const accent = new THREE.Color(theme.accent);
    const far = new THREE.Color(theme.dark ? theme.bench : theme.bg);
    const rays: number[] = [];
    const hatch: number[] = [];
    const zoneAng = v.hRad / v.cols;
    for (let i = 0; i < n; i++) {
      const z = v.zones[i];
      if (z?.point && z.rangeM !== null) {
        const size = 2 * z.rangeM * Math.tan(zoneAng / 2) * 0.72;
        tmpObj.position.set(z.point[0], z.point[1], z.point[2]);
        tmpObj.lookAt(originV);
        tmpObj.scale.set(size, size, Math.max(0.003, size * 0.08));
        tmpObj.updateMatrix();
        t.setMatrixAt(i, tmpObj.matrix);
        // Nearer returns read stronger; the hue stays the single measured-signal accent.
        t.setColorAt(i, tmpCol.copy(accent).lerp(far, Math.min(1, z.rangeM / v.depth) * 0.45));
        h.setMatrixAt(i, tmpObj.matrix);
        rays.push(ox, oy, oz, z.point[0], z.point[1], z.point[2]);
      } else {
        tmpObj.scale.set(0, 0, 0);
        tmpObj.updateMatrix();
        t.setMatrixAt(i, tmpObj.matrix);
        // Invalid zone: an explicitly empty, hatched cell on the far plane. Never filled.
        const c = cellCorners(v, Math.floor(i / v.cols), i % v.cols, v.depth);
        const ix = (c.x1 - c.x0) * 0.08;
        const iy = (c.y1 - c.y0) * 0.08;
        const x0 = ox + c.x0 + ix, x1 = ox + c.x1 - ix, y0 = oy + c.y0 + iy, y1 = oy + c.y1 - iy, zz = oz + v.depth;
        hatch.push(x0, y0, zz, x1, y0, zz, x1, y0, zz, x1, y1, zz, x1, y1, zz, x0, y1, zz, x0, y1, zz, x0, y0, zz);
        for (const f of [0.34, 0.67]) {
          hatch.push(x0 + (x1 - x0) * f, y1, zz, x0, y1 + (y0 - y1) * f, zz);
          hatch.push(x1, y1 + (y0 - y1) * f, zz, x0 + (x1 - x0) * f, y0, zz);
        }
        hatch.push(x1, y1, zz, x0, y0, zz);
        tmpObj.position.set((x0 + x1) / 2, (y0 + y1) / 2, zz);
        tmpObj.rotation.set(0, 0, 0);
        tmpObj.scale.set(Math.abs(x1 - x0), Math.abs(y1 - y0), 0.002);
        tmpObj.updateMatrix();
        h.setMatrixAt(i, tmpObj.matrix);
      }
    }
    t.instanceMatrix.needsUpdate = true;
    if (t.instanceColor) t.instanceColor.needsUpdate = true;
    h.instanceMatrix.needsUpdate = true;
    t.computeBoundingSphere();
    h.computeBoundingSphere();
    rayGeom.setAttribute('position', new THREE.Float32BufferAttribute(rays, 3));
    hatchGeom.setAttribute('position', new THREE.Float32BufferAttribute(hatch, 3));
    invalidate();
  }, [v, n, theme, rayGeom, hatchGeom, invalidate, originV, ox, oy, oz]);

  const sel = selection?.kind === 'zone' ? selection : null;
  const selInfo = useMemo(() => {
    if (!sel || sel.index >= n) return null;
    const z = v.zones[sel.index];
    if (z?.point && z.rangeM !== null) {
      const half = z.rangeM * Math.tan(v.hRad / v.cols / 2) * 0.52;
      const p = new THREE.Vector3(...z.point);
      const m = new THREE.Matrix4().lookAt(p, originV, new THREE.Vector3(0, 1, 0));
      const ax = new THREE.Vector3().setFromMatrixColumn(m, 0).multiplyScalar(half);
      const ay = new THREE.Vector3().setFromMatrixColumn(m, 1).multiplyScalar(half);
      const c = (sx: number, sy: number) => p.clone().addScaledVector(ax, sx).addScaledVector(ay, sy).toArray() as V3;
      return { r: z.rangeM, at: z.point, ring: [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1), c(-1, -1)] };
    }
    const k = cellCorners(v, sel.row, sel.col, v.depth);
    const zz = oz + v.depth;
    const P = (x: number, y: number): V3 => [ox + x, oy + y, zz];
    return { r: null, at: P((k.x0 + k.x1) / 2, (k.y0 + k.y1) / 2), ring: [P(k.x0, k.y0), P(k.x1, k.y0), P(k.x1, k.y1), P(k.x0, k.y1), P(k.x0, k.y0)] };
  }, [sel, n, v, originV, ox, oy, oz]);

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.instanceId !== undefined) select(zoneSelection(v, e.instanceId));
  };
  const showZones = visible.zones !== false;

  return (
    <group>
      <instancedMesh ref={tiles} args={[undefined, undefined, n]} visible={showZones} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <lineSegments geometry={rayGeom} visible={showZones}>
        <lineBasicMaterial color={theme.accent} transparent opacity={0.2} />
      </lineSegments>
      <lineSegments geometry={hatchGeom} visible={visible.invalid !== false}>
        <lineBasicMaterial color={theme.muted} transparent opacity={0.75} />
      </lineSegments>
      <instancedMesh
        ref={hits}
        args={[undefined, undefined, n]}
        onClick={onClick}
        onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { document.body.style.cursor = ''; }}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </instancedMesh>
      {selInfo ? (
        <group>
          <EvidenceLine points={selInfo.ring} evidence="measured" color={theme.ink} width={1.6} />
        </group>
      ) : null}
    </group>
  );
}

function Frustum({ v, theme }: { v: LatticeView; theme: RendererProps['theme'] }) {
  const D = v.depth;
  const hx = Math.tan(v.hRad / 2) * D;
  const hy = Math.tan(v.vRad / 2) * D;
  const [ox, oy, oz] = v.origin;
  const corners = useMemo<V3[]>(() => [[ox + hx, oy + hy, oz + D], [ox - hx, oy + hy, oz + D], [ox - hx, oy - hy, oz + D], [ox + hx, oy - hy, oz + D]], [ox, oy, oz, hx, hy, D]);
  const faces = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    for (let i = 0; i < 4; i++) pos.push(ox, oy, oz, ...corners[i]!, ...corners[(i + 1) % 4]!);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [corners, ox, oy, oz]);
  useLayoutEffect(() => () => faces.dispose(), [faces]);
  const grid = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    if (v.mode === 'zones') {
      for (let i = 1; i < v.cols; i++) {
        const c = cellCorners(v, 0, i, D);
        pos.push(ox + c.x0, oy - hy, oz + D, ox + c.x0, oy + hy, oz + D);
      }
      for (let i = 1; i < v.rows; i++) {
        const c = cellCorners(v, i, 0, D);
        pos.push(ox - hx, oy + c.y0, oz + D, ox + hx, oy + c.y0, oz + D);
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [v, D, hx, hy, ox, oy, oz]);
  useLayoutEffect(() => () => grid.dispose(), [grid]);
  const fovDeg = Math.round((v.hRad * 180) / Math.PI);
  return (
    <group>
      <mesh geometry={faces}>
        <meshBasicMaterial color={theme.accent} transparent opacity={theme.dark ? 0.05 : 0.04} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {corners.map((p, i) => (
        <EvidenceLine key={i} points={[v.origin, p]} evidence="illustrative" color={theme.muted} opacity={0.85} />
      ))}
      <EvidenceLine points={[...corners, corners[0]!]} evidence="illustrative" color={theme.muted} opacity={0.85} />
      <lineSegments geometry={grid}>
        <lineBasicMaterial color={theme.muted} transparent opacity={0.16} />
      </lineSegments>
      <Label position={corners[1]!} variant="plain">{`${fovDeg}°`}</Label>
    </group>
  );
}

function Nearest({ v, theme }: { v: LatticeView; theme: RendererProps['theme'] }) {
  const node = v.planeNode;
  const ok = node?.status === 'ok' && node.transform;
  const r = ok && typeof node.params.rangeM === 'number' ? node.params.rangeM : null;
  const [ox, oy, oz] = v.origin;
  if (!ok || r === null) {
    return (
      <Label position={[ox, oy + 0.04, oz + 0.25]} variant="ghost">
        <b>No target in range</b><br /><small>Nearest target only (zones need streaming firmware)</small>
      </Label>
    );
  }
  const w = typeof node.params.widthM === 'number' ? node.params.widthM / 2 : 0.1;
  const h = typeof node.params.heightM === 'number' ? node.params.heightM / 2 : 0.1;
  const z = oz + r;
  const rect: V3[] = [[ox + w, oy + h, z], [ox - w, oy + h, z], [ox - w, oy - h, z], [ox + w, oy - h, z], [ox + w, oy + h, z]];
  return (
    <group>
      <EvidenceLine points={[v.origin, [ox, oy, z]]} evidence={node.evidence} color={theme.accent} />
      <EvidenceLine points={rect} evidence={node.evidence} color={theme.accent} opacity={0.5} width={1.2} />
      <mesh position={[ox, oy, z]}>
        <ringGeometry args={[0.008, 0.013, 40]} />
        <meshBasicMaterial color={theme.accent} side={THREE.DoubleSide} />
      </mesh>
      <Label position={[ox, oy + 0.02, z]} variant="accent">
        <b>{fmtMm(r)}</b><br /><small>Nearest target only (zones need streaming firmware)</small>
      </Label>
    </group>
  );
}

function TofScene({ state, template, theme, visible, selection, select }: RendererProps) {
  const v = useMemo(() => readLattice(state, template), [state, template]);
  return (
    <group>
      {visible.apparatus !== false ? (
        <SensorRig state={state} theme={theme} selected={selection?.kind === 'apparatus'} onSelect={() => select({ kind: 'apparatus', id: 'distance_sensor' })} />
      ) : null}
      {visible.fov !== false ? <Frustum v={v} theme={theme} /> : null}
      {v.mode === 'zones' ? <Lattice v={v} theme={theme} visible={visible} selection={selection} select={select} /> : null}
      {v.mode === 'zones' ? <GapMarker template={template} node={v.zonesNode} offset={[0, 0.12, 0.3]} /> : null}
      {v.mode === 'nearest' && visible.nearest !== false ? <Nearest v={v} theme={theme} /> : null}
    </group>
  );
}

function ZoneOverlay({ state, template, visible, selection, select }: OverlayProps) {
  const v = useMemo(() => readLattice(state, template), [state, template]);
  if (v.mode !== 'zones') return null;
  const sel = selection?.kind === 'zone' ? selection : null;
  const selR = sel ? v.zones[sel.index]?.rangeM ?? null : null;
  const n = v.rows * v.cols;
  const onKey = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    const moves: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    const nr = Math.min(v.rows - 1, Math.max(0, Math.floor(i / v.cols) + m[0]));
    const nc = Math.min(v.cols - 1, Math.max(0, (i % v.cols) + m[1]));
    const j = nr * v.cols + nc;
    (e.currentTarget.parentElement?.children[j] as HTMLButtonElement | undefined)?.focus();
    select(zoneSelection(v, j));
  };
  const focusIndex = sel ? sel.index : 0;
  return (
    <>
      {visible.zones !== false ? (
        <div className="tg-scene__panel tg-scene__zonemap">
          <div className="tg-scene__zonemap-grid" role="group" aria-label="Zones, seen from behind the sensor" style={{ gridTemplateColumns: `repeat(${v.cols}, 15px)` }}>
            {Array.from({ length: n }, (_, i) => {
              const r = v.zones[i]?.rangeM ?? null;
              return (
                <button
                  key={i}
                  type="button"
                  className="tg-scene__zone"
                  data-valid={r !== null}
                  aria-pressed={sel?.index === i}
                  aria-label={`Row ${Math.floor(i / v.cols) + 1}, column ${(i % v.cols) + 1}: ${r === null ? 'no return' : fmtMm(r)}`}
                  tabIndex={i === focusIndex ? 0 : -1}
                  style={r !== null ? { opacity: 1 - Math.min(1, r / v.depth) * 0.6 } : undefined}
                  onClick={() => select(zoneSelection(v, i))}
                  onKeyDown={(e) => onKey(e, i)}
                />
              );
            })}
          </div>
          <div className="tg-scene__zonemap-caption">Sensor's view</div>
        </div>
      ) : null}
      {sel ? (
        <div className="tg-scene__panel tg-scene__readout" role="status">
          <span className="tg-k">Zone</span><b>{`${sel.row + 1}, ${sel.col + 1}`}</b>
          <span className="tg-sep">|</span>
          <b>{selR === null ? 'No return' : fmtMm(selR)}</b>
          <span className="tg-sep">|</span>
          <span className="tg-k">at</span><b>{fmtT(v.t)}</b>
          <span className="tg-sep">|</span>
          <b>{selR === null ? 'Invalid' : 'Valid'}</b>
        </div>
      ) : null}
    </>
  );
}

function layers(state: SceneState): LayerDef[] {
  const out: LayerDef[] = [
    { id: 'apparatus', label: 'Board and sensor', evidence: 'illustrative' },
    { id: 'fov', label: 'Field of view', evidence: 'illustrative' },
  ];
  const zn = state.nodes['zone-points'];
  const pn = state.nodes['target-plane'];
  if (zn && zn.status !== 'unbound') {
    out.push({ id: 'zones', label: 'Zone ranges', evidence: zn.evidence });
    out.push({ id: 'invalid', label: 'No return', evidence: zn.evidence });
  } else if (pn && pn.status !== 'unbound') {
    out.push({ id: 'nearest', label: 'Nearest target', evidence: pn.evidence });
  }
  return out;
}

export const tofLattice: TemplateRenderer = {
  title: 'Distance lattice',
  layers,
  camera: { position: [1.12, 0.78, -0.95], target: [-0.16, 0.22, 0.66], fov: 42 },
  gridCell: 0.1,
  apparatus: (state) => {
    const zones = state.nodes['zone-points'] && state.nodes['zone-points'].status !== 'unbound';
    return {
      id: 'distance_sensor',
      label: 'Distance sensor (VL53L5CX)',
      measures: zones
        ? 'Distance from sensor window to nearest surface, per zone (8 × 8)'
        : 'Distance to nearest target in view',
      unit: 'mm',
      range: '20–4000 mm, 45° field of view',
      calibration: 'uncalibrated',
      ...(zones ? { note: 'Zone directions are nominal.' } : {}),
    };
  },
  Scene: TofScene,
  Overlay: ZoneOverlay,
};
