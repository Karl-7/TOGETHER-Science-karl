import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeAudioContext {
  state = 'running';
  sampleRate = 44100;
  createAnalyser() { return { fftSize: 0, getFloatTimeDomainData: () => undefined }; }
  createMediaStreamSource() { return { connect: () => undefined }; }
  close() { return Promise.resolve(); }
}

const fakeStream = { getTracks: () => [] as { stop: () => void }[] };

describe('phoneHub microphone', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {});
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('shares one microphone prompt between concurrent requests and counts each user', async () => {
    const getUserMedia = vi.fn(() => Promise.resolve(fakeStream));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const { phoneHub } = await import('./phoneHub');

    const results = await Promise.all([phoneHub.requestMic(), phoneHub.requestMic()]);
    expect(results).toEqual([true, true]);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(phoneHub.snapshot().mic).toBe('on');

    phoneHub.releaseMic();
    expect(phoneHub.snapshot().mic).toBe('on');
    phoneHub.releaseMic();
    expect(phoneHub.snapshot().mic).toBe('needs-tap');
  });

  it('reports a refused microphone to every caller and keeps the count at zero', async () => {
    const getUserMedia = vi.fn(() => Promise.reject(new Error('denied')));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const { phoneHub } = await import('./phoneHub');

    expect(await Promise.all([phoneHub.requestMic(), phoneHub.requestMic()])).toEqual([false, false]);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(phoneHub.snapshot().mic).toBe('denied');
  });
});
