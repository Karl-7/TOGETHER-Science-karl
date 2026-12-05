// Takes some parts out of a Poly Haven glTF model (CC0, polyhaven.com) into one small GLB for the app: only the named
// nodes are kept, their textures are scaled down, the meshes are quantized and meshopt-compressed.
//
//   FFMPEG=/path/to/ffmpeg node scripts/polyhaven-parts.mjs <model.gltf> <out.glb> <texture px> <node name>...
//
// Download the model first from https://polyhaven.com (glTF format); keep the download outside the repository.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const [src, out, px, ...keep] = process.argv.slice(2);
if (!src || !out || !px || !keep.length) throw new Error('usage: polyhaven-parts.mjs <model.gltf> <out.glb> <texture px> <node name>...');
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';

// Work on a copy so the textures can be scaled in place.
const work = mkdtempSync(join(tmpdir(), 'ph-parts-'));
try {
  cpSync(dirname(src), work, { recursive: true });
  const tex = join(work, 'textures');
  for (const f of readdirSync(tex)) {
    const p = join(tex, f);
    execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-i', p, '-vf', `scale=${px}:-1`, '-q:v', '3', `${p}.jpg`]);
    cpSync(`${p}.jpg`, p);
  }
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]);
  const doc = await io.read(join(work, basename(src)));
  const root = doc.getRoot();
  const found = new Set();
  for (const node of root.listNodes()) {
    if (keep.includes(node.getName())) found.add(node.getName());
    else if (!node.getParentNode()) node.dispose();
  }
  const missing = keep.filter((k) => !found.has(k));
  if (missing.length) throw new Error(`no such node: ${missing.join(', ')}`);
  await MeshoptEncoder.ready;
  await doc.transform(prune(), weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(out, doc);
  console.log(`${out}: ${[...found].join(', ')}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
