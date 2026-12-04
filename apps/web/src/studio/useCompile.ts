// Live validation: every draft change invalidates the previous result at once (no stale success),
// then the compiler runs after a short pause. Studio adds its own dependency checks on top.
import { useEffect, useRef, useState } from 'react';
import { ExperimentManifest as ManifestSchema } from '@together/protocol';
import type { CompileReport, CompilerDiagnostic, ExperimentManifest, ModuleDescriptor, StationProfile } from '@together/protocol';
import { compiler } from './compat';

export type CheckState =
  | { status: 'checking'; diagnostics: CompilerDiagnostic[] }
  | { status: 'done'; report: CompileReport; diagnostics: CompilerDiagnostic[] }
  | { status: 'unavailable'; diagnostics: CompilerDiagnostic[] };

function schemaDiagnostics(m: unknown): CompilerDiagnostic[] {
  const r = ManifestSchema.safeParse(m);
  if (r.success) return [];
  return r.error.issues.map((i) => ({
    severity: 'error' as const,
    code: 'SCHEMA',
    path: '/' + i.path.join('/'),
    message: `${i.path.join(' › ') || 'Experiment'}: ${i.message}`,
    remedies: [],
  }));
}

/** Dependency checks Studio runs itself so a removed requirement is flagged immediately. */
export function studioDiagnostics(m: ExperimentManifest): CompilerDiagnostic[] {
  const out: CompilerDiagnostic[] = [];
  const required = new Set(m.apparatus.requires.flatMap((r) => r.accepts));
  const nodes = new Set(m.analysis.map((n) => n.id));
  const models = new Set(m.models.map((x) => x.id));
  const vars = new Set(m.variables.map((v) => v.id));
  m.variables.forEach((v, i) => {
    const s = v.source;
    if (s.kind === 'channel' && !required.has(s.capability)) {
      out.push({
        severity: 'error',
        code: 'CAPABILITY_NOT_REQUIRED',
        path: `/variables/${i}/source/capability`,
        message: `"${v.label || v.id}" reads ${s.capability}, but the experiment no longer requires that channel.`,
        remedies: [
          { label: `Require ${s.capability}`, patch: [{ op: 'add', path: '/apparatus/requires/-', value: { id: s.capability.replace(/[^a-z0-9]+/gi, '_'), accepts: [s.capability], why: `Needed for ${v.label || v.id}.` } }] },
          { label: `Remove "${v.label || v.id}"`, patch: [{ op: 'remove', path: `/variables/${i}` }] },
        ],
      });
    }
    if (s.kind === 'derived' && !nodes.has(s.node))
      out.push({ severity: 'error', code: 'MISSING_NODE', path: `/variables/${i}/source/node`, message: `"${v.label || v.id}" comes from analysis step "${s.node}", which does not exist.`, remedies: [] });
    if (s.kind === 'model' && !models.has(s.model))
      out.push({ severity: 'error', code: 'MISSING_MODEL', path: `/variables/${i}/source/model`, message: `"${v.label || v.id}" comes from model "${s.model}", which does not exist.`, remedies: [] });
  });
  m.analysis.forEach((n, i) => {
    Object.entries(n.inputs).forEach(([name, ref]) => {
      const [kind, id = ''] = ref.split(':');
      const ok = kind === 'var' ? vars.has(id) : kind === 'node' ? nodes.has(id) && id !== n.id : kind === 'model' ? models.has(id) : kind === 'channel' ? required.has(id) : false;
      if (!ok)
        out.push({ severity: 'error', code: 'BROKEN_INPUT', path: `/analysis/${i}/inputs/${name}`, message: `Step "${n.label || n.id}" input "${name}" points to ${ref || 'nothing'}, which is not available.`, remedies: [] });
    });
  });
  m.acquisition.trials.conditions.forEach((c, i) => {
    if (!vars.has(c.variable))
      out.push({ severity: 'error', code: 'MISSING_CONDITION_VARIABLE', path: `/acquisition/trials/conditions/${i}/variable`, message: `A trial condition uses "${c.variable}", which is not a variable.`, remedies: [{ label: 'Remove this condition', patch: [{ op: 'remove', path: `/acquisition/trials/conditions/${i}` }] }] });
  });
  return out;
}

function localChecks(m: ExperimentManifest): CompilerDiagnostic[] {
  const schema = schemaDiagnostics(m);
  try {
    return merge(schema, studioDiagnostics(m));
  } catch {
    return schema;
  }
}

function merge(primary: CompilerDiagnostic[], extra: CompilerDiagnostic[]): CompilerDiagnostic[] {
  const seen = new Set(primary.filter((d) => d.severity === 'error').map((d) => d.path));
  return [...primary, ...extra.filter((d) => !seen.has(d.path))];
}

export function useCompile(
  manifest: ExperimentManifest | undefined,
  ctx: { station?: StationProfile; registry: ModuleDescriptor[] },
  delayMs = 300,
): CheckState {
  const [state, setState] = useState<CheckState>({ status: 'checking', diagnostics: [] });
  const seq = useRef(0);
  const { station, registry } = ctx;

  useEffect(() => {
    if (!manifest) return;
    const my = ++seq.current;
    const local = localChecks(manifest);
    // Invalidate synchronously: the previous verdict no longer describes this draft.
    setState({ status: 'checking', diagnostics: local });
    const timer = setTimeout(async () => {
      if (!compiler.compile) {
        if (my === seq.current) setState({ status: 'unavailable', diagnostics: local });
        return;
      }
      try {
        const report = await compiler.compile(manifest, { station, registry });
        if (my !== seq.current) return;
        setState({ status: 'done', report, diagnostics: merge(report.diagnostics, local) });
      } catch (err) {
        if (my !== seq.current) return;
        const crash: CompilerDiagnostic = { severity: 'error', code: 'CHECK_FAILED', path: '', message: `The checker stopped on this draft: ${(err as Error).message}`, remedies: [] };
        setState({ status: 'unavailable', diagnostics: [crash, ...local] });
      }
    }, delayMs);
    return () => clearTimeout(timer);
  }, [manifest, station, registry, delayMs]);

  return state;
}

/** One-shot compile used for AI proposals (shown immediately, before anything is accepted). */
export async function compileOnce(m: ExperimentManifest, ctx: { station?: StationProfile; registry: ModuleDescriptor[] }): Promise<CheckState> {
  const local = localChecks(m);
  if (!compiler.compile) return { status: 'unavailable', diagnostics: local };
  try {
    const report = await compiler.compile(m, ctx);
    return { status: 'done', report, diagnostics: merge(report.diagnostics, local) };
  } catch (err) {
    return { status: 'unavailable', diagnostics: [{ severity: 'error', code: 'CHECK_FAILED', path: '', message: (err as Error).message, remedies: [] }, ...local] };
  }
}

export const errorCount = (s: CheckState) => s.diagnostics.filter((d) => d.severity === 'error').length;

/** Publishing and rehearsal need a finished compile with no errors. */
export function canPublish(s: CheckState): boolean {
  return s.status === 'done' && errorCount(s) === 0 && s.report.readiness !== 'invalid';
}
