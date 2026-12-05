import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'earthquake',
  course: 'earth-space',
  order: 1,
  title: 'Earthquake tower',
  prompt: 'Try: shake the board, turn the knob to the building rhythm, press the button',
  needs: ['icm40608', 'rotary_encoder', 'button', 'distance_sensor', 'neopixel', 'speaker', 'st7735_tft'],
  seeAlso: ['quake'],
  why: {
    sentence:
      'A building sways at its natural frequency, about 10 Hz divided by its storeys. Shaking at that rhythm builds resonance. Base isolators let the ground move without carrying the building along.',
    Picture,
  },
};
