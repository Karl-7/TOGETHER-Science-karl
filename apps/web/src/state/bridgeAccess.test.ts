import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeSocket {
  static opened: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: unknown = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(public url: string) { FakeSocket.opened.push(url); }
  send() { /* not under test */ }
  close() { /* not under test */ }
}

const statusReply = (listening: boolean) =>
  vi.fn(async () => new Response(JSON.stringify({ listening }), { headers: { 'content-type': 'application/json' } }));

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.opened = [];
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('servedLocally', () => {
  it('is true only for pages served from this computer', async () => {
    const { servedLocally } = await import('./bridgeAccess');
    for (const h of ['localhost', '127.0.0.1', '[::1]', 'app.localhost']) expect(servedLocally(h)).toBe(true);
    for (const h of ['together-science-seven.vercel.app', '192.168.1.20', 'localhost.example.com', '']) expect(servedLocally(h)).toBe(false);
  });
});

describe('station probe and the bridge', () => {
  it('a visit to the public site opens no bridge socket and settles on offline', async () => {
    vi.stubGlobal('location', { hostname: 'together-science-seven.vercel.app' });
    const fetchSpy = statusReply(true);
    vi.stubGlobal('fetch', fetchSpy);
    const { useStation } = await import('./station');
    const stop = useStation.getState().start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.opened).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useStation.getState().link).toBe('offline');
    stop();
  });

  it('asking for the kit opens the bridge socket', async () => {
    vi.stubGlobal('location', { hostname: 'together-science-seven.vercel.app' });
    const { useStation } = await import('./station');
    const { requestBridge } = await import('./bridgeAccess');
    const stop = useStation.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    requestBridge();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.opened).toEqual(['ws://127.0.0.1:8787']);
    stop();
  });

  it('a local page connects on its own when the local server reports the bridge listening', async () => {
    vi.stubGlobal('location', { hostname: 'localhost' });
    const fetchSpy = statusReply(true);
    vi.stubGlobal('fetch', fetchSpy);
    const { useStation } = await import('./station');
    const { LOCAL_BRIDGE_CHECK_URL } = await import('./bridgeAccess');
    const stop = useStation.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchSpy).toHaveBeenCalledWith(LOCAL_BRIDGE_CHECK_URL, expect.anything());
    expect(FakeSocket.opened).toEqual(['ws://127.0.0.1:8787']);
    stop();
  });

  it('a local page stays quiet when the bridge is not running', async () => {
    vi.stubGlobal('location', { hostname: '127.0.0.1' });
    vi.stubGlobal('fetch', statusReply(false));
    const { useStation } = await import('./station');
    const stop = useStation.getState().start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.opened).toEqual([]);
    expect(useStation.getState().link).toBe('offline');
    stop();
  });
});
