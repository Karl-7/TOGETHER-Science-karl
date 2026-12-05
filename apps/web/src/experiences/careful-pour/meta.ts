import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'careful-pour',
  course: 'mixing-matter',
  order: 1,
  title: 'Careful pour',
  prompt: 'Try: pour slowly, then pour fast',
  needs: ['icm40608'],
  why: { sentence: 'Denser liquids sink. A gentle pour keeps the layers apart; a fast one mixes them.', Picture },
};
