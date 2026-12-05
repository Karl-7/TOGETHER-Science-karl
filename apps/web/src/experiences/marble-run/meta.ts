import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'marble-run',
  course: 'earth-space',
  order: 2,
  title: 'Roll the marble',
  prompt: 'Try: tilt gently, then tilt hard',
  needs: ['icm40608'],
  seeAlso: ['slope'],
  why: { sentence: 'Steeper slopes make gravity pull harder.', Picture },
};
