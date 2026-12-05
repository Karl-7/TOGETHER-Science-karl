// Where things sit on the 3D board: pure code over the SDK board layout and the port assignment, no three.js.
// Units are millimetres; x runs along the layout's rows, z down its rows, y up from the board's top face.
import { moduleById, type BoardDef, type ModuleId, type PortsResult } from '@together/labgen/plan';

/** Distance between port centres along a layout row and between rows (the 14-port board, after atech.dev's render). */
export const PITCH_X = 21;
export const PITCH_Z = 23;
/** A module's footprint along one port. */
export const FOOT = 20;
/** Thickness of the board's circuit board, mm. */
export const PCB_T = 1.6;
/** Board edge beyond the outer footprints along x and along z: the 14-port board comes out 142 x 72 mm, as rendered. */
const EDGE_X = 8.5;
const EDGE_Z = 3;

const slot = (port: string) => port.replace(/^port_/, '');

export interface BoardShape {
  /** Board size along x and z. */
  length: number;
  width: number;
  /** Centre of every labelled cell of the layout: slot numbers and reserved labels ("USB-C"). */
  cells: Map<string, { x: number; z: number }>;
}

export function boardShape(board: BoardDef): BoardShape {
  const rows = board.layout.length;
  const cols = Math.max(...board.layout.map((r) => r.length));
  const cells = new Map<string, { x: number; z: number }>();
  board.layout.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (cell) cells.set(cell, { x: (c - (cols - 1) / 2) * PITCH_X, z: (r - (rows - 1) / 2) * PITCH_Z });
    }),
  );
  return { length: (cols - 1) * PITCH_X + FOOT + 2 * EDGE_X, width: (rows - 1) * PITCH_Z + FOOT + 2 * EDGE_Z, cells };
}

export interface Pose {
  /** Index of the placement in the port assignment. */
  key: string;
  part: number;
  module: string;
  ports: string[];
  /** Footprint centre on the board. */
  x: number;
  z: number;
  /** Turn about y that points the model's overhanging side (native -z) at the nearest board edge. */
  ry: number;
  /** Footprint size along the model's own x (its long side) and z. */
  size: [number, number];
}

/**
 * One pose per placed module. A 2-port module sits between its two ports with its long side along them; its
 * overhanging side faces whichever way across the pair is nearer the edge. A 1-port module faces the nearest edge,
 * measured as a share of the board's half-size so long and short boards are treated alike.
 */
export function modulePoses(board: BoardDef, ports: PortsResult): Pose[] {
  if (!ports.ok) return [];
  const shape = boardShape(board);
  return ports.placements.flatMap((p) => {
    const spots = p.ports.map((port) => shape.cells.get(slot(port))).filter((s): s is { x: number; z: number } => !!s);
    if (!spots.length) return [];
    const x = spots.reduce((s, c) => s + c.x, 0) / spots.length;
    const z = spots.reduce((s, c) => s + c.z, 0) / spots.length;
    const nx = x / (shape.length / 2);
    const nz = z / (shape.width / 2);
    let out: [number, number];
    if (spots.length === 2) {
      const alongX = Math.abs(spots[1]!.x - spots[0]!.x) >= Math.abs(spots[1]!.z - spots[0]!.z);
      out = alongX ? [0, nz > 0 ? 1 : -1] : [nx > 0 ? 1 : -1, 0];
    } else {
      out = Math.abs(nx) > Math.abs(nz) ? [Math.sign(nx), 0] : [0, nz > 0 ? 1 : -1];
    }
    const n = moduleById(p.module)?.ports ?? 1;
    return [
      {
        key: `${p.module}@${p.ports.join('+')}`,
        part: p.part,
        module: p.module,
        ports: p.ports,
        x,
        z,
        // rotateY(t) takes native (0, 0, -1) to (-sin t, -cos t)
        ry: Math.atan2(-out[0], -out[1]),
        size: [n * FOOT + (n - 1) * (PITCH_X - FOOT), FOOT],
      },
    ];
  });
}

/** What the children do with a module's input, or null for a module that only shows or sounds something. */
export type HandAction = 'near' | 'tilt' | 'sound' | 'turn' | 'press' | 'other';

/** Modules whose use the board can act out; every other input module gets a pulse and its sentence. */
const ACTED: Partial<Record<ModuleId, HandAction>> = {
  distance_sensor: 'near',
  icm40608: 'tilt',
  microphone: 'sound',
  rotary_encoder: 'turn',
  button: 'press',
};

export function handAction(moduleId: string): HandAction | null {
  const m = moduleById(moduleId);
  if (!m) return null;
  const acted = ACTED[m.id as ModuleId];
  if (acted) return acted;
  if (m.senses || m.category === 'input' || m.category === 'sensor' || m.category === 'camera') return 'other';
  return null;
}

/** What a module does for the class, which sets its colour on the board and in the lists. */
export type ModuleRole = 'sense' | 'input' | 'light' | 'sound' | 'motion' | 'store';

export const ROLE_COLOUR: Record<ModuleRole, string> = {
  sense: '#2a9d8f',
  input: '#e0a03a',
  light: '#4c7bd9',
  sound: '#8b62cf',
  motion: '#d9653f',
  store: '#7d8794',
};

export function moduleRole(moduleId: string): ModuleRole {
  const m = moduleById(moduleId);
  if (!m) return 'store';
  if (m.senses || m.category === 'sensor' || m.category === 'distance' || m.category === 'camera') return 'sense';
  if (m.category === 'input') return 'input';
  if (m.category === 'led' || m.category === 'display') return 'light';
  if (m.category === 'audio') return 'sound';
  if (m.category === 'motor') return 'motion';
  return 'store';
}

export const moduleColour = (moduleId: string) => ROLE_COLOUR[moduleRole(moduleId)];
