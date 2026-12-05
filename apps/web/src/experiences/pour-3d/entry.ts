import { lazy } from 'react';
import type { ExperienceEntry } from '../registry';
import { meta } from './meta';
import Card from './Card';

export const entry: ExperienceEntry = {
  ...meta,
  Experience: lazy(() => import('./Experience')),
  Card,
};
