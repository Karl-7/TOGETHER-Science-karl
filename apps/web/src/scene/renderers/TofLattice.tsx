// tof-lattice, the 64-pixel lab: the board on its stand, the documented field of view, and the 8 × 8 zones as
// discrete sample cells. Each zone's range is a measured length along its ray; the cell's position in space is
// derived from the nominal zone model. Invalid zones are drawn as explicit empty cells, never filled.
import { useLayoutEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import * as THREE from 'three';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { TOF_LATTICE, VIRTUAL_DEMO_SETUP, nominalZoneDirection, virtualZoneDemo, type NodeState, type SceneTemplate } from '@together/scene';
import { GapMarker, SensorRig, gapText } from '../apparatus/SensorRig';
import { EvidenceLine, Label, fmtMm, fmtT } from '../primitives';
import type { LayerDef, SceneSelection, SceneState } from '../types';
import type { InspectProps, OverlayProps, RendererProps, TemplateRenderer } from './contract';

type V3 = [number, number, number];

interface Zone {
  index: number;
  row: number;
  col: number;
  point: V3 | null;
  rangeM: number | null;
}

export interface LatticeView {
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
  valid: number;
  nearestM: number | null;
}

const stepDepth = (m: number) => Math.min(4.25, Math.max(0.6, Math.ceil((m * 1.12) / 0.25) * 0.25));
const deg = (r: number) => (r * 180) / Math.PI;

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
    let min = Infinity;
    let valid = 0;
    if (zonesNode.status === 'ok' && zonesNode.data?.type === 'points') {
      for (const p of zonesNode.data.points) {
        const z = zones[p.index];
        if (!z) continue;
        z.point = p.point as V3;
        z.rangeM = Math.hypot(p.point[0] - origin[0], p.point[1] - origin[1], p.point[2] - origin[2]);
        if (z.rangeM > max) max = z.rangeM;
        if (z.rangeM < min) min = z.rangeM;
        valid++;
      }
    }
    return { ...base, mode: 'zones', zones, t: zt?.sampleT, depth: stepDepth(max || 1), valid, nearestM: Number.isFinite(min) ? min : null };
  }
  if (planeNode && planeNode.status !== 'unbound') {
    const r = typeof planeNode.params.rangeM === 'number' && planeNode.status === 'ok' ? planeNode.params.rangeM : null;
    return { ...base, mode: 'nearest', zones: [], t: state.targets.minDistance?.sampleT, depth: stepDepth(Math.max(r ?? 0, VIRTUAL_DEMO_SETUP.wallMm / 1000)), valid: 0, nearestM: r };
  }
  return { ...base, mode: 'none', zones: [], depth: 1, valid: 0, nearestM: null };
}

/** Corners of a zone cell on the plane at depth d along the boresight (sensor frame, +x left). */
function cellCorners(v: Pick<LatticeView, 'rows' | 'cols' | 'hRad' | 'vRad'>, row: number, col: number, d: number) {
  const x = (c: number) => Math.tan(-((c / v.cols) * 2 - 1) * (v.hRad / 2)) * d;
  const y = (r: number) => Math.tan((1 - (r / v.rows) * 2) * (v.vRad / 2)) * d;
  return { x0: x(col), x1: x(col + 1), y0: y(row), y1: y(row + 1) };
}

function rayAngles(row: number, col: number, rows: number, cols: number, template: SceneTemplate) {
  const d = nominalZoneDirection(row, col, rows, cols, template.fov);
  return { azimuthDeg: deg(Math.atan2(d[0], d[2])), elevationDeg: deg(Math.atan2(d[1], Math.hypot(d[0], d[2]))) };
}

function zoneSelection(v: LatticeView, i: number, template: SceneTemplate, virtualGrid?: Array<number | null>): SceneSelection {
  const row = Math.floor(i / v.cols);
  const col = i % v.cols;
  const ray = rayAngles(row, col, v.rows, v.cols, template);
  if (virtualGrid) {
    const r = virtualGrid[i] ?? null;
    return { kind: 'zone', index: i, row, col, rangeMm: r, valid: r !== null, ray, virtual: true };
  }
  const z = v.zones[i];
  const r = z?.rangeM ?? null;
  return {
    kind: 'zone', index: i, row, col, rangeMm: r === null ? null : Math.round(r * 1000), t: v.t, valid: r !== null, ray,
    ...(z?.point ? { pointMm: z.point.map((c) => Math.round(c * 1000)) as [number, number, number] } : {}),
  };
}

const tmpObj = new THREE.Object3D();
const tmpCol = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Measured zones: rays (measured length), cells (derived position), explicit empty cells, optional surface. */
function Lattice({ v, theme, visible, selection, select, template, compact }: { v: LatticeView } & Pick<RendererProps, 'theme' | 'visible' | 'selection' | 'select' | 'template' | 'compact'>) {
  const n = v.rows * v.cols;
  const tiles = useRef<THREE.InstancedMesh>(null);
  const hits = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const geo = useMemo(() => ({ rays: new THREE.BufferGeometry(), hatch: new THREE.BufferGeometry(), surface: new THREE.BufferGeometry() }), []);
  useLayoutEffect(() => () => { geo.rays.dispose(); geo.hatch.dispose(); geo.surface.dispose(); }, [geo]);
  const [ox, oy, oz] = v.origin;
  const originV = useMemo(() => new THREE.Vector3(ox, oy, oz), [ox, oy, oz]);

  useLayoutEffect(() => {
    const t = tiles.current;
    const h = hits.current;
    if (!t || !h) return;
    const near = new THREE.Color(theme.accent);
    const far = new THREE.Color(theme.dark ? '#1c2a3d' : '#cfdcf2');
    const rays: number[] = [];
    const hatch: number[] = [];
    const zoneAng = v.hRad / v.cols;
    for (let i = 0; i < n; i++) {
      const z = v.zones[i];
      if (z?.point && z.rangeM !== null) {
        const size = 2 * z.rangeM * Math.tan(zoneAng / 2) * 0.84;
        tmpObj.position.set(z.point[0], z.point[1], z.point[2]);
        tmpObj.lookAt(originV);
        tmpObj.scale.set(size, size, Math.max(0.003, size * 0.06));
        tmpObj.updateMatrix();
        t.setMatrixAt(i, tmpObj.matrix);
        // One hue for the measured signal; nearer returns read stronger.
        t.setColorAt(i, tmpCol.copy(near).lerp(far, Math.min(1, z.rangeM / v.depth) * 0.7));
        h.setMatrixAt(i, tmpObj.matrix);
        rays.push(ox, oy, oz, z.point[0], z.point[1], z.point[2]);
      } else {
        tmpObj.scale.set(0, 0, 0);
        tmpObj.updateMatrix();
        t.setMatrixAt(i, tmpObj.matrix);
        // No valid return: an explicit empty, hatched cell on the reference plane. Never filled.
        const c = cellCorners(v, Math.floor(i / v.cols), i % v.cols, v.depth);
        const ix = (c.x1 - c.x0) * 0.08;
        const iy = (c.y1 - c.y0) * 0.08;
        const x0 = ox + c.x0 + ix, x1 = ox + c.x1 - ix, y0 = oy + c.y0 + iy, y1 = oy + c.y1 - iy, zz = oz + v.depth;
        hatch.push(x0, y0, zz, x1, y0, zz, x1, y0, zz, x1, y1, zz, x1, y1, zz, x0, y1, zz, x0, y1, zz, x0, y0, zz);
        hatch.push(x1, y1, zz, x0, y0, zz, x0, y1, zz, x1, y0, zz);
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
    geo.rays.setAttribute('position', new THREE.Float32BufferAttribute(rays, 3));
    geo.hatch.setAttribute('position', new THREE.Float32BufferAttribute(hatch, 3));
    // Explanatory surface: only between four neighbouring valid zones; never across an empty zone.
    const surf: number[] = [];
    const P = (r: number, c: number) => v.zones[r * v.cols + c]?.point ?? null;
    for (let r = 0; r < v.rows - 1; r++) {
      for (let c = 0; c < v.cols - 1; c++) {
        const a = P(r, c), b = P(r, c + 1), d = P(r + 1, c), e = P(r + 1, c + 1);
        if (!a || !b || !d || !e) continue;
        surf.push(...a, ...b, ...b, ...e, ...e, ...d, ...d, ...a);
      }
    }
    geo.surface.setAttribute('position', new THREE.Float32BufferAttribute(surf, 3));
    invalidate();
  }, [v, n, theme, geo, invalidate, originV, ox, oy, oz]);

  const sel = selection?.kind === 'zone' && !selection.virtual ? selection : null;
  const selInfo = useMemo(() => {
    if (!sel || sel.index >= n) return null;
    const z = v.zones[sel.index];
    if (z?.point && z.rangeM !== null) {
      const half = z.rangeM * Math.tan(v.hRad / v.cols / 2) * 0.5;
      const p = new THREE.Vector3(...z.point);
      const m = new THREE.Matrix4().lookAt(p, originV, UP);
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
    if (e.instanceId !== undefined) select(zoneSelection(v, e.instanceId, template));
  };
  const showZones = visible.zones !== false;
  const showRays = visible.rays !== false;

  return (
    <group>
      <instancedMesh ref={tiles} args={[undefined, undefined, n]} visible={showZones} castShadow frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.55} metalness={0} envMapIntensity={0.6} />
      </instancedMesh>
      <lineSegments geometry={geo.rays} visible={showRays}>
        <lineBasicMaterial color={theme.accent} transparent opacity={theme.dark ? 0.32 : 0.26} />
      </lineSegments>
      <lineSegments geometry={geo.hatch} visible={visible.invalid !== false}>
        <lineBasicMaterial color={theme.muted} transparent opacity={0.8} />
      </lineSegments>
      {visible.surface ? (
        <lineSegments geometry={geo.surface} onUpdate={(o) => (o as THREE.LineSegments).computeLineDistances()}>
          <lineDashedMaterial color={theme.ink} dashSize={0.006} gapSize={0.008} transparent opacity={0.6} />
        </lineSegments>
      ) : null}
      <instancedMesh
        ref={hits}
        args={[undefined, undefined, n]}
        frustumCulled={false}
        onClick={onClick}
        onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { document.body.style.cursor = ''; }}
        userData={{ noFit: true }}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </instancedMesh>
      {selInfo ? (
        <group userData={{ noFit: true }}>
          <EvidenceLine points={[v.origin, selInfo.at]} evidence="measured" color={theme.ink} width={2.2} />
          <EvidenceLine points={selInfo.ring} evidence="measured" color={theme.ink} width={2} />
          {!compact ? (
            <Label position={selInfo.at} variant={selInfo.r === null ? 'ghost' : 'accent'}>
              {selInfo.r === null ? 'No return' : <b>{fmtMm(selInfo.r)}</b>}
            </Label>
          ) : null}
        </group>
      ) : null}
    </group>
  );
}

function Frustum({ v, theme, emphasis }: { v: LatticeView; theme: RendererProps['theme']; emphasis: boolean }) {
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
    for (let i = 1; i < v.cols; i++) {
      const c = cellCorners(v, 0, i, D);
      pos.push(ox + c.x0, oy - hy, oz + D, ox + c.x0, oy + hy, oz + D);
    }
    for (let i = 1; i < v.rows; i++) {
      const c = cellCorners(v, i, 0, D);
      pos.push(ox - hx, oy + c.y0, oz + D, ox + hx, oy + c.y0, oz + D);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [v, D, hx, hy, ox, oy, oz]);
  useLayoutEffect(() => () => grid.dispose(), [grid]);
  const fovDeg = Math.round(deg(v.hRad));
  const op = emphasis ? 1 : 0.75;
  return (
    <group userData={{ noFit: true }}>
      <mesh geometry={faces} renderOrder={-1}>
        <meshBasicMaterial color={theme.accent} transparent opacity={theme.dark ? 0.045 : 0.035} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {corners.map((p, i) => (
        <EvidenceLine key={i} points={[v.origin, p]} evidence="illustrative" color={theme.muted} opacity={op} width={emphasis ? 2 : undefined} />
      ))}
      <EvidenceLine points={[...corners, corners[0]!]} evidence="illustrative" color={theme.muted} opacity={op} />
      <lineSegments geometry={grid}>
        <lineBasicMaterial color={theme.muted} transparent opacity={0.14} />
      </lineSegments>
      <Label position={corners[1]!} variant="plain">{`${fovDeg}° × ${Math.round(deg(v.vRad))}° · ${(D * 1000).toFixed(0)} mm`}</Label>
    </group>
  );
}

/** Scalar firmware: the measured nearest distance, plus a separately labelled virtual 64-zone demonstration. */
function Nearest({ v, theme, visible, compact, template, select, selection }: { v: LatticeView } & Pick<RendererProps, 'theme' | 'visible' | 'compact' | 'template' | 'select' | 'selection'>) {
  const node = v.planeNode;
  const ok = node?.status === 'ok' && node.transform;
  const r = ok && typeof node.params.rangeM === 'number' ? node.params.rangeM : null;
  const [ox, oy, oz] = v.origin;
  const demo = useMemo(() => virtualZoneDemo(v.rows, v.cols), [v.rows, v.cols]);
  const demoGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const zoneAng = v.hRad / v.cols;
    for (let i = 0; i < demo.values.length; i++) {
      const mm = demo.values[i];
      if (mm === null || mm === undefined) continue;
      const row = Math.floor(i / v.cols);
      const col = i % v.cols;
      const d = nominalZoneDirection(row, col, v.rows, v.cols, template.fov);
      const m = mm / 1000;
      const p: V3 = [ox + d[0] * m, oy + d[1] * m, oz + d[2] * m];
      const s = m * Math.tan(zoneAng / 2) * 0.8;
      // Hollow square facing the sensor (approximately; the cell is small).
      pos.push(p[0] - s, p[1] - s, p[2], p[0] + s, p[1] - s, p[2], p[0] + s, p[1] - s, p[2], p[0] + s, p[1] + s, p[2]);
      pos.push(p[0] + s, p[1] + s, p[2], p[0] - s, p[1] + s, p[2], p[0] - s, p[1] + s, p[2], p[0] - s, p[1] - s, p[2]);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [demo, v.rows, v.cols, v.hRad, template.fov, ox, oy, oz]);
  useLayoutEffect(() => () => demoGeo.dispose(), [demoGeo]);
  const sel = selection?.kind === 'zone' && selection.virtual ? selection : null;
  void select;
  const w = typeof node?.params.widthM === 'number' ? node.params.widthM / 2 : 0.1;
  const h = typeof node?.params.heightM === 'number' ? node.params.heightM / 2 : 0.1;
  return (
    <group>
      {visible.demo !== false ? (
        <group userData={{ noFit: true }}>
          <lineSegments geometry={demoGeo} onUpdate={(o) => (o as THREE.LineSegments).computeLineDistances()}>
            <lineDashedMaterial color={theme.muted} dashSize={0.004} gapSize={0.006} transparent opacity={sel ? 0.5 : 0.85} />
          </lineSegments>
          <Label position={[ox - 0.18, oy + 0.2, oz + VIRTUAL_DEMO_SETUP.boxMm / 1000]} variant="dotted">
            <b>Virtual demonstration</b>{compact ? null : <><br /><small>64 zones of a made-up wall and box. Not measured.</small></>}
          </Label>
        </group>
      ) : null}
      {visible.nearest !== false ? (
        !ok || r === null ? (
          <Label position={[ox, oy + 0.05, oz + 0.3]} variant="ghost">
            <b>{gapText(node) ?? 'No target in range'}</b>
          </Label>
        ) : (
          <group>
            <EvidenceLine points={[v.origin, [ox, oy, oz + r]]} evidence={node!.evidence} color={theme.accent} />
            <EvidenceLine points={[[ox + w, oy + h, oz + r], [ox - w, oy + h, oz + r], [ox - w, oy - h, oz + r], [ox + w, oy - h, oz + r], [ox + w, oy + h, oz + r]]} evidence={node!.evidence} color={theme.accent} width={1.6} />
            <mesh position={[ox, oy, oz + r]}>
              <planeGeometry args={[w * 2, h * 2]} />
              <meshBasicMaterial color={theme.accent} transparent opacity={0.08} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
            <Label position={[ox + w, oy + h, oz + r]} variant="accent">
              <b>{fmtMm(r)}</b>{compact ? null : <><br /><small>Nearest distance, one number for the whole view</small></>}
            </Label>
          </group>
        )
      ) : null}
    </group>
  );
}

function TofScene({ state, template, theme, visible, selection, select, highlight, compact }: RendererProps) {
  const v = useMemo(() => readLattice(state, template), [state, template]);
  const hl = highlight?.toLowerCase() ?? '';
  return (
    <group>
      {visible.apparatus !== false ? (
        <SensorRig state={state} theme={theme} selected={selection?.kind === 'apparatus' || hl === 'sensor'} onSelect={() => select({ kind: 'apparatus', id: 'distance_sensor' })} />
      ) : null}
      {visible.fov !== false ? <Frustum v={v} theme={theme} emphasis={hl === 'fov' || hl === 'field-of-view'} /> : null}
      {v.mode === 'zones' ? <Lattice v={v} theme={theme} visible={visible} selection={selection} select={select} template={template} compact={compact} /> : null}
      {v.mode === 'zones' ? <GapMarker template={template} node={v.zonesNode} offset={[0, 0.12, 0.3]} /> : null}
      {v.mode === 'nearest' ? <Nearest v={v} theme={theme} visible={visible} compact={compact} template={template} select={select} selection={selection} /> : null}
    </group>
  );
}

/** The sensor's own numbers: an 8 × 8 grid in mm as seen looking out along the boresight. */
function RawGrid({ state, template, selection, select }: OverlayProps) {
  const v = useMemo(() => readLattice(state, template), [state, template]);
  const demo = useMemo(() => (v.mode === 'nearest' ? virtualZoneDemo(v.rows, v.cols).values : null), [v.mode, v.rows, v.cols]);
  const n = v.rows * v.cols;
  const sel = selection?.kind === 'zone' ? selection : null;
  const focusIndex = sel ? sel.index : 0;
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const moves: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    const nr = Math.min(v.rows - 1, Math.max(0, Math.floor(i / v.cols) + m[0]));
    const nc = Math.min(v.cols - 1, Math.max(0, (i % v.cols) + m[1]));
    const j = nr * v.cols + nc;
    (e.currentTarget.parentElement?.children[j] as HTMLButtonElement | undefined)?.focus();
    select(zoneSelection(v, j, template, demo ?? undefined));
  };
  if (v.mode === 'none') return <p className="tg-raw__note">No zone data is bound to this scene.</p>;
  const gap = v.mode === 'zones' ? gapText(v.zonesNode) : null;
  return (
    <div className="tg-raw">
      {v.mode === 'nearest' ? (
        <p className="tg-raw__scalar">
          {v.nearestM !== null ? <><b>{fmtMm(v.nearestM)}</b><br />Nearest distance. This firmware reports one number, not 64 zones.</> : 'No reading. This firmware reports one nearest distance, not 64 zones.'}
        </p>
      ) : null}
      <div className="tg-raw__caption">
        <span>{v.mode === 'nearest' ? 'Virtual demonstration · not measured' : `Sensor's view · mm`}</span>
        <span>{v.mode === 'zones' ? (gap ?? `${v.valid} of ${n} valid · ${fmtT(v.t)}`) : 'Wall and box, made up'}</span>
      </div>
      <div className="tg-raw__grid" role="group" aria-label={v.mode === 'nearest' ? 'Virtual 8 by 8 demonstration, not measured' : 'Zone readings in millimetres, row 1 at the top'} style={{ ['--cols' as string]: v.cols }}>
        {Array.from({ length: n }, (_, i) => {
          const row = Math.floor(i / v.cols) + 1;
          const col = (i % v.cols) + 1;
          if (demo) {
            const mm = demo[i] ?? null;
            return (
              <button key={i} type="button" className="tg-raw__cell" data-virtual="true" aria-pressed={sel?.index === i}
                aria-label={`Row ${row}, column ${col}: ${mm} mm, virtual, not measured`} tabIndex={i === focusIndex ? 0 : -1}
                onClick={() => select(zoneSelection(v, i, template, demo))} onKeyDown={(e) => onKey(e, i)}>
                {mm}
              </button>
            );
          }
          const r = v.zones[i]?.rangeM ?? null;
          const k = r === null ? 0 : 92 - 72 * Math.min(1, r / v.depth);
          return (
            <button key={i} type="button" className="tg-raw__cell" data-valid={r !== null} data-strong={k > 55} aria-pressed={sel?.index === i}
              aria-label={`Row ${row}, column ${col}: ${r === null ? 'no valid return' : fmtMm(r)}`} tabIndex={i === focusIndex ? 0 : -1}
              style={r !== null ? { ['--k' as string]: `${k.toFixed(0)}%` } : undefined}
              onClick={() => select(zoneSelection(v, i, template))} onKeyDown={(e) => onKey(e, i)}>
              {r === null ? '—' : Math.round(r * 1000)}
            </button>
          );
        })}
      </div>
      {v.mode === 'zones' ? <p className="tg-raw__note">— no valid return, left blank on purpose</p> : null}
    </div>
  );
}

function Readout({ state, template }: OverlayProps) {
  const v = useMemo(() => readLattice(state, template), [state, template]);
  if (v.mode !== 'zones' || v.zonesNode?.status !== 'ok') return null;
  return <span className="tg-scene__chip tg-scene__chip--muted">{`${v.valid}/${v.rows * v.cols} zones · ${fmtT(v.t)}`}</span>;
}

function Inspect({ selection }: InspectProps) {
  if (selection.kind !== 'zone') return null;
  const s = selection;
  return (
    <>
      <dl>
        <dt>{s.virtual ? 'Virtual value' : 'Raw reading'}</dt>
        <dd className="is-strong">{s.rangeMm === null ? 'No return' : `${s.rangeMm} mm`}</dd>
        <dt>Status</dt><dd>{s.virtual ? 'Not measured' : s.valid ? 'Valid' : 'No valid return'}</dd>
        {!s.virtual ? (<><dt>Frame time</dt><dd>{fmtT(s.t)}</dd></>) : null}
        {s.ray ? (<><dt>Ray (nominal)</dt><dd>{`${s.ray.azimuthDeg >= 0 ? '+' : '−'}${Math.abs(s.ray.azimuthDeg).toFixed(1)}° az, ${s.ray.elevationDeg >= 0 ? '+' : '−'}${Math.abs(s.ray.elevationDeg).toFixed(1)}° el`}</dd></>) : null}
        {s.pointMm ? (<><dt>Point (derived)</dt><dd>{`${s.pointMm[0]}, ${s.pointMm[1]}, ${s.pointMm[2]} mm`}</dd></>) : null}
      </dl>
      <p>
        {s.virtual
          ? 'From the made-up wall and box. This firmware does not report zones.'
          : s.valid
            ? 'The reading is measured. Its point in space assumes the nominal zone direction (not calibrated).'
            : 'Too little light came back from this zone. It stays blank; it is not zero and not far away.'}
      </p>
    </>
  );
}

function layers(state: SceneState): LayerDef[] {
  const out: LayerDef[] = [
    { id: 'apparatus', label: 'Board and sensor', evidence: 'illustrative' },
    { id: 'fov', label: 'Field of view', evidence: 'illustrative', note: 'Datasheet 45° × 45°, not calibrated' },
  ];
  const zn = state.nodes['zone-points'];
  const pn = state.nodes['target-plane'];
  if (zn && zn.status !== 'unbound') {
    out.push({ id: 'rays', label: 'Zone ranges', evidence: zn.evidence });
    out.push({ id: 'zones', label: 'Zone points', evidence: zn.evidence === 'measured' ? 'derived' : zn.evidence, note: 'Placed along nominal zone directions' });
    out.push({ id: 'invalid', label: 'No valid return', evidence: zn.evidence });
    out.push({ id: 'surface', label: 'Surface between zones', evidence: 'illustrative', note: 'Explanation only, never exported', defaultOff: true });
  } else if (pn && pn.status !== 'unbound') {
    out.push({ id: 'nearest', label: 'Nearest distance', evidence: pn.evidence });
    out.push({ id: 'demo', label: 'Virtual 64-zone demonstration', evidence: 'illustrative', note: 'Made-up wall and box, not measured' });
  }
  return out;
}

function summarize(state: SceneState, extras: unknown, template: SceneTemplate): string {
  void extras;
  const v = readLattice(state, template);
  if (v.mode === 'zones') {
    const gap = gapText(v.zonesNode);
    if (gap) return `Distance lattice: ${gap.toLowerCase()}.`;
    const n = v.rows * v.cols;
    return `Distance sensor, ${v.rows} × ${v.cols} zones at ${fmtT(v.t)}: ${v.valid} of ${n} zones have a valid return, ${n - v.valid} have none.${v.nearestM !== null ? ` Nearest ${fmtMm(v.nearestM)}.` : ''}`;
  }
  if (v.mode === 'nearest') {
    return `Distance sensor reporting one nearest distance${v.nearestM !== null ? `: ${fmtMm(v.nearestM)}` : ': no reading'}. A separately labelled virtual 64-zone demonstration shows what zones would add; it is not measured.`;
  }
  return 'Distance sensor and its field of view. No zone data is bound.';
}


export const tofLattice: TemplateRenderer = {
  title: '64-pixel lab',
  layers,
  views: [
    { id: 'bench', label: 'Bench', position: [0.68, 0.46, -0.58], target: [-0.04, 0.1, 0.5], fov: 40 },
    { id: 'sensor', label: 'Sensor', position: [0, 0.05, 0.014], target: [0, 0.05, 1], fov: 52, fit: 'fov' },
    { id: 'grid', label: 'Grid', position: [0, 0.05, 0.06], target: [0, 0.05, 1], fov: 46, fit: 'fov', mode: 'grid' },
  ],
  gridCell: 0.1,
  apparatus: (state) => {
    const zones = state.nodes['zone-points'] && state.nodes['zone-points'].status !== 'unbound';
    return {
      id: 'distance_sensor',
      label: 'Distance sensor (VL53L5CX)',
      measures: zones ? 'Distance to the nearest surface in each of 8 × 8 zones' : 'Distance to the nearest target in view (one number)',
      unit: 'mm',
      range: '20–4000 mm, 45° field of view',
      calibration: 'uncalibrated',
      note: zones ? 'Zone directions are nominal until calibrated.' : 'Zones need the streaming firmware.',
    };
  },
  summarize: (state, extras) => summarize(state, extras, TOF_LATTICE),
  Scene: TofScene,
  Readout,
  Raw: RawGrid,
  Inspect,
};
