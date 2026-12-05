import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'magnets',
  course: 'forces-fields',
  order: 1,
  title: 'Magnet pull',
  prompt: 'Try: close the gap with your hand, then press the button',
  needs: ['distance_sensor', 'button', 'neopixel', 'speaker', 'st7735_tft'],
  seeAlso: ['magnet', 'magnets-3d'],
  why: { sentence: 'Magnets push and pull through invisible field lines.', Picture },
};
