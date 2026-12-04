// Check experiment folders: package layout, manifest, and compilation against the module registry.
// Usage: npm run exp:validate [-- <id> ...]
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkExperimentDir, listExperimentIds, loadRegistry, renderCheck } from '../packages/library/src/node.ts';
import { formatDiagnostic } from '../packages/library/src/explain.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const experimentsRoot = join(root, 'experiments');
const requested = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const ids = requested.length ? requested : await listExperimentIds(experimentsRoot);
const all = await listExperimentIds(experimentsRoot);

const { modules, diagnostics: registryDiagnostics } = await loadRegistry(join(root, 'registry', 'modules'));
console.log(`Checking ${ids.length} experiment${ids.length === 1 ? '' : 's'} against ${modules.length} instrument module${modules.length === 1 ? '' : 's'}.\n`);
for (const d of registryDiagnostics) console.log(formatDiagnostic(d) + '\n');

let failed = 0;
for (const id of ids) {
  if (!all.includes(id)) {
    console.log(`${id}\n  ERROR      There is no folder experiments/${id}.\n`);
    failed++;
    continue;
  }
  const result = await checkExperimentDir(join(experimentsRoot, id), id, modules);
  console.log(renderCheck(result) + '\n');
  if (result.diagnostics.some((d) => d.severity === 'error')) failed++;
}

console.log(failed ? `${failed} of ${ids.length} experiment${ids.length === 1 ? '' : 's'} need fixing.` : `All ${ids.length} experiment${ids.length === 1 ? '' : 's'} passed.`);
process.exit(failed ? 1 : 0);
