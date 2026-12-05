import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COURSES, experienceById } from './registry';

const NEW = [
  { id: 'pour-3d', course: 'mixing-matter', old: 'careful-pour' },
  { id: 'magnets-3d', course: 'forces-fields', old: 'magnets' },
  { id: 'titration-3d', course: 'mixing-matter', old: 'titration' },
] as const;

describe('the live 3D experiments', () => {
  for (const { id, course, old } of NEW) {
    it(`${id} is registered in ${course} with valid meta, beside the 2D ${old}`, () => {
      const e = experienceById(id);
      expect(e, `${id} is not registered`).toBeDefined();
      expect(e!.course).toBe(course);
      expect(COURSES.map((c) => c.id)).toContain(e!.course);
      const words = e!.title.split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(2);
      expect(words).toBeLessThanOrEqual(5);
      expect(e!.prompt).toBeTruthy();
      expect(e!.why?.sentence).toBeTruthy();
      expect(e!.Experience).toBeDefined();
      expect(e!.Card).toBeTypeOf('function');
      for (const m of e!.needs) expect(existsSync(new URL(`../../../../registry/modules/${m}.json`, import.meta.url)), `module ${m}`).toBe(true);
      expect(e!.seeAlso).toContain(old);
      expect(experienceById(old)?.seeAlso).toContain(id);
    });
  }
});
