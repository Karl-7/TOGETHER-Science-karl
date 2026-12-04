/**
 * @together/compiler: turns an experiment manifest into a checked, executable plan against a real
 * instrument. Validation, capability resolution, observability, unit and sampling checks, repair.
 */
import type { ExperimentManifest, ModuleDescriptor, StationProfile } from '@together/protocol';
import { CompileContext, type Trace } from './context';

export { parseManifest, pointer, MAX_MANIFEST_BYTES, type ParseResult } from './parse';
export { compile, readinessOf, COMPILER_VERSION, SCENE_IDS, type CompileOptions } from './compile';
export { hashManifest, hashManifestAsync, canonicalJson, sha256Hex, type HashOptions } from './hash';
export {
  parseExpression, evaluateExpression, evaluateQuantity, checkExpressionDimensions, expressionSymbols,
  ExpressionError, FUNCTIONS, type ExprNode, type DimResult, type DimIssue,
} from './expression';
export { REPAIRS, type RepairRule } from './repairs';
export { parseRef, CompileContext, type Ref, type Trace } from './context';
export { operatorIds } from './ops';

/** Trace one variable back to its raw sources (channels, manual readings, trial conditions). */
export function traceVariable(
  manifest: ExperimentManifest,
  variableId: string,
  opts: { station?: StationProfile; registry?: ModuleDescriptor[] } = {},
): Trace {
  const ctx = new CompileContext(manifest, opts.station, opts.registry ?? []);
  // Resolve requirements the same way compile() does, so roots name the chosen channels.
  for (const req of manifest.apparatus.requires) {
    const found = opts.station ? req.accepts.find((a) => ctx.stationChannel(a)) : req.accepts.find((a) => ctx.registryChannel(a));
    if (found) ctx.resolved[req.id] = found;
  }
  return ctx.trace(variableId);
}
