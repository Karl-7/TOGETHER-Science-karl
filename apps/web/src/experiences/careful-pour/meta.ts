import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'careful-pour',
  course: 'mixing-matter',
  order: 1,
  title: 'Careful pour',
  goal: 'Pour a perfect rainbow',
  needs: ['icm40608'],
  why: { sentence: 'Heavy liquids sink, light ones float, if you pour gently.', Picture },
};
