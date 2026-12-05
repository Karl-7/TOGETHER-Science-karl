import { describe, expect, it } from 'vitest';
import { opensUp, pillChoices } from './SourcePill';

describe('input source pill', () => {
  it('with no board linked it still has a menu, offering to connect one', () => {
    const c = pillChoices(['touch'], false);
    expect(c.options).toEqual(['touch']);
    expect(c.canLink).toBe(true);
    expect(c.single).toBe(false);
  });

  it('with the board giving the quantity it offers the kit and no Connect board', () => {
    const c = pillChoices(['kit', 'touch'], true);
    expect(c.options).toEqual(['kit', 'phone', 'touch']);
    expect(c.canLink).toBe(false);
  });

  it('opens upward only when the room below is too short and above is longer', () => {
    const clip = { top: 0, bottom: 710 }; // the lab page's bar ends here, the menu would be cut off
    expect(opensUp({ top: 664, bottom: 700 }, 140, clip)).toBe(true);
    expect(opensUp({ top: 10, bottom: 46 }, 140, clip)).toBe(false);
    expect(opensUp({ top: 60, bottom: 96 }, 700, clip)).toBe(false);
  });
});
