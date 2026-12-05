import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { PALETTE, type BodyObject, type Scope } from '@together/labspec';
import type { CompiledObject } from '../../engine/model';
import { bodyMaterial, liquidExtent } from '../../engine/paint/objects';
import { DIAL_START, DIAL_SWEEP, bodyDims, bodyMaterialOf, bodyModel, dialAngle, dialTicks, fitToBox, lineModel, liquidBeaker } from './models';

const body = (shape: 'circle' | 'rect', color: string, material?: BodyObject['material']) =>
  ({ type: 'body', shape, x: '0', y: '0', w: '1', h: '1', color, ...(material ? { material } : {}) }) as BodyObject;

describe('the 3D picks the material the 2D painter picks', () => {
  const colors = [...Object.keys(PALETTE), '#c0c6cf', '#2d3340', '#c08a4b', '#4f7a3a'];
  const sizes: [number, number][] = [
    [5, 5],
    [7, 3],
    [3, 7],
    [20, 2],
    [3, 30],
  ];
  it('for every palette colour, shape and proportion', () => {
    for (const color of colors)
      for (const shape of ['circle', 'rect'] as const)
        for (const [w, h] of sizes) expect(bodyMaterialOf(body(shape, color), w, h), `${color} ${shape} ${w}x${h}`).toBe(bodyMaterial(body(shape, color) as never, w, h));
  });
  it('and keeps a material the spec names', () => {
    expect(bodyMaterialOf(body('rect', 'red', 'wood'), 4, 4)).toBe('wood');
  });
});

describe('which model a body gets', () => {
  it('a long leaf-coloured ellipse is a leaf blade, a round leaf body a crown of leaves', () => {
    expect(bodyModel(body('circle', 'leaf'), 7, 3)).toEqual({ material: 'leaf', model: 'leaf' });
    expect(bodyModel(body('circle', 'green'), 3, 7).model).toBe('leaf');
    expect(bodyModel(body('circle', 'leaf', 'leaf'), 20, 18).model).toBe('crown');
    // a round green circle without a material is a plastic ball in 2D, and so in 3D
    expect(bodyModel(body('circle', 'leaf'), 5, 5)).toEqual({ material: 'plastic', model: 'ball' });
  });
  it('wood is a plank, or a log when it stands upright and long', () => {
    expect(bodyModel(body('rect', 'brown'), 30, 4)).toEqual({ material: 'wood', model: 'plank' });
    expect(bodyModel(body('rect', 'brown'), 20, 20).model).toBe('plank');
    expect(bodyModel(body('rect', 'brown'), 3, 30).model).toBe('log');
    expect(bodyModel(body('rect', 'brown'), 30, 3).model).toBe('plank');
  });
  it('glass rects are vessels, water rects liquid, metal rects machined, the rest rounded blocks or balls', () => {
    expect(bodyModel(body('rect', 'sky'), 16, 16)).toEqual({ material: 'glass', model: 'vessel' });
    expect(bodyModel(body('rect', '#cfe3ee', 'glass'), 16, 16).model).toBe('vessel');
    expect(bodyModel(body('rect', '#e9c54a', 'water'), 27, 10).model).toBe('liquid');
    expect(bodyModel(body('rect', 'silver'), 2, 14).model).toBe('machined');
    expect(bodyModel(body('rect', 'black'), 6, 3)).toEqual({ material: 'rubber', model: 'block' });
    expect(bodyModel(body('circle', 'water'), 2, 2)).toEqual({ material: 'water', model: 'ball' });
    expect(bodyModel(body('circle', 'copper'), 5, 5)).toEqual({ material: 'metal', model: 'ball' });
  });
  it('a circle without a height is round, as in 2D', () => {
    expect(bodyDims('circle', 5, 0)).toEqual([5, 5]);
    expect(bodyDims('circle', 7, 3)).toEqual([7, 3]);
    expect(bodyDims('rect', 7, 0)).toEqual([7, 0.3]);
  });
});

describe('which model a line gets', () => {
  it('arrows stay arrows; leaf lines are stems, wood lines branches, the rest rods', () => {
    expect(lineModel({ color: 'leaf', arrow: true }).model).toBe('arrow');
    expect(lineModel({ color: 'leaf' })).toEqual({ material: 'leaf', model: 'stem' });
    expect(lineModel({ color: 'brown' })).toEqual({ material: 'wood', model: 'branch' });
    expect(lineModel({ color: 'silver' })).toEqual({ material: 'metal', model: 'rod' });
    expect(lineModel({ color: 'red', material: 'leaf' }).model).toBe('stem');
  });
});

describe('fitToBox', () => {
  it('maps a model onto the box exactly, centred', () => {
    const b = { min: [-0.3, 0.1, -2] as [number, number, number], max: [0.5, 0.9, 1] as [number, number, number] };
    const { scale, offset } = fitToBox(b, 4, 2, 1);
    const at = (k: number, v: number) => v * scale[k]! + offset[k]!;
    expect([at(0, b.min[0]), at(0, b.max[0])].map((v) => +v.toFixed(9))).toEqual([-2, 2]);
    expect([at(1, b.min[1]), at(1, b.max[1])].map((v) => +v.toFixed(9))).toEqual([-1, 1]);
    expect([at(2, b.min[2]), at(2, b.max[2])].map((v) => +v.toFixed(9))).toEqual([-0.5, 0.5]);
  });
  it('a flat axis takes the scale of another axis instead of blowing up', () => {
    const { scale } = fitToBox({ min: [0, 0, 0], max: [2, 1, 0] }, 4, 2, 1);
    expect(scale).toEqual([2, 2, 2]);
  });
});

describe('the liquid stands where the 2D draws it', () => {
  it('matches liquidExtent for its sides and surface', () => {
    for (const [level, x, w] of [
      [0.72, 26, 48],
      [0, 10, 30],
      [1, 40, 1],
    ] as const) {
      const co = { f: { level: () => level, x: () => x, w: () => w } } as unknown as CompiledObject;
      const out = new Float32Array(3);
      liquidExtent(co, {} as Scope, out, 0);
      const b = liquidBeaker(level, x, w);
      expect(b.left).toBeCloseTo(out[0]!, 4);
      expect(b.right).toBeCloseTo(out[1]!, 4);
      expect(b.surface).toBeCloseTo(out[2]!, 4);
    }
  });
});

describe('the dial', () => {
  it('runs like the 2D dial: from lower left, over the top, to lower right', () => {
    // the 2D angle on a y-down canvas, turned into the y-up board plane
    const twoD = (k: number) => [Math.cos(DIAL_START + DIAL_SWEEP * k), -Math.sin(DIAL_START + DIAL_SWEEP * k)];
    for (const k of [0, 0.25, 0.5, 1]) {
      const a = dialAngle(k);
      const [x, y] = twoD(k);
      expect(Math.cos(a)).toBeCloseTo(x!, 9);
      expect(Math.sin(a)).toBeCloseTo(y!, 9);
    }
    expect(Math.sin(dialAngle(0.5))).toBeCloseTo(1, 9);
    expect(Math.cos(dialAngle(0))).toBeLessThan(0);
    expect(Math.cos(dialAngle(1))).toBeGreaterThan(0);
  });
  it('has its ticks from end to end, majors among them', () => {
    const t = dialTicks(0, 60);
    expect(t[0]).toMatchObject({ k: 0, major: true });
    expect(t[t.length - 1]!.k).toBeCloseTo(1, 9);
    expect(t.filter((x) => x.major).length).toBeGreaterThanOrEqual(3);
    expect(dialTicks(5, 5).length).toBeGreaterThan(0);
  });
});

describe('the baked models', () => {
  it('lab-models.glb has a crown, a leaf blade lying along x and facing z, and a beaker standing on its base', async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = await io.readBinary(new Uint8Array(readFileSync(fileURLToPath(new URL('./models/lab-models.glb', import.meta.url)))));
    const size = (name: string) => {
      const node = doc.getRoot().listNodes().find((n) => n.getName() === name)!;
      const p = node.getMesh()!.listPrimitives()[0]!;
      const pos = p.getAttribute('POSITION')!;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      const v: number[] = [];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        // quantized meshes carry their scale on the node
        const s = node.getScale();
        const t = node.getTranslation();
        for (let k = 0; k < 3; k++) {
          const w = v[k]! * s[k]! + t[k]!;
          lo[k] = Math.min(lo[k]!, w);
          hi[k] = Math.max(hi[k]!, w);
        }
      }
      expect(p.getAttribute('TEXCOORD_0') || name === 'beaker').toBeTruthy();
      return { lo, hi, ext: [0, 1, 2].map((k) => hi[k]! - lo[k]!) };
    };
    const leaf = size('leaf');
    expect(leaf.ext[0]).toBeGreaterThanOrEqual(leaf.ext[1]!);
    expect(leaf.ext[1]).toBeGreaterThan(leaf.ext[2]!);
    const beaker = size('beaker');
    expect(beaker.lo[1]).toBeCloseTo(0, 2);
    const crown = size('crown');
    for (const k of [0, 1, 2]) expect(Math.abs(crown.lo[k]! + crown.hi[k]!)).toBeLessThan(crown.ext[k]! * 0.01);
  });
});
