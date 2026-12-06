/**
 * A lab plan, worked out in a conversation with the teacher: which Atech modules the lab needs and on which board.
 * Each turn the model answers with a short spoken reply and the plan so far; this file checks both. Browser-safe,
 * so the Creator checks what the server sends with the same rules.
 */
import { z } from 'zod';
import { LIMITS, type InputKind } from '@together/labspec';
import { BOARDS, BOARD_IDS, DEFAULT_BOARD, MODULE_IDS, moduleById, type BoardId, type ModuleId } from './atech';
import { MOTION_IDS, POSE_IDS, PROP_IDS, StageSchema } from './stage';

/** No board holds more modules than the largest one has ports. */
const MAX_PARTS = Math.max(...BOARDS.map((b) => b.ports.length));

/** "" means absent: the model's structured output writes every field. */
const optional = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === '' || v === null ? undefined : v), t.optional());
const text = z.string().trim().min(1);

const PlanPart = z.object({ module: z.enum(MODULE_IDS), purpose: text });

const PlanFields = z.object({
  title: text.max(LIMITS.titleChars),
  goal: text,
  board: optional(z.enum(BOARD_IDS)),
  parts: z.array(PlanPart).max(MAX_PARTS),
  /** A stage whose board is "" is absent: the model writes every field. */
  stage: z.preprocess((v) => (v && typeof v === 'object' && (v as { board?: unknown }).board === '' ? undefined : v), optional(StageSchema)),
  /** The id of the textbook experiment the lab follows; the server checks it against its library. */
  textbook: optional(text.max(LIMITS.idChars)),
});

/** The stage is about a module the plan uses. */
const stageInPlan = (p: z.output<typeof PlanFields>, ctx: z.RefinementCtx) => {
  const m = p.stage?.module;
  if (m && !p.parts.some((x) => x.module === m)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['stage', 'module'], message: `${m} is not one of the parts` });
};

export const PlanSchema = PlanFields.superRefine(stageInPlan);

export type Plan = z.output<typeof PlanSchema>;
export type PlanPart = Plan['parts'][number];

/** One turn of the planning conversation as the model writes it: the spoken reply and the plan. */
const PlanTurnSchema = PlanFields.extend({ reply: text }).superRefine(stageInPlan);

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || 'plan'}: ${i.message}`);

export type PlanCheck = { ok: true; plan: Plan } | { ok: false; errors: string[] };

/** Validate a plan a client sends back. Errors read `path: message`. */
export function checkPlan(raw: unknown): PlanCheck {
  const r = PlanSchema.safeParse(raw);
  return r.success ? { ok: true, plan: r.data } : { ok: false, errors: issues(r.error) };
}

export type PlanTurnCheck = { ok: true; reply: string; plan: Plan } | { ok: false; errors: string[] };

/** Validate the model's answer to one turn. */
export function checkPlanTurn(raw: unknown): PlanTurnCheck {
  const r = PlanTurnSchema.safeParse(raw);
  if (!r.success) return { ok: false, errors: issues(r.error) };
  const { reply, ...plan } = r.data;
  return { ok: true, reply, plan };
}

/** The board the plan uses. */
export const planBoard = (plan: Plan): BoardId => plan.board ?? DEFAULT_BOARD;

export interface PartCount {
  module: ModuleId;
  count: number;
  purposes: string[];
}

/** Parts grouped by module, in the order they first appear. */
export function partCounts(parts: readonly PlanPart[]): PartCount[] {
  const by = new Map<ModuleId, PartCount>();
  for (const p of parts) {
    const c = by.get(p.module) ?? { module: p.module, count: 0, purposes: [] };
    c.count++;
    if (!c.purposes.includes(p.purpose)) c.purposes.push(p.purpose);
    by.set(p.module, c);
  }
  return [...by.values()];
}

/** The LabSpec inputs the planned modules measure: a lab built from the plan reads one of them. */
export function plannedInputKinds(plan: Plan): InputKind[] {
  return [...new Set(plan.parts.flatMap((p) => moduleById(p.module)?.senses ?? []))];
}

/** One line of the conversation, as the client sends it back. */
export const ChatLineSchema = z.object({ role: z.enum(['teacher', 'assistant']), text });
export type ChatLine = z.infer<typeof ChatLineSchema>;

type Schema = Record<string, unknown>;
const obj = (properties: Record<string, Schema>): Schema => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const str: Schema = { type: 'string' };
const num: Schema = { type: 'number' };
const oneOf = (values: readonly string[]): Schema => ({ type: 'string', enum: [...values] });

/** JSON schema of one turn for structured output. Every field is required; "" stands for an absent board, module or stage. */
const PLAN_FIELDS: Record<string, Schema> = {
  reply: str,
  title: str,
  goal: str,
  board: oneOf(['', ...BOARD_IDS]),
  parts: { type: 'array', items: obj({ module: oneOf(MODULE_IDS), purpose: str }) },
  stage: obj({
    module: oneOf(['', ...MODULE_IDS]),
    board: oneOf(['', ...POSE_IDS]),
    motion: oneOf(MOTION_IDS),
    amount: num,
    props: { type: 'array', items: obj({ prop: oneOf(PROP_IDS), size: num, distance: num }) },
  }),
};
export const PLAN_OUTPUT_SCHEMA: Schema = obj(PLAN_FIELDS);

/** The schema when there are textbook experiments to choose from: textbook is one of their ids or "". */
export function planOutputSchema(textbookIds: readonly string[]): Schema {
  return textbookIds.length ? obj({ ...PLAN_FIELDS, textbook: oneOf(['', ...textbookIds]) }) : PLAN_OUTPUT_SCHEMA;
}
