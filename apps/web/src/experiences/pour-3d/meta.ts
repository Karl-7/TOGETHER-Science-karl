import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'pour-3d',
  course: 'mixing-matter',
  order: 3,
  title: 'Chemical traffic light',
  prompt: 'Try: press button 1 to pick up the vial, tip the board slowly for red, then pour fast for green',
  needs: ['icm40608', 'button'],
  why: { sentence: 'A fast pour drags air into the liquid, and the more oxygen the dye takes in, the further it turns from yellow through red to green.', Picture },
};
