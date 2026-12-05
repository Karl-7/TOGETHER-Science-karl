import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ESPRESSIF_VID } from '@together/runtime';

/** A USB port as Chrome gives it: open twice is an error, and its one readable stream takes one reader at a time. */
function fakePort() {
  let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined;
  let open = false;
  const port = {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null,
    getInfo: () => ({ usbVendorId: ESPRESSIF_VID }),
    async open() {
      if (open) throw new Error('The port is already open.');
      open = true;
      port.readable = new ReadableStream<Uint8Array>({ start: (c) => void (ctrl = c) });
    },
    async close() {
      open = false;
      port.readable = null;
    },
    async setSignals() {},
    push(text: string) {
      try {
        ctrl?.enqueue(new TextEncoder().encode(text));
      } catch {
        /* the stream was cancelled: nobody reads it */
      }
    },
  };
  return port;
}

const LINE = '{"type":"event","payload":{"event_type":"sensor","key":"s","value":[32767,0,0,0,0,0,0,0,0,0,0,0,0,%T,7755]}}\n';
const tick = () => new Promise((r) => setTimeout(r, 0));

let port: ReturnType<typeof fakePort>;
beforeEach(() => {
  port = fakePort();
  vi.stubGlobal('navigator', {
    serial: { getPorts: async () => [port], requestPort: async () => port, addEventListener() {}, removeEventListener() {} },
  });
});
afterEach(() => vi.unstubAllGlobals());

it('keeps reading the board when Connect board is pressed again while linked', async () => {
  const { connectSerial, releaseSerial } = await import('./kitLink');
  const { kitHub } = await import('./kitHub');
  const raw: unknown[] = [];
  const off = kitHub.subscribeSamples((s) => raw.push(...s.filter((x) => x.channelId === 'labbase.raw')));
  await connectSerial();
  await connectSerial();
  await tick();
  for (let t = 1000; t < 1100; t += 33) port.push(LINE.replace('%T', String(t)));
  await tick();
  await tick();
  off();
  await releaseSerial();
  expect(raw.length).toBeGreaterThan(0);
});

it('keeps reading the board when Connect board is pressed twice at once', async () => {
  const { connectSerial, releaseSerial } = await import('./kitLink');
  const { kitHub } = await import('./kitHub');
  const raw: unknown[] = [];
  const off = kitHub.subscribeSamples((s) => raw.push(...s.filter((x) => x.channelId === 'labbase.raw')));
  await Promise.all([connectSerial(), connectSerial()]);
  await tick();
  for (let t = 5000; t < 5100; t += 33) port.push(LINE.replace('%T', String(t)));
  await tick();
  await tick();
  off();
  await releaseSerial();
  expect(raw.length).toBeGreaterThan(0);
});
