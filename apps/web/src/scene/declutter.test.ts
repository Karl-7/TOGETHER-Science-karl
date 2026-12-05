import { describe, expect, it } from 'vitest';
import { declutter, labelWidth } from './declutter';

describe('label declutter', () => {
  it('keeps the nearest label and drops later ones that would overlap it', () => {
    // Far ruler numbers bunch up on screen: 1000, 1100 and 1200 all within a few pixels.
    const keep = declutter([
      { x: 100, y: 300, w: 40, h: 16 },
      { x: 100, y: 200, w: 28, h: 16 },
      { x: 104, y: 190, w: 28, h: 16 },
      { x: 106, y: 182, w: 28, h: 16 },
    ]);
    expect(keep).toEqual([true, true, false, false]);
  });

  it('never places a label under a reserved tag and drops labels behind the camera', () => {
    const keep = declutter([{ x: 50, y: 50, w: 28, h: 16 }, null, { x: 300, y: 50, w: 28, h: 16 }], [{ x: 60, y: 52, w: 90, h: 22 }]);
    expect(keep).toEqual([false, false, true]);
  });

  it('estimates label width from its text', () => {
    expect(labelWidth('1200 mm')).toBeGreaterThan(labelWidth('300'));
  });
});
