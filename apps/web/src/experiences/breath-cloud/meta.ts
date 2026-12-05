import type { ExperienceMeta } from '../registry';
import { Picture } from './Picture';

export const meta: ExperienceMeta = {
  id: 'breath-cloud',
  course: 'air-life',
  order: 1,
  title: 'Breath cloud',
  prompt: 'Breathe out near the sensor, then turn the knob or shake the board to air the room',
  needs: ['distance_sensor', 'rotary_encoder', 'icm40608', 'button', 'neopixel', 'speaker', 'st7735_tft'],
  why: { sentence: 'Fresh air clears our breath.', Picture },
};
