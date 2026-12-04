import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseManifest } from '@together/compiler';
import { dataCodewords, encodeQr, formatBits, rsRemainder, versionBits } from './qr';
import { parseInline, parseMarkdown } from './markdown';
import { moduleNeeds } from './source';
import { worksheetColumns, worksheetRows } from './SetupCardPage';
import { stepFor } from './Diagram';
import { ModuleDescriptor } from '@together/protocol';

const root = (p: string) => fileURLToPath(new URL(`../../../../${p}`, import.meta.url));
const pendulum = parseManifest(readFileSync(root('experiments/mechanics.pendulum-period/experiment.yaml'), 'utf8')).manifest!;

describe('qr', () => {
  it('computes Reed-Solomon codewords (HELLO WORLD, 1-M reference)', () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(rsRemainder(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
  it('produces the standard format and version information', () => {
    expect(formatBits(0).toString(2).padStart(15, '0')).toBe('101010000010010');
    expect(formatBits(5).toString(2).padStart(15, '0')).toBe('100000011001110');
    expect(versionBits(7)).toBe(0x07c94);
    expect(dataCodewords(1)).toBe(16);
    expect(dataCodewords(10)).toBe(216);
  });
  it('sizes the symbol by content and keeps finder patterns intact', () => {
    const m = encodeQr('http://localhost:5180/lab/mechanics.pendulum-period');
    expect(m.length).toBe(33); // 52 bytes -> version 4
    const finder = [0, 1, 2, 3, 4, 5, 6].map((x) => m[0]![x]);
    expect(finder.every(Boolean)).toBe(true);
    expect(m[1]![1]).toBe(false);
    expect(m[3]![3]).toBe(true);
    expect(m[m.length - 8]![8]).toBe(true); // dark module
    expect(() => encodeQr('x'.repeat(400))).toThrow();
  });
});

describe('markdown', () => {
  it('keeps raw HTML as text', () => {
    const [b] = parseMarkdown('<script>alert(1)</script> <b>x</b>');
    expect(b).toEqual({ t: 'para', c: [{ t: 'text', v: '<script>alert(1)</script> <b>x</b>' }] });
  });
  it('parses emphasis, code and only safe links', () => {
    expect(parseInline('**a** *b* `c` [d](javascript:x) [e](https://e.org)')).toEqual([
      { t: 'strong', c: [{ t: 'text', v: 'a' }] },
      { t: 'text', v: ' ' },
      { t: 'em', c: [{ t: 'text', v: 'b' }] },
      { t: 'text', v: ' ' },
      { t: 'code', v: 'c' },
      { t: 'text', v: ' d ' },
      { t: 'link', href: 'https://e.org', c: [{ t: 'text', v: 'e' }] },
    ]);
  });
  it('parses headings, lists with continuation lines and tables', () => {
    const blocks = parseMarkdown('## Timing\n\n1. one\n   more\n2. two\n   - nested\n\n| L (m) | T |\n|---|---:|\n| 0.40 | 1.268 |\n');
    expect(blocks.map((b) => b.t)).toEqual(['heading', 'list', 'table']);
    const list = blocks[1] as Extract<(typeof blocks)[number], { t: 'list' }>;
    expect(list.items).toHaveLength(2);
    expect(list.items[0]![0]).toEqual({ t: 'para', c: [{ t: 'text', v: 'one more' }] });
    expect(list.items[1]![1]!.t).toBe('list');
    const table = blocks[2] as Extract<(typeof blocks)[number], { t: 'table' }>;
    expect(table.align).toEqual([undefined, 'right']);
    expect(table.rows[0]![1]).toEqual([{ t: 'text', v: '1.268' }]);
  });
});

describe('materials from the pendulum package', () => {
  it('builds one worksheet row per length and repeat with manual and derived columns', () => {
    const rows = worksheetRows(pendulum);
    expect(rows).toHaveLength(9);
    expect(rows[0]).toEqual({ values: [0.4], trial: 1 });
    expect(rows[3]).toEqual({ values: [0.6], trial: 1 });
    expect(worksheetColumns(pendulum).map((v) => v.id)).toEqual(['t10_stopwatch', 'period']);
  });
  it('numbers diagram parts by their setup step ids', () => {
    expect(stepFor(pendulum, 'pivot')).toBe(1);
    expect(stepFor(pendulum, 'backstop')).toBe(4);
    expect(stepFor(pendulum, 'release')).toBe(5);
  });
  it('finds the module that provides each required channel', () => {
    const reg = [ModuleDescriptor.parse(JSON.parse(readFileSync(root('registry/modules/distance_sensor.json'), 'utf8')))];
    const [need] = moduleNeeds(pendulum, reg);
    expect(need!.modules.map((m) => m.id)).toEqual(['distance_sensor']);
    expect(need!.minRateHz).toBe(8);
  });
});
