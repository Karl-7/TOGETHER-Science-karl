import { lazy } from 'react';
import type { ExperienceEntry } from '../registry';
import { Card } from './Card';
import { meta } from './meta';

export const entry: ExperienceEntry = {
  ...meta,
  Experience: lazy(() => import('./Experience')),
  Card,
};
