// Bakes the Atech module STLs into one small GLB for the Creator's 3D board.
//
//   node scripts/atech-models.mjs <dir with the STLs> [out.glb]
//
// The STLs are the ones atech.dev publishes under /modules/3d/*.stl. Each mesh is moved so that the centre of its
// footprint sits at x = z = 0 and the underside of its feet at y = 0 (y is up, millimetres, as in the STLs), and named
// by the SDK module id it shows. Native -z stays the side a module overhangs (the knob's ring, the motor, the
// speaker), so the board can turn that side outward. Positions only: the page computes creased normals. Welded,
// quantized and meshopt-compressed.
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

// STL file -> SDK module id, and the STL point that is the footprint centre and the underside of the feet. The
// footprint is 20 x 20 mm a port; the knob, the motor and the speaker reach past it, so their points are not the
// centre of their bounding boxes.
const MODELS = {
  button: { module: 'button', origin: [10, -2.5, 10] },
  dc_motor: { module: 'dc_motor', origin: [10, -2.5, 10] },
  distance_sensor: { module: 'distance_sensor', origin: [10, -2.5, 10] },
  knob: { module: 'rotary_encoder', origin: [19.75, -2.9, 8] },
  light: { module: 'neopixel', origin: [10, -2.5, 10] },
  microphone: { module: 'microphone', origin: [20, -2.5, 10] },
  orientation: { module: 'icm40608', origin: [10, -2.5, 10] },
  screen: { module: 'st7735_tft', origin: [20, -2.5, 10] },
  speaker: { module: 'speaker', origin: [20, 24.3, 10] },
  temp_humidity: { module: 'aht20', origin: [10, -2.5, 10] },
};

function readStl(file) {
  const b = readFileSync(file);
  const n = b.readUInt32LE(80);
  if (b.length !== 84 + n * 50) throw new Error(`${file}: not a binary STL`);
  const pos = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) pos[i * 9 + k] = b.readFloatLE(84 + i * 50 + 12 + k * 4);
  return pos;
}

const [dir, out = 'apps/web/src/creator/assets/atech-modules.glb'] = process.argv.slice(2);
if (!dir) {
  console.error('usage: node scripts/atech-models.mjs <stl dir> [out.glb]');
  process.exit(1);
}

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('modules');
const files = readdirSync(dir).filter((f) => f.endsWith('.stl'));
const unknown = files.map((f) => basename(f, '.stl')).filter((n) => !MODELS[n]);
if (unknown.length) throw new Error(`No module for ${unknown.join(', ')}`);
for (const f of files) {
  const { module, origin } = MODELS[basename(f, '.stl')];
  const pos = readStl(join(dir, f));
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) pos[i + k] -= origin[k];
  const accessor = doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute('POSITION', accessor);
  scene.addChild(doc.createNode(module).setMesh(doc.createMesh(module).addPrimitive(prim)));
}

await MeshoptEncoder.ready;
await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await io.write(out, doc);
console.log(`${out}: ${files.length} modules`);
