import { lazy, type LazyExoticComponent } from 'react';
import type { Lab3DComponent } from './types';

/**
 * Labs that have a photoreal 3D view. The key is the lab id (labs/<id>.json); the value loads the scene lazily so
 * three.js only downloads when a 3D lab opens.
 */
export const LAB_3D: Record<string, LazyExoticComponent<Lab3DComponent>> = {
  'pendulum-length-and-period': lazy(() => import('./pendulum/PendulumScene')),
  'magnetic-field-of-a-bar-magnet': lazy(() => import('./magnet/MagnetScene')),
  'pouring-liquids-of-different-density': lazy(() => import('./pour/PourScene')),
};

/** The studio view for any lab without its own scene: renders the lab's LabSpec objects in 3D. */
export const GENERIC_3D: LazyExoticComponent<Lab3DComponent> = lazy(() => import('./generic/LabSpecScene'));

export const hasLab3D = (id: string | undefined): id is string => !!id && id in LAB_3D;
