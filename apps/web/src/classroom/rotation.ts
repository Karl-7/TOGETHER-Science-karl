// Rotation when instrument stations are scarcer than groups.
/** Each round, as many groups as there are instrument stations measure; the rest predict and rehearse. */
export function rotation(groups: string[], hardware: string[]): { round: number; slots: { group: string; station: string | null }[] }[] {
  if (!groups.length || !hardware.length) return [];
  const per = hardware.length;
  return Array.from({ length: Math.ceil(groups.length / per) }, (_, r) => ({
    round: r + 1,
    slots: groups.map((group, i) => ({ group, station: i >= r * per && i < (r + 1) * per ? hardware[i - r * per]! : null })),
  }));
}
