/**
 * Module registry for compiles when a request carries no station profile.
 * The descriptors come from modules.generated.json, a data-only copy of registry/modules/*.json written by
 * scripts/sync-registry.mjs (run by `npm run build`; registry.test.ts fails when the copy drifts).
 * It is a JSON import, so the serverless bundle contains it and nothing is loaded at run time.
 * Descriptors that fail validation are skipped.
 */
import { ModuleDescriptor } from '@together/protocol';
import GENERATED from './modules.generated.json';

export const MODULE_REGISTRY: ModuleDescriptor[] = (GENERATED as unknown[]).flatMap((raw) => {
  const r = ModuleDescriptor.safeParse(raw);
  return r.success ? [r.data] : [];
});
