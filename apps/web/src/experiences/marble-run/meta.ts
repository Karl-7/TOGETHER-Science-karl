import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'marble-run',
  course: 'earth-space',
  order: 2,
  title: 'Roll the marble',
  goal: 'Reach the gold cup',
  needs: ['icm40608'],
  why: { sentence: 'Steeper slopes make gravity pull harder.', Picture },
};
