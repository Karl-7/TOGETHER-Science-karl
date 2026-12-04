// Pack every experiment into apps/web/public/library/ with index.json (LibraryEntry[]) and one
// manifest JSON per package, for the web app and the static deploy.
// Usage: npm run build:experiments [-- --skip-invalid]
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkExperimentDir, listExperimentIds, loadRegistry, renderCheck } from '../packages/library/src/node.ts';
import { buildIndex, packExperiment, unpackExperiment } from '../packages/library/src/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const skipInvalid = process.argv.includes('--skip-invalid');
const outDir = join(root, 'apps', 'web', 'public', 'library');
const packedAt = process.env.SOURCE_DATE_EPOCH
  ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString()
  : new Date().toISOString();

const { modules } = await loadRegistry(join(root, 'registry', 'modules'));
const ids = await listExperimentIds(join(root, 'experiments'));

const built = [];
const invalid = [];
for (const id of ids) {
  const result = await checkExperimentDir(join(root, 'experiments', id), id, modules);
  if (result.diagnostics.some((d) => d.severity === 'error')) {
    console.error(renderCheck(result) + '\n');
    invalid.push(id);
    continue;
  }
  const packed = await packExperiment(result.files, { packedAt });
  const verified = await unpackExperiment(packed.archive);
  if (!verified.ok) {
    console.error(`${id}: packed archive failed verification (${verified.diagnostics.map((d) => d.code).join(', ')})`);
    invalid.push(id);
    continue;
  }
  built.push(packed);
}

if (invalid.length && !skipInvalid) {
  console.error(`Library not built: ${invalid.length} experiment${invalid.length === 1 ? '' : 's'} failed checks (${invalid.join(', ')}).`);
  console.error('Fix them, or run with --skip-invalid to publish the rest.');
  process.exit(1);
}

// Everything checked: replace the generated folder's contents so withdrawn experiments disappear.
await mkdir(outDir, { recursive: true });
for (const name of await readdir(outDir)) {
  if (name.endsWith('.tgpkg') || name.endsWith('.json')) await rm(join(outDir, name));
}
const entries = [];
for (const packed of built) {
  const base = `${packed.manifest.id}-${packed.manifest.version}`;
  await writeFile(join(outDir, `${base}.tgpkg`), packed.archive);
  await writeFile(join(outDir, `${base}.json`), JSON.stringify(packed.manifest, null, 2) + '\n');
  entries.push({ manifest: packed.manifest, packageHash: packed.hash, href: `library/${base}.tgpkg` });
  console.log(`packed ${base}.tgpkg`);
}
const index = buildIndex(entries);
await writeFile(join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`\nWrote apps/web/public/library/index.json with ${index.length} experiment${index.length === 1 ? '' : 's'}${invalid.length ? ` (skipped: ${invalid.join(', ')})` : ''}.`);
