import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'bat-echo',
  course: 'forces-fields',
  order: 2,
  title: 'Bat echo',
  prompt: 'Move your hand to move the moth: hear the echo come home',
  needs: ['distance_sensor', 'button', 'neopixel', 'speaker', 'st7735_tft'],
  seeAlso: ['echo'],
  why: { sentence: 'Bats hear echoes to see in the dark.', Picture },
};
