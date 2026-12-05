// The bundle as the child sees it: every planned experiment, whether or not its stage has landed yet.
// Registered experiments win; the rest show as "Coming soon" cards so the course never looks empty.
import { COURSES, EXPERIENCES, experienceById, type Course, type CourseId, type ExperienceEntry } from '../experiences/registry';

export interface PlannedExperiment {
  id: string;
  course: CourseId;
  title: string;
  goal: string;
  needs: string[];
  order: number;
}

export const PLANNED: PlannedExperiment[] = [
  { id: 'magnets', course: 'forces-fields', title: 'Magnet Push and Pull', goal: 'Make them snap together', needs: ['distance_sensor', 'button'], order: 1 },
  { id: 'bat-echo', course: 'forces-fields', title: 'Bat Echo', goal: 'Find the moth', needs: ['distance_sensor'], order: 2 },
  { id: 'careful-pour', course: 'mixing-matter', title: 'Careful Pour', goal: 'Pour a perfect rainbow', needs: ['icm40608'], order: 1 },
  { id: 'melt-and-boil', course: 'mixing-matter', title: 'Melt and Boil', goal: 'Melt the ice cube', needs: ['aht20'], order: 2 },
  { id: 'see-sound', course: 'sound-waves', title: 'See Sound', goal: 'Make the wave reach the top', needs: ['microphone'], order: 1 },
  { id: 'colour-mixer', course: 'sound-waves', title: 'Colour Mixer', goal: 'Match the target colour', needs: ['rotary_encoder', 'neopixel'], order: 2 },
  { id: 'breath-cloud', course: 'air-life', title: 'Breath Cloud', goal: 'Keep the room fresh', needs: ['scd40'], order: 1 },
  { id: 'thirsty-plant', course: 'air-life', title: 'Thirsty Plant', goal: 'Keep it happy', needs: ['soil_sensor'], order: 2 },
  { id: 'earthquake', course: 'earth-space', title: 'Shake the City', goal: 'Keep every tower standing', needs: ['icm40608'], order: 1 },
  { id: 'marble-run', course: 'earth-space', title: 'Roll the Marble', goal: 'Roll it into the gold cup', needs: ['icm40608'], order: 2 },
];

export interface CatalogItem {
  id: string;
  course: CourseId;
  title: string;
  goal: string;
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

/** The next ready experiment after this one, in course order; undefined when it was the last. */
export function nextPlayable(id: string): ExperienceEntry | undefined {
  const idx = EXPERIENCES.findIndex((e) => e.id === id);
  const cur = EXPERIENCES[idx];
  const next = EXPERIENCES[idx + 1];
  return cur && next && next.course === cur.course ? next : undefined;
}
