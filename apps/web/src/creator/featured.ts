// Featured labs: the committed lab files in labs/ at the repo root, plus the reference examples.
import { EXAMPLE_LABS, validateLabSpec, type LabSpec } from './spec';

const files = import.meta.glob<{ default: unknown }>('../../../../labs/*.json', { eager: true });

function load(): LabSpec[] {
  const out: LabSpec[] = [];
  const seen = new Set<string>();
  for (const mod of Object.values(files)) {
    const r = validateLabSpec(mod?.default ?? mod);
    if (r.ok && !seen.has(r.spec.id)) {
      seen.add(r.spec.id);
      out.push(r.spec);
    }
  }
  for (const l of EXAMPLE_LABS) if (!seen.has(l.id)) out.push(l);
  return out;
}

/** Every featured lab, valid and unique by id. */
export const FEATURED_LABS: readonly LabSpec[] = load();
