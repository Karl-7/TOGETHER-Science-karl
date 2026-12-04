/** Teacher-readable rendering of diagnostics: paths name steps by their ids, not array positions. */
import type { CompilerDiagnostic, ExperimentManifest } from '@together/protocol';

const SECTION_NAMES: Record<string, string> = {
  apparatus: 'apparatus',
  requires: 'required measurement',
  setup: 'setup step',
  variables: 'variable',
  analysis: 'analysis step',
  models: 'model',
  visualization: 'visualization',
  bindings: 'scene binding',
  plots: 'plot',
  learner: 'learner',
  acquisition: 'acquisition',
  trials: 'trials',
  conditions: 'condition',
};

/** "/analysis/2/inputs/signal" -> "analysis step 'smooth' > inputs > signal". Package file paths pass through. */
export function describePath(manifest: ExperimentManifest | undefined, pointer: string): string {
  if (!pointer) return 'package';
  if (!pointer.startsWith('/')) return pointer;
  const segs = pointer.slice(1).split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  const parts: string[] = [];
  let node: unknown = manifest;
  let lastKey = '';
  for (const seg of segs) {
    if (Array.isArray(node) && /^\d+$/.test(seg)) {
      const item: unknown = node[Number(seg)];
      const id = typeof item === 'object' && item !== null && 'id' in item ? String((item as { id: unknown }).id) : undefined;
      const noun = SECTION_NAMES[lastKey] ?? lastKey;
      parts.pop();
      parts.push(id ? `${noun} '${id}'` : `${noun} #${Number(seg) + 1}`);
      node = item;
    } else {
      parts.push(seg);
      node = typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[seg] : undefined;
      lastKey = seg;
    }
  }
  return parts.join(' > ');
}

const LEVEL: Record<CompilerDiagnostic['severity'], string> = {
  error: 'ERROR',
  warning: 'WARNING',
  'pending-test': 'NEEDS TEST',
  suggestion: 'TIP',
};

export function formatDiagnostic(d: CompilerDiagnostic, manifest?: ExperimentManifest): string {
  const where = describePath(manifest, d.path);
  const lines = [`${LEVEL[d.severity].padEnd(10)} ${d.message}`, `           where: ${where}  [${d.code}]`];
  for (const r of d.remedies ?? []) lines.push(`           fix:   ${r.label}`);
  return lines.join('\n');
}

const RANK: Record<CompilerDiagnostic['severity'], number> = { error: 0, warning: 1, 'pending-test': 2, suggestion: 3 };

export function sortDiagnostics(list: readonly CompilerDiagnostic[]): CompilerDiagnostic[] {
  return [...list].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}
