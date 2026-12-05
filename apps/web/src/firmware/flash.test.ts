import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let chipName = 'ESP32-S3';
let writes: { data: Uint8Array; address: number }[] = [];
let baud = 0;

vi.mock('esptool-js', () => ({
  Transport: class {
    async disconnect() {
      calls.push('disconnect');
    }
  },
  ESPLoader: class {
    chip = { CHIP_NAME: chipName };
    constructor(o: { baudrate: number }) {
      baud = o.baudrate;
    }
    async main() {
      calls.push('main');
      return chipName;
    }
    async writeFlash(o: { fileArray: { data: Uint8Array; address: number }[]; flashMode: string; reportProgress?: (f: number, w: number, t: number) => void }) {
      calls.push(`write:${o.flashMode}`);
      writes = o.fileArray;
      o.reportProgress?.(0, o.fileArray[0]!.data.length, o.fileArray[0]!.data.length);
    }
    async after(mode: string) {
      calls.push(`after:${mode}`);
    }
  },
}));

const { FIRMWARES, firmwareFor, installFirmware, sameChip } = await import('./flash');
const { BOARDS, asBoard, useBoardChoice } = await import('./board');

describe('firmware installer', () => {
  beforeEach(() => {
    calls.length = 0;
    writes = [];
    chipName = 'ESP32-S3';
    vi.stubGlobal('navigator', { serial: { requestPort: async () => ({}) } });
    vi.stubGlobal('fetch', async (url: string) => {
      const f = FIRMWARES.find((x) => x.url === url)!;
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(f.manifest.bytes) };
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('frees the port, writes the one image at address 0 keeping its flash settings, restarts the board', async () => {
    const stages: string[] = [];
    const release = vi.fn(async () => {
      calls.push('release');
    });
    await installFirmware((p) => stages.push(p.stage), release);
    expect(calls).toEqual(['release', 'main', 'write:keep', 'after:hard_reset', 'disconnect']);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.address).toBe(0);
    expect(writes[0]!.data.length).toBe(FIRMWARES[0]!.manifest.bytes);
    expect([...new Set(stages)]).toEqual(['connect', 'write', 'restart', 'done']);
  });

  it('refuses another chip, writes nothing and lets the port go', async () => {
    chipName = 'ESP32-C3';
    await expect(installFirmware(() => {}, async () => {})).rejects.toThrow(/ESP32-C3/);
    expect(calls).toEqual(['main', 'disconnect']);
  });

  it('does nothing when no board is picked, and says so', async () => {
    vi.stubGlobal('navigator', { serial: { requestPort: async () => Promise.reject(new Error('cancel')) } });
    const release = vi.fn(async () => {});
    await expect(installFirmware(() => {}, release)).rejects.toThrow('No board was picked.');
    expect(release).not.toHaveBeenCalled();
  });

  it('matches chip names without case or punctuation', () => {
    expect(sameChip('ESP32-S3', 'esp32s3')).toBe(true);
    expect(sameChip('ESP32-C3', 'esp32s3')).toBe(false);
  });

  it('writes the image of the board picked', async () => {
    for (const f of FIRMWARES) {
      await installFirmware(() => {}, async () => {}, f);
      expect(writes[0]!.data.length).toBe(f.manifest.bytes);
      expect(baud).toBe(f.manifest.baud); // the rate the board's own build flashes at (the 10-port USB drops at 460800)
    }
    expect(new Set(FIRMWARES.map((f) => f.manifest.bytes)).size).toBe(FIRMWARES.length);
  });

  it('has one image for every board in Settings, and installs the one picked there', () => {
    expect(BOARDS.map((b) => firmwareFor(b).board)).toEqual([...BOARDS]);
    expect(new Set(BOARDS.map((b) => firmwareFor(b))).size).toBe(BOARDS.length);
    for (const b of BOARDS) {
      useBoardChoice.getState().setBoard(b);
      expect(firmwareFor(useBoardChoice.getState().board).board).toBe(b);
    }
  });

  it('reads a stored board, and anything unknown as the default', () => {
    for (const b of BOARDS) expect(asBoard(b)).toBe(b);
    expect(asBoard(null)).toBe(BOARDS[0]);
    expect(asBoard('no-such-board')).toBe(BOARDS[0]);
  });

  const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)));

  it.each(FIRMWARES.map((f) => [f.board, f] as const))(
    'ships a %s image that matches its manifest and its board (rebuild both with scripts/firmware-image.mjs)',
    (board, f) => {
      const bin = read(`./${f.manifest.project}.bin`);
      expect(bin.length).toBe(f.manifest.bytes);
      expect(createHash('md5').update(bin).digest('hex')).toBe(f.manifest.md5);
      const source = read(`../../../../firmware/${f.manifest.project}/project.yaml`);
      expect(createHash('sha256').update(source).digest('hex').slice(0, 16)).toBe(f.manifest.source);
      expect(source.toString()).toMatch(new RegExp(`^board: ${board}$`, 'm'));
    },
  );

  it('builds every board variant from the same Lab Base code (regenerate with scripts/labbase-variant.mjs)', () => {
    const code = (s: string) => s.slice(s.indexOf('\ncode:\n  globals: |\n'));
    const base = code(read('../../../../firmware/labbase/project.yaml').toString());
    for (const f of FIRMWARES.filter((x) => x.manifest.project !== 'labbase')) {
      const variant = code(read(`../../../../firmware/${f.manifest.project}/project.yaml`).toString());
      const stubs = read(`../../../../firmware/${f.manifest.project}/stand-ins.cpp`).toString().trimEnd();
      expect(variant.endsWith(base.slice(base.indexOf('|\n') + 2))).toBe(true);
      expect(variant).toContain(stubs.split('\n').map((l) => (l ? `    ${l}` : '')).join('\n'));
    }
  });
});
