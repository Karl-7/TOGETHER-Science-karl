import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'marble-run',
  course: 'earth-space',
  order: 2,
  title: 'Roll the marble',
  prompt: 'Try: tilt the board gently, then tilt it hard',
  needs: ['icm40608', 'neopixel', 'speaker', 'st7735_tft', 'button'],
  seeAlso: ['slope'],
  why: { sentence: 'Steeper slopes make gravity pull harder.', Picture },
};
