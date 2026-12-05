import type { ExperienceMeta } from '../registry';
import { Picture } from '../magnets/Picture';

export const meta: ExperienceMeta = {
  id: 'magnets-3d',
  course: 'forces-fields',
  order: 3,
  title: 'Feel the pull in 3D',
  prompt: 'Try: close the gap with your hand, then turn the board over',
  needs: ['distance_sensor', 'icm40608', 'button'],
  seeAlso: ['magnets'],
  why: { sentence: 'Magnets push and pull through invisible field lines, and the force grows fast as the gap closes.', Picture },
};
