// Loads one experiment package from the repo sources (manifest, content Markdown) plus the module
// registry, so every printed page is generated from the same files the runtime executes.
import { useEffect, useState } from 'react';
import { ModuleDescriptor, type CompilerDiagnostic, type ExperimentManifest } from '@together/protocol';
import { hashManifest, parseManifest } from '@together/compiler';

const manifests = import.meta.glob('../../../../experiments/*/experiment.yaml', { query: '?raw', import: 'default' });
const contents = import.meta.glob('../../../../experiments/*/content/**/*.md', { query: '?raw', import: 'default' });
const modules = import.meta.glob('../../../../registry/modules/*.json', { import: 'default', eager: true });

export type Lang = 'en' | 'sv';

export interface PrintPackage {
  manifest: ExperimentManifest;
  hash: string;
  /** content[lang][name] = Markdown, e.g. content.en.teacher. */
  content: Partial<Record<Lang, Record<string, string>>>;
  diagnostics: CompilerDiagnostic[];
}

export type LoadState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'invalid'; diagnostics: CompilerDiagnostic[] }
  | { status: 'ready'; pkg: PrintPackage };

const folderOf = (path: string) => path.match(/experiments\/([^/]+)\//)?.[1];

export async function loadPrintPackage(id: string): Promise<LoadState> {
  const entry = Object.entries(manifests).find(([p]) => folderOf(p) === id);
  if (!entry || id.startsWith('_')) return { status: 'missing' };
  const { manifest, diagnostics } = parseManifest((await entry[1]()) as string);
  if (!manifest) return { status: 'invalid', diagnostics };
  const content: PrintPackage['content'] = {};
  for (const [path, load] of Object.entries(contents)) {
    if (folderOf(path) !== id) continue;
    const m = path.match(/\/content\/(?:(sv)\/)?([a-z0-9_-]+)\.md$/i);
    if (!m) continue;
    const lang: Lang = m[1] ? 'sv' : 'en';
    (content[lang] ??= {})[m[2]!.toLowerCase()] = (await load()) as string;
  }
  return { status: 'ready', pkg: { manifest, hash: hashManifest(manifest), content, diagnostics } };
}

export function usePrintPackage(id: string | undefined): LoadState {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    if (!id) setState({ status: 'missing' });
    else void loadPrintPackage(id).then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [id]);
  return state;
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
