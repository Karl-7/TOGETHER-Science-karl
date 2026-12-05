// The course bundle: hands-on experiments where a physical action with the kit's sensors drives a live
// picture of the science behind it. Each experiment lives in its own folder and is listed here.
import type { ComponentType, LazyExoticComponent } from 'react';

export type CourseId = 'forces-fields' | 'mixing-matter' | 'sound-waves' | 'air-life' | 'earth-space';

export interface Course {
  id: CourseId;
  title: string;
  /** Accent colour token name, e.g. 'var(--course-forces)'. */
  accent: string;
}

export interface ExperienceProps {
  /** False before Start and while paused. */
  running: boolean;
  /** @deprecated Experiences are free play; the player ignores this. Remove calls to it. */
  onGoal?(): void;
}

export interface ExperienceMeta {
  id: string;
  course: CourseId;
  /** 2 to 5 words. */
  title: string;
  /** One open invitation shown on the intro and course card, e.g. "Try: bring the magnets close". Optional. */
  prompt?: string;
  /** @deprecated Free play has no goal; use `prompt`. Kept optional so older meta files compile. */
  goal?: string;
  /** Kit module ids from registry/modules that drive it, e.g. ['distance_sensor']. */
  needs: string[];
  /** Optional reveal after playing: one sentence, optionally one picture. */
  why?: { sentence: string; Picture?: ComponentType };
  /** Position within its course, 1 first. */
  order: number;
  /** Ids of other experiences that show the same science, offered on the intro and the why card as "Also try". */
  seeAlso?: string[];
}

export interface ExperienceEntry extends ExperienceMeta {
  Experience: LazyExoticComponent<ComponentType<ExperienceProps>>;
  /** Looping mini version for cards; must be cheap and pause when `playing` is false. */
  Card: ComponentType<{ playing: boolean }>;
}

export const COURSES: Course[] = [
  { id: 'forces-fields', title: 'Forces & Fields', accent: 'var(--course-forces, #3b5bdb)' },
  { id: 'mixing-matter', title: 'Mixing & Matter', accent: 'var(--course-matter, #e8590c)' },
  { id: 'sound-waves', title: 'Sound & Waves', accent: 'var(--course-sound, #7048e8)' },
  { id: 'air-life', title: 'Air & Life', accent: 'var(--course-air, #2b8a3e)' },
  { id: 'earth-space', title: 'Earth & Motion', accent: 'var(--course-earth, #c2255c)' },
];

// Each experiment folder exports `entry` (an ExperienceEntry) from ./<id>/entry.ts(x); found automatically,
// so adding an experiment never means editing this file. A folder that holds many experiments (the Hands-on Lab's)
// exports `entries` instead.
const found = import.meta.glob<{ entry?: ExperienceEntry; entries?: ExperienceEntry[] }>('./*/entry.{ts,tsx}', { eager: true });
const courseRank = (c: CourseId) => COURSES.findIndex((x) => x.id === c);

export const EXPERIENCES: ExperienceEntry[] = Object.values(found)
  .flatMap((m) => [...(m.entry ? [m.entry] : []), ...(m.entries ?? [])])
  .sort((a, b) => courseRank(a.course) - courseRank(b.course) || a.order - b.order);

export const experienceById = (id: string) => EXPERIENCES.find((e) => e.id === id);
export const experiencesIn = (course: CourseId) => EXPERIENCES.filter((e) => e.course === course);
