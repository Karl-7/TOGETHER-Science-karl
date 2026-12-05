import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'melt-and-boil',
  course: 'mixing-matter',
  order: 2,
  title: 'Melt the ice',
  goal: 'Melt the ice cube',
  needs: ['aht20'],
  why: { sentence: 'Heat makes particles move faster.', Picture },
};
