import { describe, expect, it, vi } from 'vitest';

vi.mock('../state/station', () => ({ BRIDGE_URL: 'ws://test', useStation: () => undefined }));
vi.mock('../lab/adapters', () => ({ createAdapter: vi.fn(), webSerialAvailable: () => false }));

import { ledSupported } from './useLed';

describe('ledSupported', () => {
  const neo = [{ moduleId: 'distance_sensor' }, { moduleId: 'neopixel' }];

  it('is false without an open bridge, whatever the station says', () => {
    expect(ledSupported(false, neo)).toBe(false);
    expect(ledSupported(false, undefined)).toBe(false);
  });

  it('is true with an open bridge and a neopixel module', () => {
    expect(ledSupported(true, neo)).toBe(true);
  });

  it('is false when the station is known and has no neopixel module', () => {
    expect(ledSupported(true, [{ moduleId: 'distance_sensor' }])).toBe(false);
    expect(ledSupported(true, [])).toBe(false);
  });

  it('is true on an open bridge while the module list is not yet known', () => {
    expect(ledSupported(true, undefined)).toBe(true);
  });
});
