import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'colour-mixer',
  course: 'sound-waves',
  title: 'Mix the light',
  prompt: 'Press the button to pick a lamp, turn the knob, make yellow from two lights',
  needs: ['rotary_encoder', 'button', 'neopixel', 'speaker', 'st7735_tft'],
  seeAlso: ['colors'],
  why: { sentence: 'Red, green and blue light make every colour.', Picture },
  order: 2,
};
