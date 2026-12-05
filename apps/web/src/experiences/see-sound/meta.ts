import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'see-sound',
  course: 'sound-waves',
  title: 'See your voice',
  goal: 'Reach the stars',
  needs: ['microphone'],
  why: { sentence: 'Louder sounds make taller waves.', Picture },
  order: 1,
};
