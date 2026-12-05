import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../state/station', () => ({ BRIDGE_URL: 'ws://test' }));
const serialAdapter = {
  status: { state: 'ready' },
  connect: vi.fn(async () => {}),
  requestPermission: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
  onSamples: vi.fn(),
  sendFx: vi.fn(() => true),
};
vi.mock('../lab/adapters', () => ({ createAdapter: vi.fn(async () => ({ adapter: serialAdapter })), webSerialAvailable: () => true }));

class FakeSocket {
  static last: FakeSocket;
  static OPEN = 1;
  readyState = 1;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: unknown = null;
  onerror: unknown = null;
  onclose: (() => void) | null = null;
  constructor(public url: string) { FakeSocket.last = this; }
  send(t: string) { this.sent.push(t); }
  close() { this.readyState = 3; }
}

describe('sendFx', () => {
  beforeEach(() => {
    serialAdapter.sendFx.mockClear();
    serialAdapter.requestPermission.mockClear();
    serialAdapter.status = { state: 'ready' };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('sends a valid frame over the open bridge and refuses an invalid one', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const link = await import('./kitLink');
    (await import('../state/bridgeAccess')).requestBridge();
    link.acquireKit();
    expect(link.sendFx('m100;t440,200')).toBe(true);
    expect(JSON.parse(FakeSocket.last.sent[0]!)).toEqual({ type: 'fx', value: 'm100;t440,200' });
    expect(link.sendFx('m999')).toBe(false);
    expect(link.sendFx('')).toBe(false);
    expect(FakeSocket.last.sent).toHaveLength(1);
    expect(serialAdapter.sendFx).not.toHaveBeenCalled();
  });

  it('uses the serial adapter when no bridge is open', async () => {
    vi.stubGlobal('WebSocket', undefined);
    const link = await import('./kitLink');
    expect(link.sendFx('z1')).toBe(false); // nothing connected yet
    await link.connectSerial();
    expect(link.sendFx('z1')).toBe(true);
    expect(serialAdapter.sendFx).toHaveBeenCalledWith('z1');
    expect(link.sendFx('z7')).toBe(false);
    expect(serialAdapter.sendFx).toHaveBeenCalledTimes(1);
  });

  it('shows the port picker when this site has no port allowed yet, and not otherwise', async () => {
    vi.stubGlobal('WebSocket', undefined);
    const link = await import('./kitLink');
    await link.connectSerial();
    expect(serialAdapter.requestPermission).not.toHaveBeenCalled();
    serialAdapter.status = { state: 'permission-required' };
    await link.connectSerial();
    expect(serialAdapter.requestPermission).toHaveBeenCalledTimes(1);
  });
});
