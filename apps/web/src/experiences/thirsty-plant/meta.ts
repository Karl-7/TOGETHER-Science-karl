import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'thirsty-plant',
  course: 'air-life',
  order: 2,
  title: 'Thirsty plant',
  prompt: 'Try: tip the board to water it, then turn up the sun',
  needs: ['distance_sensor', 'rotary_encoder', 'icm40608', 'button', 'neopixel', 'speaker', 'st7735_tft'],
  why: { sentence: 'Roots drink water to keep the plant strong.', Picture },
};
