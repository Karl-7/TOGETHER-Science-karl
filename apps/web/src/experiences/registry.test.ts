import { describe, expect, it } from 'vitest';
import { COURSES, EXPERIENCES, experienceById } from './registry';

describe('the registry', () => {
  it('lists every experience once, each in a course', () => {
    const ids = EXPERIENCES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of EXPERIENCES) expect(COURSES.map((c) => c.id)).toContain(e.course);
  });

  it('links each "Also try" both ways, only to experiences that exist', () => {
    for (const e of EXPERIENCES) {
      for (const other of e.seeAlso ?? []) {
        expect(experienceById(other), `${e.id} -> ${other}`).toBeDefined();
        expect(experienceById(other)!.seeAlso ?? [], `${other} -> ${e.id}`).toContain(e.id);
      }
    }
  });
});
