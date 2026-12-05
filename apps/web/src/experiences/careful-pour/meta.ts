import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'careful-pour',
  course: 'mixing-matter',
  order: 1,
  title: 'Careful pour',
  prompt: 'Try: tilt gently to pour, then tilt hard; turn the knob for another liquid',
  needs: ['icm40608', 'rotary_encoder', 'button', 'neopixel', 'speaker', 'st7735_tft'],
  seeAlso: ['pour-3d'],
  why: { sentence: 'Denser liquids sink. A gentle pour keeps the layers apart; a fast one mixes them.', Picture },
};
