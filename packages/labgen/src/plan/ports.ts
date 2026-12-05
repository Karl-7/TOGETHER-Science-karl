/**
 * Which module goes in which port. Pure code over the SDK board data: a 2-port module takes one of the board's
 * adjacent pairs, a 1-port module any free port. The pairs are found by a backtracking search, so any arrangement
 * that fits is found, whatever order the board lists its pairs in.
 */
import { BOARDS, boardById, moduleById, type BoardDef } from './atech';

export interface Placement {
  /** Index of the part in the plan's parts list. */
  part: number;
  module: string;
  /** One port, or the adjacent pair a 2-port module spans. */
  ports: string[];
}

export type NoFit =
  /** More ports needed than the board has. */
  | { kind: 'ports'; needed: number; available: number }
  /** Enough ports, but not enough disjoint adjacent pairs for the 2-port modules. */
  | { kind: 'pairs'; needed: number; available: number };

export type PortsResult =
  | { ok: true; board: string; placements: Placement[]; free: string[] }
  | { ok: false; board: string; why: NoFit; /** The board with the fewest ports that fits, if any does. */ fits?: string };

/** Disjoint pairs for `count` modules, avoiding `used`; null when there is no such set. */
function choosePairs(pairs: BoardDef['pairs'], count: number, used: Set<string>, from = 0): (readonly [string, string])[] | null {
  if (count === 0) return [];
  for (let i = from; i < pairs.length; i++) {
    const p = pairs[i]!;
    if (used.has(p[0]) || used.has(p[1])) continue;
    used.add(p[0]).add(p[1]);
    const rest = choosePairs(pairs, count - 1, used, i + 1);
    used.delete(p[0]);
    used.delete(p[1]);
    if (rest) return [p, ...rest];
  }
  return null;
}

/** The most disjoint adjacent pairs the board offers at once. */
export function pairCapacity(board: BoardDef): number {
  let n = 0;
  while (n < board.pairs.length && choosePairs(board.pairs, n + 1, new Set())) n++;
  return n;
}

function place(board: BoardDef, parts: readonly { module: string }[]): PortsResult {
  const size = (id: string) => {
    const m = moduleById(id);
    if (!m) throw new Error(`Unknown module ${id}`);
    return m.ports;
  };
  const doubles = parts.flatMap((p, i) => (size(p.module) === 2 ? [i] : []));
  const singles = parts.flatMap((p, i) => (size(p.module) === 2 ? [] : [i]));
  const needed = doubles.length * 2 + singles.length;
  if (needed > board.ports.length) return { ok: false, board: board.id, why: { kind: 'ports', needed, available: board.ports.length } };
  const pairs = choosePairs(board.pairs, doubles.length, new Set());
  if (!pairs) return { ok: false, board: board.id, why: { kind: 'pairs', needed: doubles.length, available: pairCapacity(board) } };
  const placements: Placement[] = doubles.map((part, k) => ({ part, module: parts[part]!.module, ports: [...pairs[k]!] }));
  const taken = new Set(pairs.flat());
  const open = board.ports.filter((p) => !taken.has(p));
  singles.forEach((part, k) => placements.push({ part, module: parts[part]!.module, ports: [open[k]!] }));
  placements.sort((a, b) => a.part - b.part);
  return { ok: true, board: board.id, placements, free: open.slice(singles.length) };
}

/**
 * Put each part in a port of `board` (an SDK board id, or a board definition). When the parts do not fit, says why
 * and names the smallest SDK board that does fit, if any.
 */
export function assignPorts(board: string | BoardDef, parts: readonly { module: string }[]): PortsResult {
  const def = typeof board === 'string' ? boardById(board) : board;
  if (!def) throw new Error(`Unknown board ${String(board)}`);
  const result = place(def, parts);
  if (result.ok) return result;
  const fits = [...BOARDS]
    .sort((a, b) => a.ports.length - b.ports.length)
    .find((b) => b.id !== def.id && place(b, parts).ok);
  return fits ? { ...result, fits: fits.id } : result;
}
