import type { ExperienceMeta } from '../registry';

export const meta: ExperienceMeta = {
  id: 'colour-mixer',
  course: 'sound-waves',
  title: 'Mix the light',
  goal: 'Match the target colour',
  needs: ['rotary_encoder', 'button', 'neopixel'],
  why: { sentence: 'Red, green and blue light make every colour.' },
  order: 2,
};
