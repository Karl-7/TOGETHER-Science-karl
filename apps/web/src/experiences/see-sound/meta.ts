import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'see-sound',
  course: 'sound-waves',
  title: 'See your voice',
  prompt: 'Try a low hum, then a high whistle',
  needs: ['microphone'],
  why: { sentence: 'Louder sounds make taller waves, and higher notes pack the waves closer together.', Picture },
  order: 1,
};
