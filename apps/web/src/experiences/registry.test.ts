import { describe, expect, it } from 'vitest';
import { COURSES, EXPERIENCES, experienceById, experiencesIn } from './registry';
import data from './_handson/data/handson.json';
import { LAB_COURSES, LAB_SEE_ALSO } from './_handson/data/courses';

const labIds = data.presets.map((p) => p.id);
const listed = Object.values(LAB_COURSES).flat();

describe('the registry with the Hands-on Lab', () => {
  it('lists every lab experiment as an experience, once, beside the folders of single experiences', () => {
    const ids = EXPERIENCES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of labIds) expect(ids).toContain(id);
    expect(ids.length).toBeGreaterThan(labIds.length);
  });

  it('places every lab experiment in exactly one course, and nothing that is not a lab experiment', () => {
    expect([...listed].sort()).toEqual([...labIds].sort());
    expect(new Set(listed).size).toBe(listed.length);
    for (const c of COURSES) for (const id of LAB_COURSES[c.id]) expect(experienceById(id)?.course).toBe(c.id);
  });

  it('puts every chemistry experiment in Mixing & Matter', () => {
    for (const p of data.presets.filter((x) => x.subject === 'chemistry')) expect(experienceById(p.id)?.course).toBe('mixing-matter');
  });

  it('shows the featured lab experiments first in their courses', () => {
    for (const id of data.featured) {
      const course = experienceById(id)!.course;
      expect(experiencesIn(course)[0]?.id).toBe(id);
    }
  });

  it('gives every lab experiment kit modules, a prompt and a why', () => {
    for (const id of labIds) {
      const e = experienceById(id)!;
      expect(e.needs.length).toBeGreaterThan(0);
      expect(e.prompt).toBeTruthy();
      expect(e.why?.sentence).toBeTruthy();
      expect(data.presets.find((p) => p.id === id)!.explanation).toContain(e.why!.sentence);
    }
  });

  it('links each "Also try" both ways, only to experiences that exist', () => {
    for (const e of EXPERIENCES) {
      for (const other of e.seeAlso ?? []) {
        expect(experienceById(other), `${e.id} -> ${other}`).toBeDefined();
        expect(experienceById(other)!.seeAlso ?? [], `${other} -> ${e.id}`).toContain(e.id);
      }
    }
    for (const [lab, app] of LAB_SEE_ALSO) expect(experienceById(lab)?.seeAlso).toContain(app);
  });
});
