import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'see-sound',
  course: 'sound-waves',
  title: 'See your voice',
  prompt: 'Turn the knob to change the note, tilt the board to make it louder',
  needs: ['rotary_encoder', 'icm40608', 'button', 'neopixel', 'speaker', 'st7735_tft'],
  seeAlso: ['pitch', 'waves'],
  why: { sentence: 'Louder sounds make taller waves, and higher notes pack the waves closer together.', Picture },
  order: 1,
};
