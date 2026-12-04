import type { TemplateId } from '../types';
import type { TemplateRenderer } from './contract';
import { linearTrack } from './LinearTrack';
import { pendulum } from './Pendulum';
import { sensorBench } from './SensorBench';
import { tofLattice } from './TofLattice';

export const RENDERERS: Record<TemplateId, TemplateRenderer> = {
  'tof-lattice': tofLattice,
  pendulum,
  'linear-track': linearTrack,
  'sensor-bench': sensorBench,
};
