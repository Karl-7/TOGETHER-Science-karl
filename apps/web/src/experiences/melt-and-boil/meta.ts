import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'melt-and-boil',
  course: 'mixing-matter',
  order: 2,
  title: 'Melt and boil',
  prompt: 'Try: heat it up, then let it cool',
  needs: ['aht20'],
  why: { sentence: 'While ice melts or water boils, heat goes into changing state, so the temperature holds.', Picture },
};
