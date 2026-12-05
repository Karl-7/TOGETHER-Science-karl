/**
 * A lab plan: what the class does (a flowchart), which Atech modules it needs and on which board. The model writes
 * it; this file checks it. Browser-safe, so the Creator checks what the server sends with the same rules.
 */
import { z } from 'zod';
import { LIMITS, type InputKind } from '@together/labspec';
import { BOARDS, BOARD_IDS, DEFAULT_BOARD, MODULE_IDS, moduleById, type BoardId, type ModuleId } from './atech';

export const PLAN_LIMITS = { nodes: 14, nodeText: 80 } as const;
export const NODE_KINDS = ['start', 'do', 'sense', 'show', 'decide', 'end'] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

/** No board holds more modules than the largest one has ports. */
const MAX_PARTS = Math.max(...BOARDS.map((b) => b.ports.length));

/** "" means absent: the model's structured output writes every field. */
const optional = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === '' || v === null ? undefined : v), t.optional());
const text = z.string().trim().min(1);

const PlanNode = z.object({ id: text, text: text.max(PLAN_LIMITS.nodeText), kind: z.enum(NODE_KINDS) });
const PlanEdge = z.object({ from: text, to: text, label: optional(text.max(PLAN_LIMITS.nodeText)) });
const PlanPart = z.object({ module: z.enum(MODULE_IDS), purpose: text });

export const PlanSchema = z
  .object({
    title: text.max(LIMITS.titleChars),
    goal: text,
    board: optional(z.enum(BOARD_IDS)),
    flow: z.object({ nodes: z.array(PlanNode).max(PLAN_LIMITS.nodes), edges: z.array(PlanEdge) }),
    parts: z.array(PlanPart).max(MAX_PARTS),
  })
  .superRefine((plan, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
    const ids = new Set<string>();
    plan.flow.nodes.forEach((n, i) => {
      if (ids.has(n.id)) issue(['flow', 'nodes', i, 'id'], `duplicate node id "${n.id}"`);
      ids.add(n.id);
    });
    const starts = plan.flow.nodes.filter((n) => n.kind === 'start').length;
    if (starts !== 1) issue(['flow', 'nodes'], `needs exactly one start node, found ${starts}`);
    plan.flow.edges.forEach((e, i) => {
      if (!ids.has(e.from)) issue(['flow', 'edges', i, 'from'], `unknown node "${e.from}"`);
      if (!ids.has(e.to)) issue(['flow', 'edges', i, 'to'], `unknown node "${e.to}"`);
    });
    plan.flow.nodes.forEach((n, i) => {
      const out = plan.flow.edges.filter((e) => e.from === n.id).length;
      if (n.kind === 'decide' && out < 2) issue(['flow', 'nodes', i], `decide node "${n.id}" needs at least two outgoing edges, found ${out}`);
    });
  });

export type Plan = z.infer<typeof PlanSchema>;
export type PlanNode = Plan['flow']['nodes'][number];
export type PlanEdge = Plan['flow']['edges'][number];
export type PlanPart = Plan['parts'][number];

export type PlanCheck = { ok: true; plan: Plan } | { ok: false; errors: string[] };

/** Validate a plan from the model or a client. Errors read `path: message`. */
export function checkPlan(raw: unknown): PlanCheck {
  const r = PlanSchema.safeParse(raw);
  if (r.success) return { ok: true, plan: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || 'plan'}: ${i.message}`) };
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

type Schema = Record<string, unknown>;
const obj = (properties: Record<string, Schema>): Schema => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const str: Schema = { type: 'string' };
const oneOf = (values: readonly string[]): Schema => ({ type: 'string', enum: [...values] });
const list = (items: Schema): Schema => ({ type: 'array', items });

/** JSON schema of the plan for structured output. Every field is required; "" stands for an absent board or label. */
export const PLAN_OUTPUT_SCHEMA: Schema = obj({
  title: str,
  goal: str,
  board: oneOf(['', ...BOARD_IDS]),
  flow: obj({
    nodes: list(obj({ id: str, text: str, kind: oneOf(NODE_KINDS) })),
    edges: list(obj({ from: str, to: str, label: str })),
  }),
  parts: list(obj({ module: oneOf(MODULE_IDS), purpose: str })),
});
