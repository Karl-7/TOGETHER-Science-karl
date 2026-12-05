import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'titration-3d',
  course: 'mixing-matter',
  order: 4,
  title: 'Titration in 3D',
  prompt: 'Try: press button 1 for the sodium hydroxide, tilt the board for drops and swirl until the pink stays',
  needs: ['button', 'icm40608'],
  why: {
    sentence: 'Every hydroxide ion meets a hydrogen ion and makes water; once the acid is used up, one more drop of base turns the phenolphthalein pink for good.',
    Picture,
  },
};
