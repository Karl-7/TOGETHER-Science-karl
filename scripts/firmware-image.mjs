// Builds an Atech firmware project and merges its images into ONE file the app flashes at address 0 from the
// browser (apps/web/src/firmware), so a teacher never needs esptool or PlatformIO.
//
//   node scripts/firmware-image.mjs [project dir] [out.bin]
//
// Defaults: firmware/labbase -> apps/web/src/firmware/labbase.bin, plus labbase.json beside it (chip, size, MD5,
// source hash, SDK version, flashing baud rate). Needs the atech CLI (PlatformIO comes with it). The build runs in a temporary copy so
// the repository gets no generated files. The image offsets are read from the build's own environment
// (FLASH_EXTRA_IMAGES and ESP32_APP_OFFSET), not assumed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const [projectArg = 'firmware/labbase', outArg] = process.argv.slice(2);
const project = resolve(projectArg);
const name = basename(project);
const out = resolve(outArg ?? `apps/web/src/firmware/${name}.bin`);
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 << 20 });

const work = mkdtempSync(join(tmpdir(), `fw-${name}-`));
try {
  copyFileSync(join(project, 'project.yaml'), join(work, 'project.yaml'));
  console.log(`building ${name} in ${work}`);
  run('atech', ['build', '.'], work);
  const build = join(work, 'build');
  const env = run('pio', ['run', '-t', 'envdump'], build);
  const extra = env.slice(env.indexOf("'FLASH_EXTRA_IMAGES'"), env.indexOf(']', env.indexOf("'FLASH_EXTRA_IMAGES'")));
  const images = [...extra.matchAll(/\(\s*'(0x[0-9a-fA-F]+)',\s*'([^']+)'\s*\)/g)].map((m) => [m[1], m[2]]);
  const app = env.match(/'ESP32_APP_OFFSET':\s*'(0x[0-9a-fA-F]+)'/)?.[1];
  const env1 = run('pio', ['project', 'config', '--json-output'], build);
  const config = JSON.parse(env1)[0];
  const pioEnv = config?.[0]?.replace(/^env:/, '');
  // The rate the board's USB survives while flashing (the SDK lowers it for boards whose USB bridge drops at 460800).
  const baud = Number(config?.[1]?.find(([k]) => k === 'upload_speed')?.[1]);
  if (!baud) throw new Error('could not read upload_speed from the build');
  if (!images.length || !app || !pioEnv) throw new Error('could not read the image offsets from the build');
  const firmware = join(build, '.pio', 'build', pioEnv, 'firmware.bin');
  const chip = env.match(/'--chip',\s*'([\w-]+)'/)?.[1];
  if (!chip) throw new Error('could not read the chip from the build');
  const parts = [...images, [app, firmware]].flat();
  run('pio', ['pkg', 'exec', '-p', 'tool-esptoolpy', '--', 'esptool.py', '--chip', chip, 'merge_bin', '-o', out,
    '--flash_mode', 'keep', '--flash_freq', 'keep', '--flash_size', 'keep', ...parts], build);
  const bin = readFileSync(out);
  const manifest = {
    project: name,
    chip,
    baud,
    bytes: bin.length,
    md5: createHash('md5').update(bin).digest('hex'),
    source: createHash('sha256').update(readFileSync(join(project, 'project.yaml'))).digest('hex').slice(0, 16),
    sdk: run('atech', ['--version'], work).trim(),
    images: parts.reduce((acc, v, i) => (i % 2 ? acc : [...acc, { offset: v, file: basename(parts[i + 1]) }]), []),
  };
  writeFileSync(out.replace(/\.bin$/, '.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${out}: ${bin.length} bytes, md5 ${manifest.md5}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
