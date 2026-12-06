/**
 * Choosing the textbook experiment for a request. In plan mode the planning call does it (see plan/prompt.ts); a
 * request built without a plan gets one small call of its own here, run alongside the web search. Its system prompt
 * is the index only (fixed per library, so it caches); the request goes in the user message. The answer is an id
 * from the index or "", and code checks it exists.
 */
import { findPepEntry, pepIndex, type PepEntry, type PepLibrary } from './library';

/** The instruction for choosing, shared by the planning prompt and the pick call. */
export function pepChoiceRules(library: PepLibrary): string {
  return `# Textbook experiments (人教版)
Classes follow the PEP textbooks. These are the textbooks' experiments, one per line: id | subject | book | title | topics.
${pepIndex(library)}
When the request is about one of these experiments, or about a concept one of them is the textbook's experiment for, choose its id; the lab will then follow that experiment's design and steps. When none fits, choose "". Choose only from this list.`;
}

const pickSystem = new WeakMap<PepLibrary, string>();

/** The pick call's system prompt: fixed text for a given library. */
export function pickSystemPrompt(library: PepLibrary): string {
  let s = pickSystem.get(library);
  if (s === undefined) {
    s = `You match a teacher's request for a science lab to the textbook experiment it is about.\n\n${pepChoiceRules(library)}\n\n# Output\nReply with only the JSON object { "textbook": id or "" }.`;
    pickSystem.set(library, s);
  }
  return s;
}

export function buildPickMessage(prompt: string): string {
  return `The teacher's request (it may be spoken, informal or brief):\n${prompt}`;
}

/** Structured output for the pick: the id is one of the library's or "". */
export function pickOutputSchema(library: PepLibrary): Record<string, unknown> {
  return {
    type: 'object',
    properties: { textbook: { type: 'string', enum: ['', ...library.map((e) => e.id)] } },
    required: ['textbook'],
    additionalProperties: false,
  };
}

/** The entry a pick reply names; anything else (no object, "", an unknown id) is none. */
export function readPick(raw: unknown, library: PepLibrary): PepEntry | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const id = (raw as { textbook?: unknown }).textbook;
  return typeof id === 'string' ? findPepEntry(library, id.trim()) : undefined;
}
