// Generate JSON Schema files from the zod protocol into docs/schema/, so tools in any language can
// validate experiment packages, station profiles and bridge traffic without TypeScript.
// Usage: node --import tsx scripts/gen-schema.mjs [--check]
//   --check  exit 1 if a file in docs/schema/ differs from what the protocol would generate.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zodToJsonSchema } from 'zod-to-json-schema';
import * as P from '../packages/protocol/src/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'docs', 'schema');
const check = process.argv.includes('--check');

/** File name -> [zod schema, title, description]. Descriptions say where each document appears. */
const SCHEMAS = {
  'experiment-manifest': [P.ExperimentManifest, 'ExperimentManifest',
    'An experiment package manifest (experiments/<id>/experiment.yaml). YAML authors may omit fields that have defaults.'],
  'sample': [P.Sample, 'Sample',
    'One normalized observation, as emitted by every adapter and carried in bridge "samples" messages.'],
  'station-profile': [P.StationProfile, 'StationProfile',
    'The instrument a run was made on: board, firmware, placed modules, available channels and configuration hash.'],
  'module-descriptor': [P.ModuleDescriptor, 'ModuleDescriptor',
    'One instrument module in the capability registry (registry/modules/<id>.json).'],
  'bridge-message': [P.BridgeMessage, 'BridgeMessage',
    'A message from the local bridge to the app over ws://127.0.0.1:8787.'],
  'bridge-command': [P.BridgeCommand, 'BridgeCommand',
    'A command from the app to the local bridge.'],
  'compile-report': [P.CompileReport, 'CompileReport',
    'The compiler output for one manifest against a station or the module registry.'],
  'run-record': [P.RunRecord, 'RunRecord',
    'An append-only record of one run: experiment and station identity, trials, derived outputs and annotations.'],
  'library-entry': [P.LibraryEntry, 'LibraryEntry',
    'One row of the library catalog (library/index.json is an array of these).'],
};

function generate(name, [schema, title, description]) {
  // zod strips unknown keys rather than rejecting them (the compiler reports them as UNKNOWN_FIELD
  // warnings), so the JSON Schema allows additional properties too and accepts exactly what zod accepts.
  const body = zodToJsonSchema(schema, { target: 'jsonSchema7', $refStrategy: 'root', removeAdditionalStrategy: 'strict' });
  delete body.$schema;
  const doc = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title,
    description: `${description} Generated from packages/protocol (protocol ${P.PROTOCOL_VERSION}) by scripts/gen-schema.mjs; do not edit by hand.`,
    ...body,
  };
  return JSON.stringify(doc, null, 2) + '\n';
}

await mkdir(outDir, { recursive: true });
let stale = 0;
for (const [name, entry] of Object.entries(SCHEMAS)) {
  const file = join(outDir, `${name}.schema.json`);
  const text = generate(name, entry);
  if (check) {
    const current = await readFile(file, 'utf8').catch(() => '');
    if (current.replace(/\r\n/g, '\n') !== text) {
      console.error(`docs/schema/${name}.schema.json is out of date.`);
      stale++;
    }
  } else {
    await writeFile(file, text);
    console.log(`wrote docs/schema/${name}.schema.json`);
  }
}
if (check) {
  if (stale) {
    console.error('Run: node --import tsx scripts/gen-schema.mjs');
    process.exit(1);
  }
  console.log(`All ${Object.keys(SCHEMAS).length} schema files match protocol ${P.PROTOCOL_VERSION}.`);
}
