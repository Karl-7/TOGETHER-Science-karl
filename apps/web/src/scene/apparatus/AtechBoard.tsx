// Parametric model of a 10-port Atech board with a distance-sensor module (our own geometry).
// Units are metres. The group is positioned so the sensor window sits at the local origin facing +X.
import { useMemo, useState } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import type { SceneTheme } from '../theme';
import { lineProps } from '../evidence';

export const BOARD = { w: 0.086, d: 0.056, t: 0.0032, r: 0.006 } as const;
export const MODULE = { w: 0.026, h: 0.022, t: 0.0026, r: 0.003 } as const;
/** Sensor window centre relative to the board centre (top surface at y = 0). */
const WINDOW_LOCAL = new THREE.Vector3(BOARD.w / 2 + 0.006 + MODULE.t, 0.0035 + MODULE.h / 2, 0);

function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function usePlate(w: number, h: number, r: number, depth: number) {
  return useMemo(() => {
    const bevel = Math.min(depth * 0.3, 0.0008);
    const g = new THREE.ExtrudeGeometry(roundedRect(w - 2 * bevel, h - 2 * bevel, Math.max(r - bevel, 0.0005)), {
      depth: depth - 2 * bevel,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 3,
      curveSegments: 10,
    });
    g.translate(0, 0, -(depth - 2 * bevel) / 2);
    return g;
  }, [w, h, r, depth]);
}

interface Props {
  theme: SceneTheme;
  selected?: boolean;
  onSelectSensor?: () => void;
  /** Height of a slim lab-stand post under the board (0 = sits on the bench). */
  standHeight?: number;
  /** Rotate the whole apparatus about Y (radians). */
  yaw?: number;
}

export function AtechBoard({ theme, selected, onSelectSensor, standHeight = 0, yaw = 0 }: Props) {
  const plate = usePlate(BOARD.w, BOARD.d, BOARD.r, BOARD.t);
  const modulePlate = usePlate(MODULE.w, MODULE.h, MODULE.r, MODULE.t);
  const windowPlate = usePlate(0.0072, 0.0034, 0.0012, 0.0008);
  const [hover, setHover] = useState(false);

  // Port positions: four along each long edge and two on the sensor-facing short edge.
  const ports = useMemo(() => {
    const out: { p: [number, number, number]; rot: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const x = -BOARD.w / 2 + 0.014 + i * 0.019;
      out.push({ p: [x, 0.002, BOARD.d / 2 - 0.004], rot: 0 });
      out.push({ p: [x, 0.002, -BOARD.d / 2 + 0.004], rot: 0 });
    }
    out.push({ p: [BOARD.w / 2 - 0.004, 0.002, -0.014], rot: Math.PI / 2 });
    return out;
  }, []);

  const stop = (e: ThreeEvent<PointerEvent | MouseEvent>) => e.stopPropagation();
  const sensorHandlers = onSelectSensor
    ? {
        onClick: (e: ThreeEvent<MouseEvent>) => {
          stop(e);
          onSelectSensor();
        },
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          stop(e);
          setHover(true);
          document.body.style.cursor = 'pointer';
        },
        onPointerOut: () => {
          setHover(false);
          document.body.style.cursor = '';
        },
      }
    : {};

  const outline = useMemo(() => {
    const hw = MODULE.w / 2 + 0.003;
    const hh = MODULE.h / 2 + 0.003;
    const x = WINDOW_LOCAL.x + 0.0008;
    const y = WINDOW_LOCAL.y;
    return [
      [x, y - hh, -hw], [x, y - hh, hw], [x, y + hh, hw], [x, y + hh, -hw], [x, y - hh, -hw],
    ] as [number, number, number][];
  }, []);

  return (
    <group rotation={[0, yaw, 0]}>
      <group position={[-WINDOW_LOCAL.x, -WINDOW_LOCAL.y, -WINDOW_LOCAL.z]}>
        {/* Board plate */}
        <mesh geometry={plate} rotation={[-Math.PI / 2, 0, 0]} position={[0, -BOARD.t / 2, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={theme.board} roughness={0.55} metalness={0.02} />
        </mesh>
        {/* Microcontroller can */}
        <mesh position={[-0.012, 0.0013, 0]} castShadow>
          <boxGeometry args={[0.025, 0.0026, 0.018]} />
          <meshStandardMaterial color={theme.metal} roughness={0.35} metalness={0.6} />
        </mesh>
        {/* USB-C receptacle */}
        <mesh position={[-BOARD.w / 2 + 0.003, 0.0016, 0]} castShadow>
          <boxGeometry args={[0.0075, 0.0032, 0.009]} />
          <meshStandardMaterial color={theme.metal} roughness={0.3} metalness={0.7} />
        </mesh>
        {/* Status LED */}
        <mesh position={[0.012, 0.0006, -0.016]}>
          <boxGeometry args={[0.0022, 0.0012, 0.0016]} />
          <meshStandardMaterial color={theme.accent} emissive={theme.accent} emissiveIntensity={0.6} />
        </mesh>
        {/* Port row */}
        {ports.map((port, i) => (
          <mesh key={i} position={port.p} rotation={[0, port.rot, 0]} castShadow>
            <boxGeometry args={[0.0105, 0.0042, 0.0062]} />
            <meshStandardMaterial color={theme.glass} roughness={0.7} />
          </mesh>
        ))}
        {/* Sensor-module connector */}
        <mesh position={[BOARD.w / 2 - 0.002, 0.0021, 0]} castShadow>
          <boxGeometry args={[0.009, 0.0042, 0.012]} />
          <meshStandardMaterial color={theme.glass} roughness={0.7} />
        </mesh>
        {/* Distance-sensor module, standing, facing +X */}
        <group {...sensorHandlers}>
          <mesh
            geometry={modulePlate}
            position={[WINDOW_LOCAL.x - MODULE.t / 2, WINDOW_LOCAL.y, 0]}
            rotation={[0, Math.PI / 2, 0]}
            castShadow
          >
            <meshStandardMaterial
              color={theme.module}
              roughness={0.5}
              emissive={theme.accent}
              emissiveIntensity={hover || selected ? 0.12 : 0}
            />
          </mesh>
          <mesh position={[BOARD.w / 2 + 0.004, 0.0035, 0]} castShadow>
            <boxGeometry args={[0.012, 0.004, 0.014]} />
            <meshStandardMaterial color={theme.module} roughness={0.55} />
          </mesh>
          {/* Sensor window (dark glass) with emitter and receiver apertures */}
          <mesh geometry={windowPlate} position={[WINDOW_LOCAL.x + 0.0002, WINDOW_LOCAL.y, 0]} rotation={[0, Math.PI / 2, 0]}>
            <meshStandardMaterial color={theme.glass} roughness={0.12} metalness={0.3} />
          </mesh>
          {[-0.0016, 0.0016].map((z) => (
            <mesh key={z} position={[WINDOW_LOCAL.x + 0.0007, WINDOW_LOCAL.y, z]} rotation={[0, Math.PI / 2, 0]}>
              <circleGeometry args={[0.0008, 20]} />
              <meshStandardMaterial color={z < 0 ? '#3a2a2a' : '#22262b'} roughness={0.05} metalness={0.5} />
            </mesh>
          ))}
        </group>
        {selected ? <Line points={outline} color={theme.accent} {...lineProps('measured')} lineWidth={1.5} /> : null}
        {/* Lab-stand post */}
        {standHeight > 0 ? (
          <group>
            <mesh position={[0, -BOARD.t - standHeight / 2, 0]} castShadow>
              <cylinderGeometry args={[0.004, 0.004, standHeight, 20]} />
              <meshStandardMaterial color={theme.metal} roughness={0.35} metalness={0.55} />
            </mesh>
            <mesh position={[0, -BOARD.t - standHeight + 0.002, 0]} receiveShadow castShadow>
              <cylinderGeometry args={[0.03, 0.032, 0.004, 40]} />
              <meshStandardMaterial color={theme.metal} roughness={0.45} metalness={0.4} />
            </mesh>
          </group>
        ) : null}
      </group>
    </group>
  );
}

/** Height of the board's underside below the sensor window (for placing stands and benches). */
export const WINDOW_HEIGHT_ABOVE_BOARD = WINDOW_LOCAL.y + BOARD.t;
