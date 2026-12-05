import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'bat-echo',
  course: 'forces-fields',
  order: 2,
  title: 'Bat echo',
  prompt: 'Move the moth and watch its echo on the trace',
  needs: ['distance_sensor'],
  why: { sentence: 'Bats hear echoes to see in the dark.', Picture },
};
