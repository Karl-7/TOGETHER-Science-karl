// Scaffold a new experiment folder from experiments/_template.
// Usage: npm run exp:new -- <family>.<name> [--title "Human title"]
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExperimentManifest } from '../packages/protocol/src/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const titleFlag = args.indexOf('--title');
const title = titleFlag >= 0 ? args.splice(titleFlag, 2)[1] : undefined;
const id = args[0];

const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

if (!id) fail('Give the new experiment an id, e.g.  npm run exp:new -- mechanics.ramp-race');
if (!/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(id)) {
  fail(`"${id}" is not a valid experiment id. Use lower-case words joined by a dot and hyphens, e.g. mechanics.ramp-race`);
}

const dir = join(root, 'experiments', id);
if (await stat(dir).then(() => true, () => false)) fail(`experiments/${id} already exists.`);

const families = ExperimentManifest.shape.family.options;
const prefix = id.split('.')[0];
const family = families.includes(prefix) ? prefix : undefined;
const name = id.split('.').slice(1).join(' ').replace(/-/g, ' ');
const humanTitle = title ?? name.charAt(0).toUpperCase() + name.slice(1);
const yamlString = (s) => (/^[\p{L}\p{N}][\p{L}\p{N} ,.'()-]*$/u.test(s) ? s : JSON.stringify(s));

let yaml = await readFile(join(root, 'experiments', '_template', 'experiment.yaml'), 'utf8');
yaml = yaml
  .replace(/^# Template used by.*\r?\n/m, '')
  .replace(/^id: .*$/m, `id: ${id}`)
  .replace(/^version: .*$/m, 'version: 0.1.0')
  .replace(/^title: .*$/m, `title: ${yamlString(humanTitle)}`);
if (family) yaml = yaml.replace(/^family: .*$/m, `family: ${family}`);

const readme = `# ${humanTitle}

\`${id}\` - one paragraph for other teachers: what students investigate, what they need, and how long it takes.

## Files

- \`experiment.yaml\` - the executable experiment (checked with \`npm run exp:validate -- ${id}\`)
- \`content/teacher-notes.md\` - preparation, timing, expected results, common mistakes
- \`content/student-sheet.md\` - what students read and fill in
- \`fixtures/\` - recorded runs (\`fixtures/recorded/*.ndjson\`) or labelled rehearsal data (\`fixtures/synthetic/*.ndjson\`)
- \`assets/\` - images or 3D models (png, jpg, webp, gif, svg, glb, gltf)
`;

const teacher = `# ${humanTitle}: teacher notes

## Before the lesson

## During the lesson

## What students should find

## Common mistakes
`;

const student = `# ${humanTitle}

## Question

## My prediction

## What I measured

## What it means
`;

await mkdir(join(dir, 'content'), { recursive: true });
await writeFile(join(dir, 'experiment.yaml'), yaml);
await writeFile(join(dir, 'README.md'), readme);
await writeFile(join(dir, 'content', 'teacher-notes.md'), teacher);
await writeFile(join(dir, 'content', 'student-sheet.md'), student);

console.log(`Created experiments/${id}/
  experiment.yaml          edit the question, apparatus, variables and analysis
  README.md                overview for other teachers
  content/teacher-notes.md
  content/student-sheet.md
${family ? '' : `\nNote: "${prefix}" is not a family (${families.join(', ')}); family was left as in the template.\n`}
Next: npm run exp:validate -- ${id}`);
