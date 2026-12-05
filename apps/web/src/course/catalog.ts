// The bundle as visitors see it: every planned experiment, whether or not its stage has landed yet.
// Registered experiments win; the rest show as "Coming soon" cards so a course never looks empty.
import { COURSES, EXPERIENCES, experienceById, type Course, type CourseId, type ExperienceEntry } from '../experiences/registry';

export interface PlannedExperiment {
  id: string;
  course: CourseId;
  title: string;
  prompt?: string;
  needs: string[];
  order: number;
}

export const PLANNED: PlannedExperiment[] = [
  { id: 'careful-pour', course: 'mixing-matter', title: 'Careful Pour', needs: ['icm40608'], order: 1 },
  { id: 'melt-and-boil', course: 'mixing-matter', title: 'Melt and boil', needs: ['aht20'], order: 2 },
  { id: 'see-sound', course: 'sound-waves', title: 'See Sound', needs: ['microphone'], order: 1 },
  { id: 'colour-mixer', course: 'sound-waves', title: 'Colour Mixer', needs: ['rotary_encoder', 'neopixel'], order: 2 },
  { id: 'thirsty-plant', course: 'air-life', title: 'Thirsty Plant', needs: ['soil_sensor'], order: 2 },
  { id: 'earthquake', course: 'earth-space', title: 'Shake the City', needs: ['icm40608'], order: 1 },
  { id: 'marble-run', course: 'earth-space', title: 'Roll the Marble', needs: ['icm40608'], order: 2 },
];

export interface CatalogItem {
  id: string;
  course: CourseId;
  title: string;
  prompt?: string;
  needs: string[];
  order: number;
  /** Present when the experiment is ready to play. */
  entry?: ExperienceEntry;
}

export function catalogFor(course: CourseId): CatalogItem[] {
  const real = EXPERIENCES.filter((e) => e.course === course).map<CatalogItem>((e) => ({ ...e, entry: e }));
  const have = new Set(real.map((r) => r.id));
  const soon = PLANNED.filter((p) => p.course === course && !have.has(p.id));
  return [...real, ...soon].sort((a, b) => a.order - b.order);
}

export const courseCount = (course: CourseId) => catalogFor(course).length;

export function courseById(id: string | undefined): Course | undefined {
  return COURSES.find((c) => c.id === id);
}

/** Finds a ready experiment by id. */
export const findPlayable = (id: string | undefined) => (id ? experienceById(id) : undefined);

/** Planned details for an id with no stage yet. */
export const findPlanned = (id: string | undefined) => PLANNED.find((p) => p.id === id);

