// The Hands-on Lab's experiments as experiences: one entry per lab experiment, all from this one folder.
import { lazy } from 'react';
import type { CourseId, ExperienceEntry, ExperienceProps } from '../registry';
import { LabCard } from './Card';
import { LAB_COURSES, LAB_ORDER_AFTER, LAB_SEE_ALSO } from './data/courses';
import { FEATURED, PRESETS, needsOf, promptOf, shortTitle, whyOf } from './presets';

function placeOf(id: string): { course: CourseId; order: number } | undefined {
  for (const [course, ids] of Object.entries(LAB_COURSES) as [CourseId, readonly string[]][]) {
    const at = ids.indexOf(id);
    if (at >= 0) return { course, order: FEATURED.includes(id) ? 0 : LAB_ORDER_AFTER + at };
  }
  return undefined;
}

export const entries: ExperienceEntry[] = PRESETS.flatMap((p) => {
  const place = placeOf(p.id);
  if (!place) return [];
  const seeAlso = LAB_SEE_ALSO.filter(([lab]) => lab === p.id).map(([, app]) => app);
  const entry: ExperienceEntry = {
    id: p.id,
    course: place.course,
    order: place.order,
    title: shortTitle(p),
    prompt: promptOf(p),
    needs: needsOf(p),
    why: { sentence: whyOf(p) },
    ...(seeAlso.length ? { seeAlso } : {}),
    Experience: lazy(() =>
      import('./Experience').then((m) => ({ default: (props: ExperienceProps) => <m.default {...props} presetId={p.id} /> })),
    ),
    Card: ({ playing }) => <LabCard presetId={p.id} playing={playing} />,
  };
  return [entry];
});
