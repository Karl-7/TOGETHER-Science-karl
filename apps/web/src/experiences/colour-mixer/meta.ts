import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'colour-mixer',
  course: 'sound-waves',
  title: 'Mix the light',
  prompt: 'Try making yellow from two lights',
  needs: ['rotary_encoder', 'button', 'neopixel'],
  seeAlso: ['colors'],
  why: { sentence: 'Red, green and blue light make every colour.', Picture },
  order: 2,
};
