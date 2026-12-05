import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'melt-and-boil',
  course: 'mixing-matter',
  order: 2,
  title: 'Melt and boil',
  prompt: 'Try: turn the knob to heat it, drop in an ice cube',
  needs: ['rotary_encoder', 'icm40608', 'button', 'neopixel', 'speaker', 'st7735_tft'],
  seeAlso: ['states'],
  why: { sentence: 'While ice melts or water boils, heat goes into changing state, so the temperature holds.', Picture },
};
