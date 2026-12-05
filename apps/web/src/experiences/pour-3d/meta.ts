import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'pour-3d',
  course: 'mixing-matter',
  order: 3,
  title: 'Chemical traffic light',
  prompt: 'Try: follow the lab sheet: button 1 for each solution, tilt the board to pour, then shake the board for red and green',
  needs: ['icm40608', 'button'],
  why: { sentence: 'Shaking beats air into the liquid: the more oxygen the dye takes in, the further it turns from yellow through red to green, and the glucose slowly turns it back.', Picture },
};
