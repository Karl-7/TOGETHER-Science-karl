// Bakes the ready-made models of the generic 3D studio (apps/web/src/creator/three/generic) from Poly Haven downloads.
//
//   node scripts/lab-models.mjs <download dir> [out dir]
//
// The download dir holds the 1k glTF exports of Poly Haven's `pachira_aquatica_01`, `calathea_orbifolia_01` and
// `chemistry_set` (each in its own folder, as the site's zip or the files API lays them out) and the 1k diffuse JPEGs
// of `oak_veneer_01` and `bark_brown_02` saved as tex-oak_veneer_01.jpg and tex-bark_brown_02.jpg. All are CC0; see
// apps/web/src/creator/three/generic/models/LICENSES.md. scripts/polyhaven-parts.mjs keeps whole nodes with their
// colour textures; this one also cuts a single leaf out of a node and turns the colour maps grey, which it cannot.
//
// Out: lab-models.glb with three meshes, geometry and uvs only (the page brings its own materials):
//   crown   the foliage of the third pachira (its leaves, no bark), centred on the origin;
//   leaf    one leaf blade of the calathea (no stalk), turned so its length runs along +x and its face toward +z, centred;
//   beaker  the middle beaker of the chemistry set, centred on its axis, its base at y = 0.
// and crown.jpg, leaf.jpg, wood.jpg, bark.jpg: the two leaf, the oak and the bark colour maps as greyscale, 512 px
// (see grey()), so the page tints them with the object's own colour (the spec's colour decides, as in 2D).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [dir, out = 'apps/web/src/creator/three/generic/models'] = process.argv.slice(2);
if (!dir) {
  console.error('usage: node scripts/lab-models.mjs <download dir> [out dir]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

/** The leaf blade taken for `leaf`: model, node and the root vertex of its component (picked by eye). */
const [LEAF_MODEL, LEAF_NODE, LEAF_ROOT] = (process.env.LEAF ?? 'calathea_orbifolia_01,calathea_orbifolia_01_b,1861').split(',');

const io = new NodeIO();
const pachira = await io.read(join(dir, 'pachira_aquatica_01/pachira_aquatica_01_1k.gltf'));
const chem = await io.read(join(dir, 'chemistry_set/chemistry_set_1k.gltf'));

/** Triangles, positions, normals and uvs of a node's first primitive, as plain arrays. */
function grab(doc, name) {
  const node = doc.getRoot().listNodes().find((n) => n.getName() === name);
  if (!node) throw new Error(`no node ${name}`);
  const p = node.getMesh().listPrimitives()[0];
  return {
    pos: Array.from(p.getAttribute('POSITION').getArray()),
    nor: Array.from(p.getAttribute('NORMAL')?.getArray() ?? []),
    uv: Array.from(p.getAttribute('TEXCOORD_0')?.getArray() ?? []),
    idx: Array.from(p.getIndices().getArray()),
  };
}

/** Connected components (by shared vertex, so UV islands come apart) of a mesh: the triangle starts of each, keyed by a root vertex. */
function components(m) {
  const n = m.pos.length / 3;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  for (let t = 0; t < m.idx.length; t += 3) {
    parent[find(m.idx[t])] = find(m.idx[t + 1]);
    parent[find(m.idx[t + 1])] = find(m.idx[t + 2]);
  }
  const comps = new Map();
  for (let t = 0; t < m.idx.length; t += 3) {
    const r = find(m.idx[t]);
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r).push(t);
  }
  return comps;
}

/** A sub-mesh of the given triangles, re-indexed. */
function subset(m, tris) {
  const map = new Map();
  const o = { pos: [], nor: [], uv: [], idx: [] };
  for (const t of tris)
    for (let k = 0; k < 3; k++) {
      const v = m.idx[t + k];
      if (!map.has(v)) {
        map.set(v, map.size);
        o.pos.push(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]);
        if (m.nor.length) o.nor.push(m.nor[v * 3], m.nor[v * 3 + 1], m.nor[v * 3 + 2]);
        if (m.uv.length) o.uv.push(m.uv[v * 2], m.uv[v * 2 + 1]);
      }
      o.idx.push(map.get(v));
    }
  return o;
}

function bounds(pos) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], pos[i + k]);
      hi[k] = Math.max(hi[k], pos[i + k]);
    }
  return { lo, hi };
}

/** Moves a mesh so the centre of its bounds is at the origin (or, with `base`, its base centre). */
function centre(m, base = false) {
  const { lo, hi } = bounds(m.pos);
  const c = [(lo[0] + hi[0]) / 2, base ? lo[1] : (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) m.pos[i + k] -= c[k];
  return m;
}

/** Rotates a mesh into its principal axes: the longest spread along x, the thinnest along z. */
function principal(m) {
  const n = m.pos.length / 3;
  const mean = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mean[k] += m.pos[i * 3 + k] / n;
  const C = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < n; i++) {
    const d = [0, 1, 2].map((k) => m.pos[i * 3 + k] - mean[k]);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += (d[a] * d[b]) / n;
  }
  // Jacobi eigen-decomposition of the 3 x 3 covariance.
  const V = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 50; sweep++)
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      if (Math.abs(C[p][q]) < 1e-15) continue;
      const th = 0.5 * Math.atan2(2 * C[p][q], C[q][q] - C[p][p]);
      const c = Math.cos(th);
      const s = Math.sin(th);
      for (let k = 0; k < 3; k++) {
        const a = C[k][p];
        const b = C[k][q];
        C[k][p] = c * a - s * b;
        C[k][q] = s * a + c * b;
      }
      for (let k = 0; k < 3; k++) {
        const a = C[p][k];
        const b = C[q][k];
        C[p][k] = c * a - s * b;
        C[q][k] = s * a + c * b;
      }
      for (let k = 0; k < 3; k++) {
        const a = V[k][p];
        const b = V[k][q];
        V[k][p] = c * a - s * b;
        V[k][q] = s * a + c * b;
      }
    }
  const order = [0, 1, 2].sort((a, b) => C[b][b] - C[a][a]);
  const ax = order.map((j) => [V[0][j], V[1][j], V[2][j]]);
  // Right-handed frame, the face (z) toward the side the normals mostly point to.
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  ax[2] = cr(ax[0], ax[1]);
  let facing = 0;
  for (let i = 0; i < m.nor.length; i += 3) facing += m.nor[i] * ax[2][0] + m.nor[i + 1] * ax[2][1] + m.nor[i + 2] * ax[2][2];
  if (facing < 0) {
    ax[1] = ax[1].map((v) => -v);
    ax[2] = ax[2].map((v) => -v);
  }
  const rot = (arr, sub) => {
    for (let i = 0; i < arr.length; i += 3) {
      const d = [0, 1, 2].map((k) => arr[i + k] - (sub ? mean[k] : 0));
      for (let a = 0; a < 3; a++) arr[i + a] = d[0] * ax[a][0] + d[1] * ax[a][1] + d[2] * ax[a][2];
    }
  };
  rot(m.pos, true);
  rot(m.nor, false);
  return m;
}

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('lab-models');
function add(name, m) {
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(m.pos)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.idx)).setBuffer(buffer));
  if (m.nor.length) prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(m.nor)).setBuffer(buffer));
  if (m.uv.length) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(m.uv)).setBuffer(buffer));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  const { lo, hi } = bounds(m.pos);
  console.log(`${name}: ${m.idx.length / 3} triangles, size ${[0, 1, 2].map((k) => (hi[k] - lo[k]).toFixed(3)).join(' x ')}`);
}

add('crown', centre(grab(pachira, 'pachira_aquatica_01_leaves_c')));
const leafDoc = await io.read(join(dir, `${LEAF_MODEL}/${LEAF_MODEL}_1k.gltf`));
const leaves = grab(leafDoc, LEAF_NODE);
const blade = components(leaves).get(Number(LEAF_ROOT));
if (!blade) throw new Error(`no component ${LEAF_ROOT} in ${LEAF_NODE}`);
add('leaf', centre(principal(subset(leaves, blade))));
add('beaker', centre(grab(chem, 'chemistry_set_beaker_med'), true));

await MeshoptEncoder.ready;
await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const outIo = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await outIo.write(join(out, 'lab-models.glb'), doc);

/**
 * A colour map as greyscale, so multiplying by the object's colour keeps that colour: a tileable surface is scaled
 * to a mean of 0.85; a leaf atlas (mostly empty background, which would skew a mean) is stretched to its full range.
 */
async function grey(src, dst, atlas = false) {
  const g = sharp(src).resize(512, 512).greyscale();
  if (atlas) {
    // Stretch to the 99th percentile, then lift the mid-tones (v^0.6) so a leaf reads as its colour, not darker.
    const { data, info } = await g.raw().toBuffer({ resolveWithObject: true });
    const sorted = Uint8Array.from(data).sort();
    const top = Math.max(1, sorted[Math.floor(sorted.length * 0.99)]);
    const px = Buffer.from(data.map((v) => Math.round(255 * Math.min(1, v / top) ** 0.6)));
    await sharp(px, { raw: { width: info.width, height: info.height, channels: 1 } }).jpeg({ quality: 82, mozjpeg: true }).toFile(dst);
    console.log(`${dst}: stretched`);
    return;
  }
  const { channels } = await g.clone().stats();
  const mean = channels[0].mean / 255;
  await g.linear(0.85 / mean, 0).jpeg({ quality: 82, mozjpeg: true }).toFile(dst);
  console.log(`${dst}: mean ${mean.toFixed(2)} -> 0.85`);
}
await grey(join(dir, 'pachira_aquatica_01/textures/pachira_aquatica_01_leaves_diff_1k.jpg'), join(out, 'crown.jpg'), true);
await grey(join(dir, `${LEAF_MODEL}/textures/${LEAF_MODEL}_diff_1k.jpg`), join(out, 'leaf.jpg'), true);
await grey(join(dir, 'tex-oak_veneer_01.jpg'), join(out, 'wood.jpg'));
await grey(join(dir, 'tex-bark_brown_02.jpg'), join(out, 'bark.jpg'));
