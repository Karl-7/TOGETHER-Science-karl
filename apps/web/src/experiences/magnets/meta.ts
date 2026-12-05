import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'magnets',
  course: 'forces-fields',
  order: 1,
  title: 'Magnet pull',
  goal: 'Make them snap together',
  needs: ['distance_sensor', 'button'],
  why: { sentence: 'Magnets push and pull through invisible field lines.', Picture },
};
