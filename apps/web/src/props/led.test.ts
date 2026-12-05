import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../state/station', () => ({ BRIDGE_URL: 'ws://test' }));
vi.mock('../lab/adapters', () => ({ createAdapter: vi.fn(), webSerialAvailable: () => false }));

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

describe('sendLed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('sends a clamped led command and throttles to the newest colour', async () => {
    const link = await import('./kitLink');
    const release = link.acquireKit();
    const sock = FakeSocket.last;
    expect(link.LED_COMMAND_SUPPORTED).toBe(true);
    expect(link.sendLed(300, -5, 12.4)).toBe(true);
    expect(JSON.parse(sock.sent[0]!)).toEqual({ type: 'led', r: 255, g: 0, b: 12 });
    for (let i = 1; i <= 9; i++) link.sendLed(i, 0, 0);
    expect(sock.sent).toHaveLength(1);
    vi.advanceTimersByTime(60);
    expect(sock.sent).toHaveLength(2);
    expect(JSON.parse(sock.sent[1]!)).toEqual({ type: 'led', r: 9, g: 0, b: 0 });
    release();
  });

  it('does nothing without an open bridge', async () => {
    const link = await import('./kitLink');
    expect(link.sendLed(1, 2, 3)).toBe(false);
  });
});
