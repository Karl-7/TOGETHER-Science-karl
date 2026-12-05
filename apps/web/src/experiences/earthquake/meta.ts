import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'earthquake',
  course: 'earth-space',
  order: 1,
  title: 'Shake the city',
  goal: 'Keep every tower standing',
  needs: ['icm40608'],
  why: { sentence: 'Strong bases stop the sway.', Picture },
};
