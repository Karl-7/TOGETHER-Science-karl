// Sharing few boards among many groups: pure functions, no page. Ported from the lab's classroom.js.

export interface Slot {
  group: string;
  board: string | null;
}

export interface Round {
  round: number;
  slots: Slot[];
}

/** Whole groups needed for `children`, `size` children each (the last may be smaller). */
export function groupCount(children: number, size: number): number {
  if (!(children >= 1) || !(size >= 1)) return 0;
  return Math.ceil(children / size);
}

/** Each round, as many groups as there are boards measure; the rest predict and rehearse. */
export function rotation(groups: readonly string[], boards: readonly string[]): Round[] {
  if (!groups.length || !boards.length) return [];
  const per = boards.length;
  const rounds: Round[] = [];
  for (let r = 0; r < Math.ceil(groups.length / per); r++) {
    rounds.push({
      round: r + 1,
      slots: groups.map((group, i) => ({ group, board: i >= r * per && i < (r + 1) * per ? (boards[i - r * per] ?? null) : null })),
    });
  }
  return rounds;
}
