// Reading the claims file: statuses, evidence references and the files they point at.

export const STATUSES = ['live-tested', 'software-tested', 'recorded-real', 'simulated', 'proposed', 'blocked'] as const;
export type Status = (typeof STATUSES)[number];

export interface Claim {
  id?: string;
  claim: string;
  status: Status | string;
  evidence?: string;
  method?: string;
  limitations?: string;
}

export interface StationInfo {
  board?: string;
  connection?: string;
  modules?: { module: string; name: string; port: number }[];
  firmware?: string;
  firmwareEmits?: string;
  observedRate?: string;
  outOfRange?: string;
  evidence?: string;
}

export interface ClaimsFile {
  updated?: string;
  rule?: string;
  station?: StationInfo;
  claims: Claim[];
}

export const isStatus = (s: string): s is Status => (STATUSES as readonly string[]).includes(s);

export interface EvidenceRef {
  /** Repo-relative path as written in the claim. */
  path: string;
  /** Served URL, when the file ships with the app. */
  url?: string;
}

/** Repo-relative path ("evidence/...", "fixtures/...") from a Vite glob key ("../../../../evidence/..."). */
export const repoPath = (globKey: string): string => globKey.replace(/^(\.\.\/)+/, '');

/**
 * Split a claim's evidence field ("a; b") into references. A folder reference ("evidence/firmware/")
 * expands to the files in it that ship with the app; anything else keeps its path, linked when served.
 */
export function evidenceRefs(text: string | undefined, files: Record<string, string>): EvidenceRef[] {
  if (!text) return [];
  return text
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((path) => {
      if (path.endsWith('/')) {
        const inside = Object.keys(files)
          .filter((f) => f.startsWith(path))
          .sort();
        return inside.length ? inside.map((f) => ({ path: f, url: files[f] })) : [{ path }];
      }
      return [files[path] ? { path, url: files[path] } : { path }];
    });
}

/** Count of claims per status, in vocabulary order, skipping zeros. */
export function statusCounts(claims: Claim[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const c of claims) counts.set(c.status, (counts.get(c.status) ?? 0) + 1);
  const known = STATUSES.filter((s) => counts.has(s)).map((s) => [s, counts.get(s)!] as [string, number]);
  const other = [...counts].filter(([s]) => !isStatus(s));
  return [...known, ...other];
}
