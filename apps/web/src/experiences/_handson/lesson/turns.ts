// Taking turns: the jobs move round every turn so every child gets their hands on the experiment.

/** localStorage key for the group's names (the repo's `together.*` convention). */
export const NAMES_KEY = 'together.handson.names';

export const ROLE_KEYS = ['hands', 'reader', 'scribe', 'checker'] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** Names separated by commas (also the full-width and enumeration commas) or semicolons. */
export function parseNames(text: string): string[] {
  return text.split(/[,，、;]/).map((x) => x.trim()).filter(Boolean);
}

/** Who holds job `job` (0 = hands) on turn `turn` (0-based); '' when there are no names. */
export function whoHas(names: readonly string[], turn: number, job: number): string {
  return names.length ? names[(job + turn) % names.length]! : '';
}

export function loadNames(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): string[] {
  try {
    return parseNames(storage?.getItem(NAMES_KEY) ?? '');
  } catch {
    return [];
  }
}

export function saveNames(names: readonly string[], storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try {
    storage?.setItem(NAMES_KEY, names.join(', '));
  } catch {
    /* private mode: the names last for this visit only */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
