/**
 * Shared compile context: indexes over the manifest, channel resolution against the station and the
 * module registry, reference parsing and observability tracing. Checks and repairs read from it.
 */
import type {
  AnalysisNode, ChannelCapability, CompilerDiagnostic, DiagnosticSeverity, ExperimentManifest, ModelSpec,
  ModuleDescriptor, Remedy, StationProfile, Variable,
} from '@together/protocol';
import type { Shape } from './ops';
import { pointer } from './parse';

export type RefKind = 'channel' | 'var' | 'node' | 'model';
export interface Ref {
  kind: RefKind;
  id: string;
}

const REF_RE = /^(channel|var|node|model):([A-Za-z0-9_.\-]+)$/;
export function parseRef(s: string): Ref | undefined {
  const m = REF_RE.exec(s.trim());
  return m ? { kind: m[1] as RefKind, id: m[2]! } : undefined;
}

export interface ChannelHit {
  channel: ChannelCapability;
  onStation: boolean;
  /** Index into apparatus.requires when the reference is declared there. */
  reqIndex?: number;
}

export interface ValueInfo {
  unit?: string;
  xUnit?: string;
  shape?: Shape;
}

export interface Trace {
  variable: string;
  roots: string[];
  conditionalOn: string[];
}

export interface RegistryChannel {
  channel: ChannelCapability;
  module: ModuleDescriptor;
}

export class CompileContext {
  readonly vars = new Map<string, { v: Variable; i: number }>();
  readonly nodes = new Map<string, { n: AnalysisNode; i: number }>();
  readonly models = new Map<string, { m: ModelSpec; i: number }>();
  /** requirement id -> chosen channel id */
  readonly resolved: Record<string, string> = Object.create(null) as Record<string, string>;
  readonly nodeInfo = new Map<string, ValueInfo>();
  readonly diagnostics: CompilerDiagnostic[] = [];
  private readonly undeclaredReported = new Set<string>();
  private readonly traceCache = new Map<string, Trace>();

  constructor(
    readonly manifest: ExperimentManifest,
    readonly station: StationProfile | undefined,
    readonly registry: ModuleDescriptor[],
  ) {
    manifest.variables.forEach((v, i) => { if (!this.vars.has(v.id)) this.vars.set(v.id, { v, i }); });
    manifest.analysis.forEach((n, i) => { if (!this.nodes.has(n.id)) this.nodes.set(n.id, { n, i }); });
    manifest.models.forEach((m, i) => { if (!this.models.has(m.id)) this.models.set(m.id, { m, i }); });
  }

  add(severity: DiagnosticSeverity, code: string, path: string | (string | number)[], message: string, remedies: Remedy[] = []): CompilerDiagnostic {
    const d: CompilerDiagnostic = { severity, code, path: typeof path === 'string' ? path : pointer(path), message, remedies };
    this.diagnostics.push(d);
    return d;
  }

  // -------------------------------------------------------------------------------------------
  // Channels
  // -------------------------------------------------------------------------------------------

  stationChannel(id: string | undefined): ChannelCapability | undefined {
    return id ? this.station?.channels.find((c) => c.id === id) : undefined;
  }

  registryChannel(id: string | undefined): RegistryChannel | undefined {
    if (!id) return undefined;
    for (const module of this.registry) {
      const channel = module.channels.find((c) => c.id === id);
      if (channel) return { channel, module };
    }
    return undefined;
  }

  /** Station channel first (it carries measured rates), then the registry description. */
  channel(id: string | undefined): ChannelCapability | undefined {
    return this.stationChannel(id) ?? this.registryChannel(id)?.channel;
  }

  /** Every channel known to the station or the registry, station first, without duplicates. */
  allChannels(): { channel: ChannelCapability; onStation: boolean; module?: ModuleDescriptor }[] {
    const out: { channel: ChannelCapability; onStation: boolean; module?: ModuleDescriptor }[] = [];
    const seen = new Set<string>();
    for (const c of this.station?.channels ?? []) { seen.add(c.id); out.push({ channel: c, onStation: true, module: this.registryChannel(c.id)?.module }); }
    for (const module of this.registry) for (const c of module.channels) if (!seen.has(c.id)) { seen.add(c.id); out.push({ channel: c, onStation: false, module }); }
    return out;
  }

  isCalibrated(channelId: string): boolean {
    return (this.station?.calibrations ?? []).some((c) => c === channelId || c.includes(channelId));
  }

  /**
   * Resolve a capability reference (a requirement id or a channel id) to a concrete channel.
   * `path` is where to report an undeclared channel.
   */
  resolveCapability(cap: string, path?: (string | number)[]): ChannelHit | undefined {
    const reqs = this.manifest.apparatus.requires;
    const byId = reqs.findIndex((r) => r.id === cap);
    if (byId >= 0) {
      const req = reqs[byId]!;
      const chosen = this.resolved[req.id];
      const st = this.stationChannel(chosen);
      if (st) return { channel: st, onStation: true, reqIndex: byId };
      const reg = this.channel(chosen ?? req.accepts[0]) ?? req.accepts.map((a) => this.channel(a)).find(Boolean);
      return reg ? { channel: reg, onStation: false, reqIndex: byId } : undefined;
    }
    const byAccept = reqs.findIndex((r) => r.accepts.includes(cap));
    if (byAccept >= 0) {
      const req = reqs[byAccept]!;
      const st = this.stationChannel(cap) ?? this.stationChannel(this.resolved[req.id]);
      if (st) return { channel: st, onStation: true, reqIndex: byAccept };
      const reg = this.channel(cap);
      return reg ? { channel: reg, onStation: false, reqIndex: byAccept } : undefined;
    }
    const st = this.stationChannel(cap);
    const reg = st ?? this.registryChannel(cap)?.channel;
    if (reg && path && !this.undeclaredReported.has(cap)) {
      this.undeclaredReported.add(cap);
      this.add('warning', 'REQUIREMENT_UNDECLARED', path, `"${cap}" is used but not listed as required hardware, so a station cannot be checked for it before the lesson.`, [
        {
          label: `List ${reg.label} (${cap}) as a required capability`,
          patch: [{ op: 'add', path: '/apparatus/requires/-', value: { id: cap.replace(/[^a-z0-9_]/gi, '_'), accepts: [cap], why: `Provides ${reg.label}.` } }],
        },
      ]);
    }
    return reg ? { channel: reg, onStation: !!st } : undefined;
  }

  // -------------------------------------------------------------------------------------------
  // References
  // -------------------------------------------------------------------------------------------

  refExists(ref: Ref): boolean {
    switch (ref.kind) {
      case 'channel': return !!this.resolveCapability(ref.id);
      case 'var': return this.vars.has(ref.id);
      case 'node': return this.nodes.has(ref.id);
      case 'model': return this.models.has(ref.id);
    }
  }

  /** Unit and shape of the value behind a reference, as far as it is known before running. */
  infoOf(ref: Ref, path?: (string | number)[]): ValueInfo {
    switch (ref.kind) {
      case 'channel': {
        const hit = this.resolveCapability(ref.id, path);
        return hit ? { unit: hit.channel.quantity.unit, shape: channelShape(hit.channel), xUnit: 's' } : {};
      }
      case 'var': {
        const e = this.vars.get(ref.id);
        if (!e) return {};
        const src = e.v.source;
        if (src.kind === 'channel') {
          const hit = this.resolveCapability(src.capability);
          return { unit: e.v.unit, shape: hit ? channelShape(hit.channel) : undefined, xUnit: 's' };
        }
        if (src.kind === 'derived') return { unit: e.v.unit, shape: this.nodeInfo.get(src.node)?.shape };
        return { unit: e.v.unit };
      }
      case 'node':
        return this.nodeInfo.get(ref.id) ?? {};
      case 'model': {
        const m = this.models.get(ref.id)?.m;
        return m ? { unit: m.output.unit } : {};
      }
    }
  }

  /** Analysis nodes a reference depends on directly (through variables and models too). */
  nodeDeps(refStr: string, seen = new Set<string>()): Set<string> {
    const out = new Set<string>();
    const ref = parseRef(refStr);
    if (!ref || seen.has(refStr)) return out;
    seen.add(refStr);
    if (ref.kind === 'node') out.add(ref.id);
    else if (ref.kind === 'var') {
      const src = this.vars.get(ref.id)?.v.source;
      if (src?.kind === 'derived') out.add(src.node);
      if (src?.kind === 'model') for (const d of this.nodeDeps(`model:${src.model}`, seen)) out.add(d);
    } else if (ref.kind === 'model') {
      const m = this.models.get(ref.id)?.m;
      for (const s of Object.values(m?.symbols ?? {})) if (s.from) for (const d of this.nodeDeps(s.from, seen)) out.add(d);
    }
    return out;
  }

  // -------------------------------------------------------------------------------------------
  // Observability
  // -------------------------------------------------------------------------------------------

  traceRef(refStr: string, seen = new Set<string>()): { roots: Set<string>; conditionalOn: Set<string> } {
    const roots = new Set<string>();
    const conditionalOn = new Set<string>();
    const merge = (r: { roots: Set<string>; conditionalOn: Set<string> }) => {
      r.roots.forEach((x) => roots.add(x));
      r.conditionalOn.forEach((x) => conditionalOn.add(x));
    };
    const ref = parseRef(refStr);
    if (!ref || seen.has(refStr)) return { roots, conditionalOn };
    seen.add(refStr);
    switch (ref.kind) {
      case 'channel': {
        const hit = this.resolveCapability(ref.id);
        if (hit) roots.add(`channel:${hit.channel.id}`);
        break;
      }
      case 'var': {
        const v = this.vars.get(ref.id)?.v;
        if (!v) break;
        const s = v.source;
        if (s.kind === 'channel') merge(this.traceRef(`channel:${s.capability}`, seen));
        else if (s.kind === 'manual') roots.add(`manual:${s.instrument}`);
        else if (s.kind === 'condition') roots.add(`condition:${v.id}`);
        else if (s.kind === 'derived') merge(this.traceRef(`node:${s.node}`, seen));
        else merge(this.traceRef(`model:${s.model}`, seen));
        break;
      }
      case 'node': {
        const n = this.nodes.get(ref.id)?.n;
        if (!n) break;
        for (const r of Object.values(n.inputs)) merge(this.traceRef(r, seen));
        if (n.op === 'model_eval' && typeof n.params.model === 'string') merge(this.traceRef(`model:${n.params.model}`, seen));
        break;
      }
      case 'model': {
        const m = this.models.get(ref.id)?.m;
        if (!m) break;
        conditionalOn.add(`model:${m.id}`);
        for (const s of Object.values(m.symbols)) if (s.from) merge(this.traceRef(s.from, seen));
        break;
      }
    }
    return { roots, conditionalOn };
  }

  trace(variableId: string): Trace {
    const hit = this.traceCache.get(variableId);
    if (hit) return hit;
    const r = this.traceRef(`var:${variableId}`);
    const t: Trace = { variable: variableId, roots: [...r.roots].sort(), conditionalOn: [...r.conditionalOn].sort() };
    this.traceCache.set(variableId, t);
    return t;
  }

  /**
   * Channels at the root of a reference. With a station, only channels it actually has (their measured
   * rates are facts about this bench); without one, the registry descriptions.
   */
  rootChannels(refStr: string): ChannelCapability[] {
    return [...this.traceRef(refStr).roots]
      .filter((r) => r.startsWith('channel:'))
      .map((r) => r.slice('channel:'.length))
      .map((id) => (this.station ? this.stationChannel(id) : this.registryChannel(id)?.channel))
      .filter((c): c is ChannelCapability => !!c);
  }

  /** All analysis nodes upstream of (and including) a reference, nearest first. */
  upstreamNodes(refStr: string, seen = new Set<string>()): AnalysisNode[] {
    const out: AnalysisNode[] = [];
    const ref = parseRef(refStr);
    if (!ref || seen.has(refStr)) return out;
    seen.add(refStr);
    if (ref.kind === 'node') {
      const n = this.nodes.get(ref.id)?.n;
      if (!n) return out;
      out.push(n);
      for (const r of Object.values(n.inputs)) out.push(...this.upstreamNodes(r, seen));
    } else if (ref.kind === 'var') {
      const s = this.vars.get(ref.id)?.v.source;
      if (s?.kind === 'derived') out.push(...this.upstreamNodes(`node:${s.node}`, seen));
    }
    return out;
  }
}

export function channelShape(c: ChannelCapability): Shape {
  if (c.shape === 'grid') return 'grid-frames';
  if (c.shape === 'event') return 'events';
  return 'series';
}

/** Plain text for an id: "tof.min_distance" -> "Minimum distance (tof.min_distance)". */
export const describeChannel = (c: ChannelCapability) => `${c.label} (${c.id})`;
