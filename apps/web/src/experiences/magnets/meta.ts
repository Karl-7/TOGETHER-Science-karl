import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'magnets',
  course: 'forces-fields',
  order: 1,
  title: 'Magnet pull',
  prompt: 'Bring the magnets together, then flip one',
  needs: ['distance_sensor', 'button'],
  seeAlso: ['magnet'],
  why: { sentence: 'Magnets push and pull through invisible field lines.', Picture },
};
