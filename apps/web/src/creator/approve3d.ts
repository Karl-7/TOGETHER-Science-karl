// A teacher's own lab opens in 2D until they say the demo is good; then it gets its 3D view. Kept on this device.
const KEY = 'together.approved3d';

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The teacher said this lab's demo is good. */
export const isApproved3d = (id: string) => read().includes(id);

/** Remember that this lab's demo is good, so it opens in 3D from now on. */
export function approve3d(id: string): void {
  const all = read();
  if (all.includes(id)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...all, id]));
  } catch {
    /* private mode: the approval lasts for this visit */
  }
}

/** Whether the lab waits for the teacher's yes before its 3D view: only the teacher's own labs do. */
export const waitsForApproval = (mine: boolean, approved: boolean) => mine && !approved;
