// The courses and their experiments as visitors see them.
import { COURSES, EXPERIENCES, experienceById, type Course, type CourseId, type ExperienceEntry } from '../experiences/registry';

/** A course's experiments, in their order. */
export function catalogFor(course: CourseId): ExperienceEntry[] {
  return EXPERIENCES.filter((e) => e.course === course).sort((a, b) => a.order - b.order);
}

export const courseCount = (course: CourseId) => catalogFor(course).length;

export function courseById(id: string | undefined): Course | undefined {
  return COURSES.find((c) => c.id === id);
}

/** Finds a ready experiment by id. */
export const findPlayable = (id: string | undefined) => (id ? experienceById(id) : undefined);
