import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'thirsty-plant',
  course: 'air-life',
  order: 2,
  title: 'Thirsty plant',
  goal: 'Make it flower',
  needs: ['soil_sensor'],
  why: { sentence: 'Roots drink water to keep the plant strong.', Picture },
};
