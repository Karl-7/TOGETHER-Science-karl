// Loads one experiment package for printing. The manifest comes from the same resolver the Lab uses
// (built library, installed packages, drafts, repo sources), so a printed card matches the version
// that opens. Teacher notes and other Markdown content are read from the repo package folder.
import { useEffect, useMemo, useState } from 'react';
import { ModuleDescriptor, type ExperimentManifest } from '@together/protocol';
import { parseManifestRef, useManifest, type ManifestErrorCode, type ResolvedManifest } from '../library/data/manifests';

const contents = import.meta.glob('../../../../experiments/*/content/**/*.md', { query: '?raw', import: 'default' });
const modules = import.meta.glob('../../../../registry/modules/*.json', { import: 'default', eager: true });

export type Lang = 'en' | 'sv';
export type Content = Partial<Record<Lang, Record<string, string>>>;

export interface PrintPackage {
  manifest: ExperimentManifest;
  /** Canonical manifest hash, the value runs carry. */
  hash: string;
  /** content[lang][name] = Markdown, e.g. content.en.teacher. */
  content: Content;
  resolved: ResolvedManifest;
}

export type LoadState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'invalid'; problems: string[] }
  | { status: 'error'; code: ManifestErrorCode; message: string }
  | { status: 'ready'; pkg: PrintPackage };

const folderOf = (path: string) => path.match(/experiments\/([^/]+)\//)?.[1];

/** Markdown content shipped in the repo folder of experiment `id`. */
export async function loadContent(id: string): Promise<Content> {
  const content: Content = {};
  for (const [path, load] of Object.entries(contents)) {
    if (folderOf(path) !== id) continue;
    const m = path.match(/\/content\/(?:(sv)\/)?([a-z0-9_-]+)\.md$/i);
    if (!m) continue;
    const lang: Lang = m[1] ? 'sv' : 'en';
    (content[lang] ??= {})[m[2]!.toLowerCase()] = (await load()) as string;
  }
  return content;
}

/** The package behind `/setup/:id`, honouring the same `v`, `from`, `draft` and `h` parameters as the Lab. */
export function usePrintPackage(id: string | undefined, search?: URLSearchParams): LoadState {
  const query = search?.toString() ?? '';
  const ref = useMemo(() => (id ? parseManifestRef(id, query) : undefined), [id, query]);
  const state = useManifest(ref);
  const [content, setContent] = useState<{ id: string; content: Content }>();
  useEffect(() => {
    if (!id) return;
    let live = true;
    void loadContent(id).then((c) => live && setContent({ id, content: c }));
    return () => {
      live = false;
    };
  }, [id]);

  if (!id) return { status: 'missing' };
  if (!state || state.status === 'loading' || content?.id !== id) return { status: 'loading' };
  if (state.status === 'error') {
    const { code, message, problems } = state.error;
    if (code === 'missing' || code === 'invalid-ref') return { status: 'missing' };
    if (code === 'invalid') return { status: 'invalid', problems: problems ?? [message] };
    return { status: 'error', code, message };
  }
  return { status: 'ready', pkg: { manifest: state.manifest, hash: state.identity.manifestHash, content: content.content, resolved: state } };
}

const REGISTRY: ModuleDescriptor[] = Object.values(modules).flatMap((raw) => {
  const r = ModuleDescriptor.safeParse(raw);
  return r.success ? [r.data] : [];
});

export interface ModuleNeed {
  requirementId: string;
  capability: string;
  minRateHz?: number;
  why: string;
  /** Registry modules that provide one of the accepted capabilities, in preference order. */
  modules: ModuleDescriptor[];
}

/** Which registry modules satisfy each required capability. */
export function moduleNeeds(m: ExperimentManifest, registry: ModuleDescriptor[] = REGISTRY): ModuleNeed[] {
  return m.apparatus.requires.map((req) => {
    const found = req.accepts.flatMap((cap) => registry.filter((mod) => mod.channels.some((c) => c.id === cap)));
    return {
      requirementId: req.id,
      capability: req.accepts[0]!,
      minRateHz: req.minRateHz ?? m.acquisition.minRateHz,
      why: req.why,
      modules: [...new Map(found.map((x) => [x.id, x])).values()],
    };
  });
}

/** Channel label from the registry, e.g. "tof.min_distance" -> "Nearest distance". */
export function channelLabel(capability: string, registry: ModuleDescriptor[] = REGISTRY): string | undefined {
  for (const mod of registry) {
    const c = mod.channels.find((ch) => ch.id === capability);
    if (c) return c.label;
  }
  return undefined;
}
