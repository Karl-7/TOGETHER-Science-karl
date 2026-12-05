// Where each Hands-on Lab experiment sits among the five courses, in the order it is shown there. Every lab
// experiment is listed exactly once (registry.test.ts checks it against handson.json). The lab's featured one
// (titration) comes first in its course.
import type { CourseId } from '../../registry';

export const LAB_COURSES: Record<CourseId, readonly string[]> = {
  'forces-fields': [
    'friction',
    'newton2',
    'lever',
    // Circuits, generators and electromagnets: currents and the magnetic fields they make and are made by.
    'circuit',
    'parallel',
    'generator',
    'electromagnet',
  ],
  'mixing-matter': [
    // Every chemistry experiment goes here.
    'titration',
    'flame_test',
    'indicator',
    'hydrogen',
    'permanganate',
    'limewater',
    'copper_hydroxide',
    'catalyst',
    'starch_iodine',
    'cabbage',
    'baking_soda',
    'states',
    // How much heat a material takes to warm up is a property of the substance, beside melting and boiling.
    'specific_heat',
  ],
  'sound-waves': [
    // Light is a wave too, and the course already holds the colour-mixing light experiment, so the optics go here.
    'pitch',
    'beats',
    'resonance',
    'waves',
    // Thunder is timed by the speed of sound against the (almost instant) speed of light.
    'thunder',
    'colors',
    'refraction',
  ],
  'air-life': [
    // Reaction time measures the body: eye, brain and muscle.
    'reaction',
  ],
  'earth-space': [
    // The course is "Earth & Motion": falling, swinging, rolling and colliding under the Earth's gravity.
    'pendulum',
    'free_fall',
    'slope',
    'circular',
    'collision',
    'projectile',
    'spring_mass',
    'quake',
  ],
};

/**
 * Lab experiments and the app's own experiences that show the same science (checked by reading both). Each pair is
 * linked both ways as "Also try". careful-pour is not paired with the lab's pouring experiments: they share the
 * tilt-to-pour hand action, but careful-pour is about density layers and the lab ones are reactions and titration.
 */
export const LAB_SEE_ALSO: readonly (readonly [lab: string, app: string])[] = [
  ['quake', 'earthquake'],
  ['slope', 'marble-run'],
  ['states', 'melt-and-boil'],
  ['titration', 'titration-3d'],
  ['colors', 'colour-mixer'],
  ['pitch', 'see-sound'],
  ['waves', 'see-sound'],
];

/** Lab experiments come after the course's own experiences, except the featured ones, which come first. */
export const LAB_ORDER_AFTER = 100;
