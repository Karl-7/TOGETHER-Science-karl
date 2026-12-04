// Pack one experiment into dist/packages/<id>-<version>.tgpkg after a full check.
// Usage: npm run exp:pack -- <id>
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkExperimentDir, listExperimentIds, loadRegistry, renderCheck } from '../packages/library/src/node.ts';
import { formatBytes, packExperiment, unpackExperiment } from '../packages/library/src/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const id = process.argv[2];
if (!id) {
  console.error('Name the experiment to pack, e.g.  npm run exp:pack -- kinematics.distance-basics');
  process.exit(1);
}
if (!(await listExperimentIds(join(root, 'experiments'))).includes(id)) {
  console.error(`There is no folder experiments/${id}.`);
  process.exit(1);
}

const { modules } = await loadRegistry(join(root, 'registry', 'modules'));
const result = await checkExperimentDir(join(root, 'experiments', id), id, modules);
if (result.diagnostics.some((d) => d.severity === 'error')) {
  console.error(renderCheck(result));
  console.error('\nNot packed: fix the errors above first.');
  process.exit(1);
}

const packed = await packExperiment(result.files);
const check = await unpackExperiment(packed.archive);
if (!check.ok) {
  console.error('The packed archive failed its own verification:');
  for (const d of check.diagnostics) console.error(`  ${d.code}: ${d.message}`);
  process.exit(1);
}

const outDir = join(root, 'dist', 'packages');
const file = `${id}-${packed.manifest.version}.tgpkg`;
await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, file), packed.archive);
console.log(`Packed dist/packages/${file}
  files:         ${packed.meta.files.length}
  size:          ${formatBytes(packed.archive.length)}
  package hash:  ${packed.hash}
  manifest hash: ${packed.manifestHash}`);
