// Install the Lab Base firmware on a board from the browser (Web Serial + Espressif's esptool-js), so a teacher
// never needs esptool or PlatformIO. The image is one merged file written at address 0
// (scripts/firmware-image.mjs builds it from firmware/<project>/project.yaml and writes the manifest beside it).
// One image per Atech board, since each board wires its ports to other pins.
import type { Transport as EspTransport } from 'esptool-js';
import url14 from './labbase.bin?url';
import manifest14 from './labbase.json';
import url10 from './labbase-10port.bin?url';
import manifest10 from './labbase-10port.json';

export interface Firmware {
  /** The Atech board it is built for (project.yaml `board`). */
  board: string;
  url: string;
  manifest: typeof manifest14;
}

/** The images the app ships, one per board. */
export const FIRMWARES: Firmware[] = [
  { board: '14port', url: url14, manifest: manifest14 },
  { board: '10port', url: url10, manifest: manifest10 },
];

type Port = ConstructorParameters<typeof EspTransport>[0];

const BOARD_KEY = 'together.board';

/** The image for the board picked last time on this computer (the first image when none was, or it is gone). */
export function savedFirmware(stored: string | null = readBoard()): Firmware {
  return FIRMWARES.find((f) => f.board === stored) ?? FIRMWARES[0]!;
}

function readBoard(): string | null {
  try {
    return localStorage.getItem(BOARD_KEY);
  } catch {
    return null;
  }
}

export function saveBoard(board: string) {
  try {
    localStorage.setItem(BOARD_KEY, board);
  } catch {
    /* private mode: the pick lasts this visit */
  }
}

export type FlashStage = 'connect' | 'write' | 'restart' | 'done';
export interface FlashProgress {
  stage: FlashStage;
  /** Share of the image written, 0..1 (write stage). */
  written?: number;
}

/** Chip names compared without case or punctuation: the SDK says "esp32s3", the loader "ESP32-S3". */
export const sameChip = (a: string, b: string) => a.replace(/[^a-z0-9]/gi, '').toLowerCase() === b.replace(/[^a-z0-9]/gi, '').toLowerCase();

export const flashSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator;

const quiet = { clean() {}, writeLine() {}, write() {} };

/**
 * Ask for the board's port (must run inside a click), write the image and restart the board. `release` lets go of
 * the port first if the app is using it. Throws an Error with a sentence a teacher can act on.
 */
export async function installFirmware(
  onProgress: (p: FlashProgress) => void,
  release: () => Promise<void>,
  { url: imageUrl, manifest }: Firmware = FIRMWARES[0]!,
): Promise<void> {
  if (!flashSupported()) throw new Error('Installing needs Chrome or Edge on a computer.');
  const serial = (navigator as Navigator & { serial: { requestPort(): Promise<Port> } }).serial;
  let port: Port;
  try {
    port = await serial.requestPort();
  } catch {
    throw new Error('No board was picked.');
  }
  await release();
  onProgress({ stage: 'connect' });
  const [{ ESPLoader, Transport }, image] = await Promise.all([
    import('esptool-js'),
    fetch(imageUrl).then((r) => {
      if (!r.ok) throw new Error(`The firmware file did not load (HTTP ${r.status}).`);
      return r.arrayBuffer();
    }),
  ]);
  if (image.byteLength !== manifest.bytes) throw new Error('The firmware file is incomplete. Reload the page and try again.');
  const transport = new Transport(port);
  try {
    const loader = new ESPLoader({ transport, baudrate: 460800, terminal: quiet });
    try {
      await loader.main();
    } catch {
      throw new Error('The board did not answer. Use a data cable, unplug the board and plug it back in, then try again.');
    }
    if (!sameChip(loader.chip.CHIP_NAME, manifest.chip)) throw new Error(`This is a ${loader.chip.CHIP_NAME}, not the Atech board (${manifest.chip}).`);
    onProgress({ stage: 'write', written: 0 });
    await loader.writeFlash({
      fileArray: [{ data: new Uint8Array(image), address: 0 }],
      flashMode: 'keep',
      flashFreq: 'keep',
      flashSize: 'keep',
      eraseAll: false,
      compress: true,
      reportProgress: (_file, written, total) => onProgress({ stage: 'write', written: total ? written / total : 0 }),
    });
    onProgress({ stage: 'restart' });
    await loader.after('hard_reset');
    onProgress({ stage: 'done' });
  } finally {
    await transport.disconnect().catch(() => {});
  }
}
