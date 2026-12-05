import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'colour-mixer',
  course: 'sound-waves',
  title: 'Mix the light',
  goal: 'Match the target colour',
  needs: ['rotary_encoder', 'button', 'neopixel'],
  why: { sentence: 'Red, green and blue light make every colour.', Picture },
  order: 2,
};
