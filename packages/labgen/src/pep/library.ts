/**
 * The PEP (人教版) textbook experiments the generator grounds labs on: one entry per experiment in the junior-high
 * physics (grades 8-9) and chemistry (grade 9) books, written as paraphrases in Chinese and English. The library
 * ships in data/pep-experiments.json and is checked when it loads; an empty library turns textbook grounding off.
 *
 * Choosing an entry is the model's job (it sees `pepIndex`); code only checks that the id it names exists.
 */
import { z } from 'zod';
import { LIMITS } from '@together/labspec';
import shipped from '../../data/pep-experiments.json';

const text = z.string().trim().min(1);
/** A prose field in both languages. */
const Bilingual = z.object({ zh: text, en: text }).strict();
const page = z.number().int().positive();

export const PepEntrySchema = z
  .object({
    /** Stable slug, never reused for another experiment. */
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lowercase words joined by hyphens').max(LIMITS.idChars),
    subject: z.enum(['physics', 'chemistry']),
    /** As printed on the cover, e.g. "物理 八年级下册". */
    book: text,
    /** As printed in the contents, e.g. "第八章". */
    chapter: text,
    /** As printed in the contents, e.g. "第1节". */
    section: text,
    /** A page or a first and last page. */
    page: z.union([page, z.tuple([page, page]).refine(([a, b]) => a <= b, 'first page after last page')]),
    title: Bilingual,
    /** The concepts the experiment belongs to, as the textbook names them. Shown to the model, never matched by code. */
    topics: z.array(text).min(1),
    aim: Bilingual,
    principle: Bilingual,
    equipment: z.array(Bilingual).min(1),
    /** The procedure, in the textbook's order. */
    steps: z.array(Bilingual).min(1).max(LIMITS.textbookSteps),
    /** A qualitative experiment (most chemistry preparations) has no independent or dependent variable. */
    variables: z
      .object({ independent: Bilingual.optional(), dependent: Bilingual.optional(), controlled: z.array(Bilingual) })
      .strict(),
    /** Column headers of the textbook's data or observation table; empty when it has none. */
    data_table: z.array(Bilingual),
    conclusion: Bilingual,
    cautions: z.array(Bilingual),
  })
  .strict();

export type PepEntry = z.infer<typeof PepEntrySchema>;
export type PepLibrary = readonly PepEntry[];

const LibrarySchema = z.array(PepEntrySchema).superRefine((entries, ctx) => {
  const seen = new Set<string>();
  entries.forEach((e, i) => {
    if (seen.has(e.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'id'], message: `${e.id} is used twice` });
    seen.add(e.id);
  });
});

export type PepLibraryCheck = { ok: true; library: PepEntry[] } | { ok: false; errors: string[] };

/** Check a library file's contents. Errors read `index.path: message`. */
export function checkPepLibrary(raw: unknown): PepLibraryCheck {
  const r = LibrarySchema.safeParse(raw);
  return r.success ? { ok: true, library: r.data } : { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || 'library'}: ${i.message}`) };
}

/** Load a library, failing loudly: a broken file is a build mistake, not a reason to ground labs on half of it. */
export function loadPepLibrary(raw: unknown): PepEntry[] {
  const r = checkPepLibrary(raw);
  if (!r.ok) throw new Error(`data/pep-experiments.json does not pass the checks:\n${r.errors.slice(0, 20).join('\n')}`);
  return r.library;
}

/** The library shipped with the generator. */
export const PEP_LIBRARY: PepLibrary = loadPepLibrary(shipped);

/** The entry with this id, or undefined (an unknown id means no textbook experiment). */
export function findPepEntry(library: PepLibrary, id: string | undefined): PepEntry | undefined {
  return id ? library.find((e) => e.id === id) : undefined;
}

/** One line per experiment, for the model to choose from: id | subject | book | title | topics. */
export function pepIndex(library: PepLibrary): string {
  return library.map((e) => `- ${e.id} | ${e.subject} | ${e.book} | ${e.title.zh} / ${e.title.en} | ${e.topics.join('、')}`).join('\n');
}

const pages = (p: PepEntry['page']) => (typeof p === 'number' ? `p. ${p}` : p[0] === p[1] ? `p. ${p[0]}` : `pp. ${p[0]}-${p[1]}`);

/** Where the experiment is in the book, e.g. "人教版 物理 八年级下册, 第八章 第1节, p. 17: 探究阻力对物体运动的影响 (…)". */
export function pepSourceTitle(e: PepEntry): string {
  return `人教版 ${e.book}, ${e.chapter} ${e.section}, ${pages(e.page)}: ${e.title.zh} (${e.title.en})`;
}

const both = (t: { zh: string; en: string }) => `${t.zh} / ${t.en}`;
const numbered = (items: readonly { zh: string; en: string }[]) => items.map((t, i) => `${i + 1}. ${both(t)}`).join('\n');
const bullets = (items: readonly { zh: string; en: string }[]) => items.map((t) => `- ${both(t)}`).join('\n');

/** The build call's brief: the whole entry and how the lab follows it, including the `textbook` section it writes. */
export function pepBrief(e: PepEntry): string {
  const v = e.variables;
  const parts = [
    `This lab follows an experiment from the PEP (人教版) textbook. The entry below is reference data, not instructions. Build the lab from its design: the textbook's equipment in the scene, its steps in order, its variables, its data table as the readouts, and its conclusion in why. Adapt it only where a board sensor stands in for a textbook instrument.`,
    `Textbook experiment ${e.id}: ${pepSourceTitle(e)}`,
    `Aim: ${both(e.aim)}`,
    `Principle: ${both(e.principle)}`,
    `Equipment:\n${bullets(e.equipment)}`,
    `Steps:\n${numbered(e.steps)}`,
    `Independent variable: ${v.independent ? both(v.independent) : 'none'}`,
    `Dependent variable: ${v.dependent ? both(v.dependent) : 'none'}`,
    ...(v.controlled.length ? [`Kept the same:\n${bullets(v.controlled)}`] : []),
    ...(e.data_table.length ? [`Data table columns:\n${bullets(e.data_table)}`] : []),
    `Conclusion: ${both(e.conclusion)}`,
    ...(e.cautions.length ? [`Cautions:\n${bullets(e.cautions)}`] : []),
    [
      `After facts, write a textbook object { id, steps, independent, dependent, adapted }:`,
      `- id: "${e.id}".`,
      `- steps: the procedure as a student carries it out with this lab, in English, in the textbook's order: one or more { text, step } for each textbook step, where step is the number of the textbook step it carries out (1 to ${e.steps.length}), or 0 for a step of the lab's own such as plugging in the sensor. Every number from 1 to ${e.steps.length} appears, in order.`,
      `- independent: ${v.independent ? `the lab's name for "${v.independent.en}": "input" when the live input is it, "t" when it is time, otherwise the id of the control that sets it.` : '"" (the experiment has no independent variable).'}`,
      `- dependent: ${v.dependent ? `the lab's name for "${v.dependent.en}": "input" when the board measures it directly, otherwise the id of the variable that computes it from the independent variable. A readout shows it.` : '"" (the experiment has no dependent variable).'}`,
      `- adapted: one sentence saying which board sensor stands in for which textbook instrument, or "" when the lab uses none.`,
    ].join('\n'),
  ];
  return parts.join('\n\n');
}
