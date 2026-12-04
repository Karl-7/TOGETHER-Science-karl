// Instrument conformance: check a module description and measure a real capture against it.
// Usage:
//   node --import tsx scripts/conformance.mjs --descriptor registry/modules/distance_sensor.json \
//     --capture fixtures/recorded/<file>.ndjson [--out evidence/conformance/<name>.json]
//     [--label "..."] [--origin "..."] [--synthetic] [--keep-backlog] [--no-coverage]
// Without --capture only the description is checked. Exit code 1 when any check fails.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCapture, checkDescriptor, coverageImpact, renderReport } from '../packages/conformance/src/index.ts';
import { listExperimentIds, loadRegistry, readExperimentDir } from '../packages/library/src/node.ts';
import { readManifest } from '../packages/library/src/archive.ts';
import { ModuleDescriptor } from '../packages/protocol/src/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
};
const rel = (p) => relative(root, resolve(p)).split('\\').join('/');

const descriptorPath = opt('descriptor');
if (!descriptorPath) {
  console.error('Usage: node --import tsx scripts/conformance.mjs --descriptor <module.json> [--capture <file.ndjson>] [--out <report.json>]');
  process.exit(2);
}
const descJson = JSON.parse(await readFile(descriptorPath, 'utf8'));
const capturePath = opt('capture');

if (!capturePath) {
  const d = checkDescriptor(descJson);
  console.log(`Description check: ${d.moduleId ?? '(no id)'} - ${d.verdict.toUpperCase()}`);
  for (const c of d.checks) console.log(`  ${c.status.toUpperCase().padEnd(4)}  ${c.title.padEnd(24)} ${c.message}`);
  process.exit(d.verdict === 'fail' ? 1 : 0);
}

const generatedAt = new Date().toISOString().slice(0, 10);
const report = checkCapture(descJson, await readFile(capturePath, 'utf8'), {
  file: rel(capturePath),
  label: opt('label'),
  origin: opt('origin'),
  sourceKind: flag('synthetic') ? 'synthetic-fixture' : 'physical-recorded',
  dropBacklog: !flag('keep-backlog'),
  generatedAt,
});

let impact = [];
const parsed = ModuleDescriptor.safeParse(descJson);
if (!flag('no-coverage') && parsed.success) {
  const { modules } = await loadRegistry(join(root, 'registry', 'modules'));
  const experimentsRoot = join(root, 'experiments');
  const catalog = [];
  for (const id of await listExperimentIds(experimentsRoot)) {
    const { files } = await readExperimentDir(join(experimentsRoot, id));
    const { manifest } = readManifest(files);
    if (manifest) catalog.push(manifest);
  }
  impact = [coverageImpact(parsed.data, catalog, modules)];
  if (report.channels.some((c) => c.rate)) impact.push(coverageImpact(parsed.data, catalog, modules, { report }));
}

console.log(renderReport(report, impact));

const out = opt('out');
if (out) {
  await mkdir(dirname(resolve(out)), { recursive: true });
  await writeFile(out, JSON.stringify({ ...report, coverageImpact: impact }, null, 2) + '\n', 'utf8');
  console.log(`\nSaved ${rel(out)}`);
}
process.exit(report.verdict === 'fail' ? 1 : 0);
