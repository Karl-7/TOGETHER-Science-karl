import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'titration-3d',
  course: 'mixing-matter',
  order: 4,
  title: 'Titration in 3D',
  prompt: 'Try: follow the lab sheet: button 1 for each reagent, tilt the board to use it, shake to swirl until the pale pink stays',
  needs: ['button', 'icm40608'],
  why: {
    sentence: 'Every hydroxide ion meets a hydrogen ion and makes water; once the acid is used up, one more drop of base turns the phenolphthalein pink for good.',
    Picture,
  },
};
