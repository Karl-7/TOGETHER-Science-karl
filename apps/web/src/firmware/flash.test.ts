import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import manifest from './labbase.json';

const calls: string[] = [];
let chipName = 'ESP32-S3';
let writes: { data: Uint8Array; address: number }[] = [];

vi.mock('esptool-js', () => ({
  Transport: class {
    async disconnect() {
      calls.push('disconnect');
    }
  },
  ESPLoader: class {
    chip = { CHIP_NAME: chipName };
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

const { installFirmware, sameChip } = await import('./flash');

describe('firmware installer', () => {
  beforeEach(() => {
    calls.length = 0;
    writes = [];
    chipName = 'ESP32-S3';
    vi.stubGlobal('navigator', { serial: { requestPort: async () => ({}) } });
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(manifest.bytes) }));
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
    expect(writes[0]!.data.length).toBe(manifest.bytes);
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

  it('ships an image that matches its manifest (rebuild both with scripts/firmware-image.mjs)', () => {
    const bin = readFileSync(fileURLToPath(new URL('./labbase.bin', import.meta.url)));
    expect(bin.length).toBe(manifest.bytes);
    expect(createHash('md5').update(bin).digest('hex')).toBe(manifest.md5);
    const source = readFileSync(fileURLToPath(new URL('../../../../firmware/labbase/project.yaml', import.meta.url)));
    expect(createHash('sha256').update(source).digest('hex').slice(0, 16)).toBe(manifest.source);
  });
});
