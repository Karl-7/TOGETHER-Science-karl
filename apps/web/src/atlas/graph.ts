// Science Atlas graph. Every edge is read from explicit package or registry metadata and carries
// the field it came from, so the page can show its source. Nothing is guessed from wording,
// except one narrow rule: a prerequisite that names another experiment (by id or short name)
// links the two as "before" and "after".
import type { ExperimentManifest, ModuleDescriptor, RequiredCapability } from '@together/protocol';
import { OPERATORS } from '@together/operators';

export type NodeKind = 'curriculum' | 'concept' | 'method' | 'experiment' | 'quantity' | 'module';
export type EdgeKind = 'curriculum' | 'prerequisite' | 'method' | 'quantity' | 'capability' | 'observes' | 'follows';

export interface AtlasNode {
  id: string;
  kind: NodeKind;
  label: string;
  /** Longer text for the details panel (full prerequisite, framework name, module name...). */
  detail?: string;
  /** Experiment only. */
  manifest?: ExperimentManifest;
  /** Module only. */
  module?: ModuleDescriptor;
  /** Module only: false when the registry names the module but describes no channels. */
  described?: boolean;
  /** Curriculum only: where the framework text can be read. */
  url?: string;
}

export interface AtlasEdge {
  id: string;
  kind: EdgeKind;
  /** Left node (or, for `follows`, the experiment to do first). */
  from: string;
  to: string;
  /** Where the relation is written down, one line per declaration. */
  sources: string[];
  /** Curriculum only: true until an educator has reviewed every declaration of this link. */
  unreviewed?: boolean;
}

export interface AtlasGraph {
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  byId: Map<string, AtlasNode>;
}

export interface AtlasModule {
  descriptor: ModuleDescriptor;
  described: boolean;
}

export const COLUMN_ORDER: NodeKind[] = ['curriculum', 'concept', 'method', 'experiment', 'quantity', 'module'];

export const COLUMN_LABEL: Record<NodeKind, string> = {
  curriculum: 'Curriculum',
  concept: 'Prerequisites',
  method: 'Methods',
  experiment: 'Experiments',
  quantity: 'Quantities',
  module: 'Instruments',
};

export const EDGE_LABEL: Record<EdgeKind, string> = {
  curriculum: 'Curriculum',
  prerequisite: 'Prerequisite',
  method: 'Method',
  quantity: 'Variable',
  capability: 'Requires',
  observes: 'Measures',
  follows: 'Do first',
};

/** Case, spacing and a trailing full stop do not make two prerequisites different. */
export function normalizeConcept(text: string): string {
  return text.trim().replace(/\s+/g, ' ').replace(/[.\s]+$/, '').toLowerCase();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The experiment a prerequisite names, if any: its full id, or the last part of the id with
 * hyphens read as spaces ("pendulum period"), as whole words.
 */
export function namesExperiment(prerequisite: string, experimentId: string): string | undefined {
  const text = prerequisite.toLowerCase();
  const id = experimentId.toLowerCase();
  if (new RegExp(`(^|[^a-z0-9.-])${escapeRe(id)}($|[^a-z0-9-])`).test(text)) return experimentId;
  const short = id.split('.').pop()!.replace(/-/g, ' ');
  if (short.includes(' ') && new RegExp(`\\b${escapeRe(short)}\\b`).test(text.replace(/-/g, ' '))) return short;
  return undefined;
}

export function buildAtlas(manifests: ExperimentManifest[], registry: AtlasModule[]): AtlasGraph {
  const nodes = new Map<string, AtlasNode>();
  const edges = new Map<string, AtlasEdge>();

  const addNode = (n: AtlasNode) => {
    if (!nodes.has(n.id)) nodes.set(n.id, n);
    return n.id;
  };
  const addEdge = (kind: EdgeKind, from: string, to: string, source: string, unreviewed?: boolean) => {
    const id = `${kind}|${from}|${to}`;
    const e = edges.get(id);
    if (e) {
      if (!e.sources.includes(source)) e.sources.push(source);
      if (unreviewed) e.unreviewed = true;
    } else edges.set(id, { id, kind, from, to, sources: [source], ...(unreviewed !== undefined ? { unreviewed } : {}) });
  };

  // One entry per experiment id (the newest version wins when a package is installed twice).
  const unique = new Map<string, ExperimentManifest>();
  for (const m of manifests) {
    const prev = unique.get(m.id);
    if (!prev || compareVersion(m.version, prev.version) > 0) unique.set(m.id, m);
  }
  const experiments = [...unique.values()];

  for (const m of registry) {
    addNode({ id: `mod:${m.descriptor.id}`, kind: 'module', label: m.descriptor.name, module: m.descriptor, described: m.described });
    for (const c of m.descriptor.channels) {
      const q = addNode({ id: `q:${c.quantity.kind}`, kind: 'quantity', label: c.quantity.kind });
      addEdge('observes', q, `mod:${m.descriptor.id}`, `registry/modules/${m.descriptor.id}.json: channel ${c.id} (${c.label}) measures ${c.quantity.kind} in ${c.quantity.unit}`);
    }
  }

  for (const m of experiments) {
    const exp = addNode({ id: `exp:${m.id}`, kind: 'experiment', label: m.title, detail: m.summary, manifest: m });
    const at = `${m.id}`;

    m.learning.curriculum.forEach((c, i) => {
      const cur = addNode({ id: `cur:${c.framework}|${c.code}`, kind: 'curriculum', label: c.code, detail: c.framework, ...(c.sourceUrl ? { url: c.sourceUrl } : {}) });
      // A curriculum mapping is a proposal until an educator reviews it; the package says which it is.
      addEdge('curriculum', cur, exp, `${at} learning.curriculum[${i}]: ${c.code} (${c.version}) "${c.note}"`, c.reviewed !== true);
    });

    m.learning.prerequisites.forEach((p, i) => {
      const key = normalizeConcept(p);
      if (!key) return;
      const con = addNode({ id: `con:${key}`, kind: 'concept', label: p.trim(), detail: p.trim() });
      addEdge('prerequisite', con, exp, `${at} learning.prerequisites[${i}]: "${p.trim()}"`);
      for (const other of experiments) {
        if (other.id === m.id) continue;
        const named = namesExperiment(p, other.id);
        if (named) addEdge('follows', `exp:${other.id}`, exp, `${at} learning.prerequisites[${i}] names "${named}": "${p.trim()}"`);
      }
    });

    m.analysis.forEach((a, i) => {
      const def = OPERATORS[a.op];
      const op = addNode({ id: `op:${a.op}`, kind: 'method', label: methodLabel(a.op), detail: def ? `${a.op}: ${def.description}` : a.op });
      addEdge('method', op, exp, `${at} analysis[${i}] (${a.id}): op ${a.op}`);
    });

    m.variables.forEach((v, i) => {
      const q = addNode({ id: `q:${v.quantity}`, kind: 'quantity', label: v.quantity });
      addEdge('quantity', exp, q, `${at} variables[${i}] ${v.id}: ${v.quantity} in ${v.unit} (${describeSource(v.source)})`);
    });

    m.apparatus.requires.forEach((r, i) => {
      r.accepts.forEach((cap, j) => {
        for (const mod of registry) {
          const ch = mod.descriptor.channels.find((c) => c.id === cap);
          if (ch) addEdge('capability', exp, `mod:${mod.descriptor.id}`, `${at} apparatus.requires[${i}] (${r.id}).accepts[${j}] = ${cap}, provided by ${mod.descriptor.id} channel "${ch.label}"`);
        }
      });
    });
  }

  return { nodes: [...nodes.values()], edges: [...edges.values()], byId: nodes };
}

/** Plain name for an analysis step ("fft" -> "Frequency spectrum"); the operator id stays in the detail. */
export function methodLabel(op: string): string {
  if (op === 'residual') return 'Difference from model';
  return OPERATORS[op]?.label ?? op;
}

function describeSource(s: ExperimentManifest['variables'][number]['source']): string {
  switch (s.kind) {
    case 'channel':
      return `channel ${s.capability}`;
    case 'manual':
      return `by hand, ${s.instrument}`;
    case 'derived':
      return `derived, node ${s.node}`;
    case 'model':
      return `model ${s.model}`;
    case 'condition':
      return 'trial condition';
  }
}

function compareVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

// ---- Neighbourhoods -------------------------------------------------------------------------

export type Role = 'selected' | 'before' | 'after' | 'related';

export interface Focus {
  nodes: Map<string, Role>;
  edges: Set<string>;
}

/** What lights up when a node is selected. */
export function focusOf(graph: AtlasGraph, id: string): Focus {
  const node = graph.byId.get(id);
  const nodes = new Map<string, Role>([[id, 'selected']]);
  const edges = new Set<string>();
  if (!node) return { nodes, edges };

  const incident = (nid: string, kinds?: EdgeKind[]) =>
    graph.edges.filter((e) => (e.from === nid || e.to === nid) && (!kinds || kinds.includes(e.kind)));
  const light = (e: AtlasEdge, role: Role = 'related') => {
    edges.add(e.id);
    for (const end of [e.from, e.to]) if (!nodes.has(end)) nodes.set(end, role);
  };

  if (node.kind === 'experiment') {
    for (const e of incident(id)) {
      if (e.kind === 'follows') light(e, e.to === id ? 'before' : 'after');
      else light(e);
    }
    return { nodes, edges };
  }

  const direct = incident(id);
  direct.forEach((e) => light(e));
  const exps = direct.flatMap((e) => [e.from, e.to]).filter((n) => n !== id && graph.byId.get(n)?.kind === 'experiment');

  // A module teaches through its experiments: light their curriculum links and prerequisites.
  // A concept, method or curriculum link needs instruments: light the experiments' modules.
  const second: EdgeKind[] | undefined =
    node.kind === 'module' ? ['curriculum', 'prerequisite'] : node.kind === 'quantity' ? undefined : ['capability'];
  if (second) for (const x of exps) incident(x, second).forEach((e) => light(e));
  return { nodes, edges };
}

// ---- Kit filter -----------------------------------------------------------------------------

/** True when the owned modules cover every required capability. */
export function runnableWith(requires: RequiredCapability[], owned: ModuleDescriptor[]): boolean {
  const caps = new Set(owned.flatMap((m) => m.channels.map((c) => c.id)));
  return requires.every((r) => r.accepts.some((a) => caps.has(a)));
}

/** Nodes and edges available with the owned modules. */
export function availability(graph: AtlasGraph, ownedIds: Set<string>): { nodes: Set<string>; edges: Set<string> } {
  const owned = graph.nodes.filter((n) => n.kind === 'module' && ownedIds.has(n.module!.id)).map((n) => n.module!);
  const nodes = new Set<string>();
  for (const n of graph.nodes) {
    if (n.kind === 'module' && ownedIds.has(n.module!.id)) nodes.add(n.id);
    if (n.kind === 'experiment' && runnableWith(n.manifest!.apparatus.requires, owned)) nodes.add(n.id);
  }
  for (const e of graph.edges) {
    // observes: quantity -> owned module; quantity: runnable experiment -> quantity;
    // curriculum / prerequisite / method: idea -> runnable experiment.
    if (e.kind === 'observes' && nodes.has(e.to)) nodes.add(e.from);
    else if (e.kind === 'quantity' && nodes.has(e.from)) nodes.add(e.to);
    else if ((e.kind === 'curriculum' || e.kind === 'prerequisite' || e.kind === 'method') && nodes.has(e.to)) nodes.add(e.from);
  }
  const edges = new Set(graph.edges.filter((e) => nodes.has(e.from) && nodes.has(e.to)).map((e) => e.id));
  return { nodes, edges };
}
