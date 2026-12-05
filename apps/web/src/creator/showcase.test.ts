import { describe, expect, it } from 'vitest';
import { showcaseFor } from './showcase';

describe('titration showcase', () => {
  it('shows the film once both reagents are named, by formula or name, across turns and languages', () => {
    expect(showcaseFor(['Titrate NaOH with HCl'])).not.toBeNull();
    expect(showcaseFor(['We use sodium hydroxide', 'and then hydrochloric acid'])).not.toBeNull();
    expect(showcaseFor(['氢氧化钠和盐酸中和反应'])).not.toBeNull();
    expect(showcaseFor(['natriumhydroxid och saltsyra'])).not.toBeNull();
    expect(showcaseFor([null, 'naoh', undefined, 'hcl'])).not.toBeNull();
  });

  it('stays away when only one reagent or neither is named, or a word only contains the letters', () => {
    expect(showcaseFor(['Titrate NaOH with vinegar'])).toBeNull();
    expect(showcaseFor(['Magnets pull harder up close'])).toBeNull();
    expect(showcaseFor(['NaOHx and HClO4'])).toBeNull();
  });
});
