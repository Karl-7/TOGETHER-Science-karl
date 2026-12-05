// One resolver for every space that opens an experiment by reference (Lab, Library, Atlas, Setup,
// print, Compare, Equations). A reference names an experiment id, optionally a version and where it
// should come from; the answer is either a validated manifest with its immutable identity
// (id + version + content hash) or a typed error that says exactly what went wrong.
//
// Where packages come from:
//   builtin   the built library: /library/index.json, then the manifest file the index points at
//   installed packages installed in the current workspace (including forks and new versions)
//   draft     a Studio draft saved in this browser (always opened as Rehearsal)
//   source    the experiment folders in the repo, used only when no built library is published
import { useEffect, useMemo, useState } from 'react';
import { parse as parseYaml } from 'yaml';
import { ExperimentManifest, type LibraryEntry } from '@together/protocol';
import { hashManifest } from '@together/compiler';
import { compareVersions, parseJsonSafely } from '@together/library';
import { parseLibraryIndex } from '../../state/library';
import { loadDraft as loadStudioDraft } from '../../studio/drafts';
import { listInstalled, onCatalogChange, type InstallSource, type InstalledPackage } from './catalog';
import { listStudioPublished } from './studio';

// ---- References ---------------------------------------------------------------------------------

export type ManifestSource = 'builtin' | 'installed' | 'draft' | 'source';
export type ManifestOrigin = 'builtin' | 'installed' | 'fork' | 'draft' | 'source';

export interface ManifestRef {
  id: string;
  /** Exact version (a pin). Omitted: the newest available version. */
  version?: string;
  /** Where to look. Omitted or 'any': built library, workspace, then (only without a built library) repo sources. */
  from?: ManifestSource | 'any';
  /** Expected manifest hash (64 hex, or a prefix of at least 12). A different hash is an error, never a silent swap. */
  hash?: string;
}

export interface ManifestIdentity {
  id: string;
  version: string;
  /** Canonical manifest hash (status excluded), the value RunRecord.experiment.manifestHash carries. */
  manifestHash: string;
  /** Hash of the packed archive's contents, when the manifest came from a package. */
  packageHash?: string;
  /** `${id}@${version}` */
  key: string;
}

export type ManifestErrorCode =
  | 'invalid-ref' // the reference itself is malformed (bad id, version or hash)
  | 'missing' // no experiment with this id anywhere it was looked for
  | 'version-not-found' // the experiment exists but not in the pinned version
  | 'invalid' // a manifest was found but fails the schema or does not match its index entry
  | 'hash-mismatch' // a manifest was found but its content is not the expected one
  | 'index-unavailable'; // the built library could not be read (offline before install, network error)

export interface ManifestError {
  code: ManifestErrorCode;
  /** Plain-language explanation (English); localize by `code`. */
  message: string;
  ref: ManifestRef;
  /** Versions that do exist, for version-not-found. */
  available?: string[];
  /** Schema problems, for invalid. */
  problems?: string[];
}

export interface ResolvedManifest {
  ok: true;
  manifest: ExperimentManifest;
  identity: ManifestIdentity;
  origin: ManifestOrigin;
  /** True when the reference named a version. */
  pinned: boolean;
  /** Drafts and repo sources have never been through the package checks: run them as Rehearsal only. */
  rehearsalOnly: boolean;
  /** Same-origin URL of the packed archive, when one exists. */
  packageUrl?: string;
  /** The built-library index entry, for builtin manifests. */
  entry?: LibraryEntry;
  /** The workspace record, for installed manifests. */
  installed?: InstalledPackage;
  /** Every version of this id that the resolver can see, newest first. */
  versions: string[];
}

export type ManifestResolution = ResolvedManifest | { ok: false; error: ManifestError };

const ID_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const HASH_RE = /^[0-9a-f]{12,64}$/;
const SOURCES: readonly string[] = ['builtin', 'installed', 'draft', 'source', 'any'];

/** Builds a reference from a route: `/lab/:id` (or `:id@1.2.0`) with `?v=1.2.0&from=installed&h=<hash>`; `?draft=1` means from=draft. */
export function parseManifestRef(pathId: string | undefined, search?: URLSearchParams | string): ManifestRef {
  const params = typeof search === 'string' || search === undefined ? new URLSearchParams(search ?? '') : search;
  let raw = pathId ?? '';
  try {
    raw = decodeURIComponent(raw);
  } catch {
    /* keep raw; validation reports it */
  }
  const at = raw.lastIndexOf('@');
  const id = at > 0 ? raw.slice(0, at) : raw;
  const version = params.get('v') ?? (at > 0 ? raw.slice(at + 1) : undefined);
  const fromParam = params.get('from');
  const from = params.get('draft') === '1' ? 'draft' : fromParam ? (fromParam as ManifestSource) : undefined;
  const hash = params.get('h') ?? undefined;
  return { id, ...(version ? { version } : {}), ...(from ? { from } : {}), ...(hash ? { hash } : {}) };
}

/** Why a reference cannot be resolved at all, or null when it is well formed. */
export function refProblem(ref: ManifestRef): string | null {
  if (typeof ref?.id !== 'string' || ref.id.length > 128 || !ID_RE.test(ref.id)) return `"${String(ref?.id ?? '')}" is not an experiment id.`;
  if (ref.version !== undefined && !VERSION_RE.test(ref.version)) return `"${ref.version}" is not a version like 1.2.0.`;
  if (ref.from !== undefined && !SOURCES.includes(ref.from)) return `"${String(ref.from)}" is not a package source.`;
  if (ref.hash !== undefined && !HASH_RE.test(ref.hash)) return 'The expected manifest hash is malformed.';
  return null;
}

/** Stable string for a reference (cache key, React key). */
export function refKey(ref: ManifestRef): string {
  return [ref.id, ref.version ?? '', ref.from ?? 'any', ref.hash ?? ''].join('|');
}

/** A URL for a space that takes `:experimentId` (e.g. '/lab', '/setup', '/equations'), keeping the version pin and source. */
export function manifestHref(route: string, ref: ManifestRef | ResolvedManifest): string {
  const r: ManifestRef = 'ok' in ref ? refOf(ref) : ref;
  const q = new URLSearchParams();
  if (r.version) q.set('v', r.version);
  if (r.from === 'draft') q.set('draft', '1');
  else if (r.from && r.from !== 'any') q.set('from', r.from);
  if (r.hash) q.set('h', r.hash);
  const qs = q.toString();
  return `${route.replace(/\/$/, '')}/${encodeURIComponent(r.id)}${qs ? `?${qs}` : ''}`;
}

/** Pinned Lab URL. Use it for every "Open in Lab" link so the version that was clicked is the version that opens. */
export const labHref = (ref: ManifestRef | ResolvedManifest): string => manifestHref('/lab', ref);

/** The exact reference that reopens a resolved manifest (id, version, source). */
export function refOf(r: ResolvedManifest): ManifestRef {
  const from: ManifestSource = r.origin === 'fork' ? 'installed' : r.origin;
  return { id: r.identity.id, version: r.identity.version, from };
}

/** Reference for the manifest a saved run was made with: exact version and content hash. */
export function refForRun(run: { experiment: { id: string; version: string; manifestHash: string } }): ManifestRef {
  const hash = run.experiment.manifestHash;
  return { id: run.experiment.id, version: run.experiment.version, ...(HASH_RE.test(hash) ? { hash } : {}) };
}

// ---- Built library ------------------------------------------------------------------------------

export const LIBRARY_BASE = '/library/';
/** The built manifest files are small; anything much larger is not one of ours. */
export const MAX_MANIFEST_JSON_BYTES = 1024 * 1024;
export const MAX_INDEX_BYTES = 4 * 1024 * 1024;

export type BuiltInIndex =
  | { status: 'ready'; entries: LibraryEntry[]; rejected: number }
  | { status: 'empty'; entries: []; rejected: number }
  | { status: 'error'; entries: []; rejected: 0; error: string };

/**
 * Same-origin path of a built file for an index entry. The href must be `library/<id>-<version>.tgpkg`
 * (with or without a leading slash) naming exactly this entry, so an index cannot point the app at another
 * site, another folder or another experiment's files.
 */
export function builtFilePath(entry: Pick<LibraryEntry, 'id' | 'version' | 'href'>, ext: 'json' | 'tgpkg'): string | undefined {
  if (!ID_RE.test(entry.id) || !VERSION_RE.test(entry.version)) return undefined;
  const base = `${entry.id}-${entry.version}`;
  const m = /^\/?library\/([A-Za-z0-9][A-Za-z0-9._-]*)\.tgpkg$/.exec(entry.href ?? '');
  if (!m || m[1] !== base || m[1].includes('..')) return undefined;
  return `${LIBRARY_BASE}${base}.${ext}`;
}

export interface Fetcher {
  (url: string, init?: RequestInit): Promise<Response>;
}

async function readJson(fetcher: Fetcher, url: string, init: RequestInit, maxBytes: number): Promise<{ ok: true; value: unknown } | { ok: false; status: number | 'network' | 'not-json' | 'too-large' | 'unsafe'; reason: string }> {
  let res: Response;
  try {
    res = await fetcher(url, init);
  } catch (err) {
    return { ok: false, status: 'network', reason: err instanceof Error ? err.message : String(err) };
  }
  // A missing static file may come back as 404 or as the single-page app's index.html.
  if (!res.ok) return { ok: false, status: res.status, reason: `HTTP ${res.status}` };
  if (!(res.headers.get('content-type') ?? '').includes('json')) return { ok: false, status: 'not-json', reason: 'not a JSON file' };
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > maxBytes) return { ok: false, status: 'too-large', reason: 'file is too large' };
  const parsed = parseJsonSafely(await res.text(), { maxBytes });
  if (!parsed.ok) return { ok: false, status: parsed.code === 'TOO_LARGE' ? 'too-large' : parsed.code === 'NOT_JSON' ? 'not-json' : 'unsafe', reason: parsed.reason };
  return { ok: true, value: parsed.value };
}

// ---- Resolver -----------------------------------------------------------------------------------

interface Candidate {
  origin: ManifestOrigin;
  version: string;
  load: () => Promise<{ manifest?: ExperimentManifest; problems: string[]; packageHash?: string; expectedHash?: string; retry?: () => Promise<{ manifest?: ExperimentManifest; problems: string[] }> }>;
  entry?: LibraryEntry;
  installed?: InstalledPackage;
  packageUrl?: string;
}

export interface ResolverDeps {
  fetch: Fetcher;
  listInstalled: () => Promise<InstalledPackage[]>;
  /** Manifests Studio saved with "Install in this browser" (no archive). */
  listStudioInstalled: () => ExperimentManifest[];
  loadDraft: (id: string) => unknown;
  /** Repo experiment sources: id -> YAML text loader. */
  sources: Record<string, () => Promise<string>>;
}

function validate(input: unknown): { manifest?: ExperimentManifest; problems: string[] } {
  const parsed = ExperimentManifest.safeParse(input);
  if (parsed.success) return { manifest: parsed.data, problems: [] };
  return { problems: parsed.error.issues.slice(0, 8).map((i) => `${i.path.join('/') || 'manifest'}: ${i.message}`) };
}

const hashMatches = (actual: string, expected: string) => actual === expected || (expected.length >= 12 && actual.startsWith(expected));

const err = (ref: ManifestRef, code: ManifestErrorCode, message: string, extra: Partial<ManifestError> = {}): ManifestResolution => ({
  ok: false,
  error: { code, message, ref, ...extra },
});

export function createManifestResolver(deps: ResolverDeps) {
  let indexPromise: Promise<BuiltInIndex> | undefined;

  async function fetchIndex(): Promise<BuiltInIndex> {
    // no-cache: always revalidated, so a new deploy's index is never mixed with an old one's manifests.
    const r = await readJson(deps.fetch, `${LIBRARY_BASE}index.json`, { cache: 'no-cache' }, MAX_INDEX_BYTES);
    if (!r.ok) {
      if (r.status === 404 || r.status === 'not-json') return { status: 'empty', entries: [], rejected: 0 };
      return { status: 'error', entries: [], rejected: 0, error: r.reason };
    }
    const { entries, rejected } = parseLibraryIndex(r.value);
    return entries.length ? { status: 'ready', entries, rejected } : { status: 'empty', entries: [], rejected };
  }

  /** The validated built-library index (cached; `force` refetches). */
  function loadIndex(force = false): Promise<BuiltInIndex> {
    if (force || !indexPromise) {
      indexPromise = fetchIndex();
      // An error is not cached: the next call tries again (e.g. when the network returns).
      void indexPromise.then((i) => i.status === 'error' && (indexPromise = undefined));
    }
    return indexPromise;
  }

  async function builtinManifest(entry: LibraryEntry, reload: boolean): Promise<{ manifest?: ExperimentManifest; problems: string[] }> {
    const path = builtFilePath(entry, 'json');
    if (!path) return { problems: [`The library entry for ${entry.id}@${entry.version} points somewhere other than its own package file.`] };
    // Versioned file names are immutable, so the HTTP cache may serve them; a reload bypasses it once.
    const r = await readJson(deps.fetch, path, { cache: reload ? 'reload' : 'default' }, MAX_MANIFEST_JSON_BYTES);
    if (!r.ok) return { problems: [r.status === 404 || r.status === 'not-json' ? `The manifest file for ${entry.id}@${entry.version} is missing.` : `The manifest file could not be read (${r.reason}).`] };
    const value = r.value as { manifest?: unknown };
    const v = validate(value && typeof value === 'object' && 'manifest' in value ? value.manifest : value);
    if (v.manifest && (v.manifest.id !== entry.id || v.manifest.version !== entry.version)) {
      return { problems: [`The manifest file holds ${v.manifest.id}@${v.manifest.version}, not ${entry.id}@${entry.version}.`] };
    }
    return v;
  }

  async function candidates(ref: ManifestRef, index: BuiltInIndex): Promise<Candidate[]> {
    const from = ref.from ?? 'any';
    const out: Candidate[] = [];
    if (from === 'any' || from === 'builtin') {
      for (const entry of index.entries.filter((e) => e.id === ref.id)) {
        const tgpkg = builtFilePath(entry, 'tgpkg');
        out.push({
          origin: 'builtin', version: entry.version, entry, ...(tgpkg ? { packageUrl: tgpkg } : {}),
          load: async () => ({ ...(await builtinManifest(entry, false)), packageHash: entry.packageHash, expectedHash: entry.manifestHash, retry: () => builtinManifest(entry, true) }),
        });
      }
    }
    if (from === 'any' || from === 'installed') {
      let installed: InstalledPackage[] = [];
      try {
        installed = await deps.listInstalled();
      } catch {
        installed = [];
      }
      for (const p of installed.filter((x) => x?.manifest?.id === ref.id)) {
        const fork = (p.source as InstallSource | undefined) === 'fork' || Boolean(p.manifest.provenance?.parent && p.manifest.provenance.parent.id !== p.manifest.id);
        out.push({
          origin: fork ? 'fork' : 'installed', version: p.manifest.version, installed: p,
          load: async () => ({ ...validate(p.manifest), ...(p.packageHash ? { packageHash: p.packageHash } : {}) }),
        });
      }
      for (const m of deps.listStudioInstalled().filter((x) => x.id === ref.id)) {
        if (out.some((c) => c.origin !== 'builtin' && c.version === m.version)) continue;
        out.push({ origin: m.provenance?.parent ? 'fork' : 'installed', version: m.version, load: async () => validate(m) });
      }
    }
    if (from === 'draft') {
      const rec = deps.loadDraft(ref.id) as { manifest?: unknown } | undefined;
      if (rec?.manifest) {
        const v = validate(rec.manifest);
        const version = v.manifest?.version ?? String((rec.manifest as { version?: unknown }).version ?? '');
        out.push({ origin: 'draft', version, load: async () => v });
      }
    }
    // Repo sources stand in for the built library only when none is published (development before a build).
    if (from === 'source' || (from === 'any' && index.status !== 'ready')) {
      const load = deps.sources[ref.id];
      if (load) {
        let v: { manifest?: ExperimentManifest; problems: string[] };
        try {
          const text = await load();
          v = validate(parseYaml(text, { maxAliasCount: 50 }));
        } catch (e) {
          v = { problems: [e instanceof Error ? e.message : String(e)] };
        }
        out.push({ origin: 'source', version: v.manifest?.version ?? '', load: async () => v });
      }
    }
    return out;
  }

  const ORDER: Record<ManifestOrigin, number> = { builtin: 0, installed: 1, fork: 1, draft: 2, source: 3 };

  async function resolveOnce(ref: ManifestRef, index: BuiltInIndex): Promise<ManifestResolution & { staleIndex?: boolean }> {
    const all = await candidates(ref, index);
    const versions = [...new Set(all.map((c) => c.version).filter((v) => VERSION_RE.test(v)))].sort((a, b) => compareVersions(b, a));
    if (!all.length) {
      if (index.status === 'error' && (ref.from ?? 'any') !== 'draft') {
        return err(ref, 'index-unavailable', `The experiment library could not be loaded (${index.error}), and ${ref.id} is not installed on this device.`);
      }
      const where = ref.from === 'draft' ? 'No draft of this experiment is saved in this browser.' : ref.from === 'installed' ? 'It is not installed in this workspace.' : 'It is not in the library or installed in this workspace.';
      return err(ref, 'missing', `No experiment called "${ref.id}" was found. ${where}`);
    }
    let pick: Candidate | undefined;
    if (ref.version && ref.from !== 'draft') {
      pick = all.filter((c) => c.version === ref.version).sort((a, b) => ORDER[a.origin] - ORDER[b.origin])[0];
      if (!pick) {
        return err(ref, 'version-not-found', `${ref.id} is available, but not in version ${ref.version}${versions.length ? ` (available: ${versions.join(', ')})` : ''}.`, { available: versions });
      }
    } else {
      // Newest version; on a tie the built library wins over a workspace copy.
      pick = [...all].sort((a, b) => (VERSION_RE.test(b.version) && VERSION_RE.test(a.version) ? compareVersions(b.version, a.version) : 0) || ORDER[a.origin] - ORDER[b.origin])[0]!;
    }
    // Same-version alternatives (e.g. the workspace copy of a built-in package) are tried when the
    // preferred one cannot be loaded at all, such as a built-in manifest file that is not cached offline.
    const alternatives = all.filter((c) => c !== pick && c.version === pick!.version).sort((a, b) => ORDER[a.origin] - ORDER[b.origin]);
    let loaded = await pick.load();
    let manifest = loaded.manifest;
    let actual = manifest ? hashManifest(manifest) : '';
    // A cached manifest file that no longer matches the (always revalidated) index: fetch it once more.
    if (manifest && loaded.expectedHash && actual !== loaded.expectedHash && loaded.retry) {
      const again = await loaded.retry();
      manifest = again.manifest;
      loaded = { ...loaded, ...again };
      actual = manifest ? hashManifest(manifest) : '';
    }
    if (!manifest) {
      for (const alt of alternatives) {
        const l = await alt.load();
        if (l.manifest) {
          pick = alt;
          loaded = l;
          manifest = l.manifest;
          actual = hashManifest(manifest);
          break;
        }
      }
    }
    if (!manifest) {
      return err(ref, 'invalid', `${ref.id}${pick.version ? `@${pick.version}` : ''} was found but cannot be opened: ${loaded.problems[0] ?? 'the manifest is not valid.'}`, { problems: loaded.problems });
    }
    if (loaded.expectedHash && actual !== loaded.expectedHash) {
      return { ...err(ref, 'hash-mismatch', `The library lists different contents for ${manifest.id}@${manifest.version} than the file that was served. Reload the page to get a consistent library.`), staleIndex: true };
    }
    if (ref.hash && !hashMatches(actual, ref.hash)) {
      return err(ref, 'hash-mismatch', `${manifest.id}@${manifest.version} here has different contents from the one expected (for example the one a saved run was recorded with).`);
    }
    return {
      ok: true,
      manifest,
      identity: { id: manifest.id, version: manifest.version, manifestHash: actual, ...(loaded.packageHash ? { packageHash: loaded.packageHash } : {}), key: `${manifest.id}@${manifest.version}` },
      origin: pick.origin,
      pinned: Boolean(ref.version),
      rehearsalOnly: pick.origin === 'draft' || pick.origin === 'source',
      ...(pick.packageUrl ? { packageUrl: pick.packageUrl } : {}),
      ...(pick.entry ? { entry: pick.entry } : {}),
      ...(pick.installed ? { installed: pick.installed } : {}),
      versions,
    };
  }

  async function resolve(ref: ManifestRef): Promise<ManifestResolution> {
    const problem = refProblem(ref);
    if (problem) return err(ref, 'invalid-ref', problem);
    const needsIndex = (ref.from ?? 'any') === 'any' || ref.from === 'builtin';
    const index = needsIndex ? await loadIndex() : ({ status: 'empty', entries: [], rejected: 0 } as BuiltInIndex);
    const first = await resolveOnce(ref, index);
    if (first.ok || !('staleIndex' in first) || !first.staleIndex) return stripStale(first);
    // The index itself may be the stale side: refetch it once and try again.
    return stripStale(await resolveOnce(ref, await loadIndex(true)));
  }

  return {
    resolve,
    loadIndex,
    /** Forget the cached index (after a deploy is detected, or in tests). */
    invalidate: () => void (indexPromise = undefined),
  };
}

function stripStale(r: ManifestResolution & { staleIndex?: boolean }): ManifestResolution {
  if ('staleIndex' in r) {
    const { staleIndex: _s, ...rest } = r;
    return rest as ManifestResolution;
  }
  return r;
}

// ---- Default instance for the app ---------------------------------------------------------------

const sourceGlob = import.meta.glob('../../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
const repoSources: Record<string, () => Promise<string>> = Object.fromEntries(
  Object.entries(sourceGlob)
    .map(([path, load]) => [path.split('/').at(-2)!, load] as const)
    .filter(([id]) => !id.startsWith('_')),
);

const appResolver = createManifestResolver({
  fetch: (url, init) => fetch(url, init),
  // Wrapped, so the bindings are read at call time (catalog.ts and this module import each other).
  listInstalled: () => listInstalled(),
  listStudioInstalled: () => listStudioPublished(),
  loadDraft: (id) => loadStudioDraft(id),
  sources: repoSources,
});

/** Resolves a manifest reference for the app. Never throws. */
export function resolveManifest(ref: ManifestRef): Promise<ManifestResolution> {
  return appResolver.resolve(ref).catch((e: unknown) => err(ref, 'invalid', `The experiment could not be opened: ${e instanceof Error ? e.message : String(e)}`));
}

/** The validated built-library index the resolver uses. */
export const loadBuiltInIndex = (force = false): Promise<BuiltInIndex> => appResolver.loadIndex(force);
export const invalidateManifestCache = (): void => appResolver.invalidate();
/** Ids of the experiment sources in the repo (for "open one of" hints). */
export const repoExperimentIds = (): string[] => Object.keys(repoSources).sort();

export type ManifestState = { status: 'loading'; ref: ManifestRef } | ({ status: 'ready'; ref: ManifestRef } & ResolvedManifest) | { status: 'error'; ref: ManifestRef; ok: false; error: ManifestError };

/**
 * React hook over resolveManifest. Re-resolves when the reference changes or a package is installed or
 * removed in the workspace. Pass undefined to stay idle.
 */
export function useManifest(ref: ManifestRef | undefined): ManifestState | undefined {
  const key = ref ? refKey(ref) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stable = useMemo(() => ref, [key]);
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<ManifestState | undefined>(stable ? { status: 'loading', ref: stable } : undefined);
  useEffect(() => onCatalogChange(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    if (!stable) {
      setState(undefined);
      return;
    }
    let live = true;
    setState((s) => (s && s.status !== 'loading' && refKey(s.ref) === key ? s : { status: 'loading', ref: stable }));
    void resolveManifest(stable).then((r) => {
      if (!live) return;
      setState(r.ok ? { status: 'ready', ref: stable, ...r } : { status: 'error', ref: stable, ...r });
    });
    return () => {
      live = false;
    };
  }, [stable, key, tick]);
  return state;
}
