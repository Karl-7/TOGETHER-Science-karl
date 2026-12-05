import { describe, expect, it } from 'vitest';
import { phoneLikely } from './phoneLikely';

const mq = (coarse: boolean) => (q: string) => ({ matches: q === '(pointer: coarse)' && coarse, media: q }) as MediaQueryList;

describe('phoneLikely (phone button only where phone sensors are likely)', () => {
  it('is true for a coarse pointer, so real phones always get the button', () => {
    expect(phoneLikely({ matchMedia: mq(true) } as unknown as Window)).toBe(true);
  });

  it('is true for touch plus motion events even when the pointer is fine', () => {
    expect(phoneLikely({ matchMedia: mq(false), ontouchstart: null, DeviceMotionEvent: function () {} } as unknown as Window)).toBe(true);
  });

  it('is false for a mouse-only desktop with motion events but no touch', () => {
    expect(phoneLikely({ matchMedia: mq(false), DeviceOrientationEvent: function () {} } as unknown as Window)).toBe(false);
  });

  it('is false with no environment (server render)', () => {
    expect(phoneLikely(undefined)).toBe(false);
  });
});
