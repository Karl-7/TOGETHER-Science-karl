import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'breath-cloud',
  course: 'air-life',
  order: 1,
  title: 'Breath cloud',
  goal: 'Keep the room fresh',
  needs: ['scd40_air_quality'],
  why: { sentence: 'Fresh air clears our breath.', Picture },
};
