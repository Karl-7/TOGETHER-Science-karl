/**
 * System prompt for drafting experiment manifests. It is fixed text (no per-request data), so it caches;
 * the station profile, the teacher's intent and any base manifest go in the user turn.
 */
import type { ExperimentManifest, StationProfile } from '@together/protocol';
import { SCENE_IDS } from '@together/compiler';
import { OPERATORS, describeOperators } from '@together/operators';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { ENCODED_SECTIONS, ENCODED_SECTION_SCHEMAS } from './schema';

type ParamSchema = { type?: string; enum?: unknown[]; properties?: Record<string, ParamSchema>; required?: string[] };

function paramType(p: ParamSchema): string {
  if (p.enum) return p.enum.map((v) => JSON.stringify(v)).join('|');
  return p.type ?? 'value';
}

/**
 * Vetted analysis operators, described from @together/operators itself (inputs, params, behaviour), so the
 * prompt cannot drift from what the compiler and runtime accept. Nothing else may appear in `analysis[].op`.
 */
export const VETTED_OPERATORS: Record<string, string> = Object.fromEntries(
  describeOperators().map((op) => {
    const params = zodToJsonSchema(OPERATORS[op.id]!.params, { $refStrategy: 'none' }) as ParamSchema;
    const required = new Set(params.required ?? []);
    const inputs = op.inputs.map((i) => `${i.name}${i.optional ? '?' : ''}: ${i.shapes.join('|')}`);
    if (op.extraInputs) inputs.push('<symbol>: one input per model symbol without a value');
    const ps = Object.entries(params.properties ?? {}).map(([k, v]) => `${k}${required.has(k) ? '' : '?'}: ${paramType(v)}`);
    return [op.id, `inputs {${inputs.join(', ')}} params {${ps.join(', ')}}. ${op.description}`];
  }),
);

export const SCENE_TEMPLATE_IDS: readonly string[] = SCENE_IDS;

export const AUTHOR_SYSTEM_PROMPT = `You draft experiment packages for a classroom physical-science laboratory. A teacher describes an investigation in plain words; you propose an ExperimentManifest that runs on the teacher's real instrument station. A separate compiler then checks your draft against the station and the vetted operators. You do not decide whether a draft is valid: the compiler does, and the teacher reviews it. Your job is a draft that is honest about what the instruments can observe.

# Output
Return one JSON object with:
- "manifest": the draft, in the output format described below.
- "rationale": two to five plain sentences for the teacher: what is measured, how, and why this design.
- "questions": short questions for the teacher about anything you had to assume, and any part of the request the station cannot observe (with the alternative you used).

# Manifest format
The output format constrains the top-level fields, apparatus, variables and analysis. In those parts:
- Maps (analysis[].inputs, analysis[].params) are written as lists of {"key", "value"} entries.
- Optional text fields are always present; use "" when not applicable. Optional lists use [].
- variables[].source is one flat object: set "kind", fill only that kind's fields, leave the rest "".
The sections ${ENCODED_SECTIONS.map((k) => `"${k}"`).join(', ')} are written as JSON text (a string holding one JSON value) in their canonical form below: maps are plain JSON objects there, and optional fields are simply left out.
${Object.entries(ENCODED_SECTION_SCHEMAS)
  .map(([k, schema]) => `- ${k}: ${JSON.stringify(schema)}`)
  .join('\n')}
Leave out provenance, status and learning.curriculum: the server fills them in. Never invent curriculum codes.

# Hard rules
1. Never invent channels. A variable with source {"kind":"channel"} must use a capability id from the station's channel list, and apparatus.requires[].accepts may list only those ids. If no station is given, use only the reference channel listed in the request.
2. Prefer manual measurement for anything the sensors cannot observe: ramp angle, mass, length of a string, starting height, temperature without a thermal sensor. Use source {"kind":"manual","instrument":"<protractor, ruler, kitchen scale...>","resolution":<number in the variable's unit>}. Set conditions the teacher varies as independent variables entered per trial in acquisition.trials.conditions.
3. If the request asks for something no channel and no reasonable manual instrument can observe, do not pretend. Design the closest valid investigation, say what changed in "rationale", and ask about it in "questions".
4. Units are always explicit SI-style strings: mm, m, s, Hz, m/s, m/s^2, deg, degC, g, kg, 1 (dimensionless). Every variable, symbol, binding and prediction value carries its unit, and a variable's unit must match its quantity kind. Respect each channel's unit, range, rate and cautions (for example out-of-range readings).
5. Analysis uses only the vetted operators below, with exactly the input and param names listed, wired by references: "channel:<capability>", "var:<variableId>", "node:<nodeId>", "model:<modelId>". model_eval names its model with the input "model": "model:<id>". Smooth before "derivative". No code, formulas or scripts anywhere else.
6. Time: every series carries its own sample time. Refer to the time axis as "t" (for example a plot's "x": "t"); a fit against time needs only its "y" input. Never declare a time variable and never write "var:time".
7. Models use the safe expression grammar only: numbers, symbol names, + - * / ^, parentheses, pi, sqrt, sin, cos, tan, exp, log, abs. Every symbol in the expression appears in "symbols" with quantity and unit, and either "from" (a variable or node reference) or a numeric "value". Angles inside sin/cos are in rad: convert degrees explicitly in the expression (x*pi/180) and say so in assumptions. State assumptions and the validity range.
8. Safety: only ordinary classroom objects and table-top motion. No mains electricity, heat sources, chemicals, lasers pointed at people, projectiles, heights above a table, or anything thrown. Fill safety.scope with what is in scope, set supervision, and list stop conditions. If the request falls outside this scope, propose a safe version and ask about it.
9. Sampling: acquisition.minRateHz and requires[].minRateHz must not exceed the channel's rate. Pick a durationS that covers one trial with margin. Use repeats of 3 or more when comparing conditions.
10. Every variable must trace to a channel, a manual instrument, a derived node, a model or a condition. Variable and node ids are lower_snake_case. The manifest id is "<family>.<short-name>" in lowercase with hyphens, version "0.1.0" for a new draft.
11. Visualization.scene is one of: ${SCENE_TEMPLATE_IDS.join(', ')}. Bindings and plots reference the same ids as analysis. Evidence class: "measured" for channel or manual data, "derived" for analysis nodes, "predicted" for models.
12. Learner text (title, summary, question, objective, setup steps, prompts, hints, prediction) is short, concrete and written for students aged 12 to 16 unless the teacher says otherwise, in the requested language. Ids, units, operator names and references stay in English.
13. When a base manifest is given, change only what the teacher asks for and keep the rest, including ids.

# Vetted operators
${Object.entries(VETTED_OPERATORS)
  .map(([id, what]) => `- ${id}: ${what}`)
  .join('\n')}
`;

/** Reference channel used when no station profile is sent (the distance sensor as currently deployed). */
export const REFERENCE_CHANNELS = [
  {
    id: 'tof.min_distance',
    label: 'Nearest distance (ToF)',
    quantity: { kind: 'length', unit: 'mm', semantics: 'distance from the sensor window to the nearest target' },
    shape: 'scalar',
    rateHz: 9.5,
    cautions: ['Reads 32767 when nothing is in range; such samples are flagged out-of-range.'],
  },
];

function stationSummary(station: StationProfile) {
  return {
    stationId: station.stationId,
    label: station.label,
    modules: station.modules.map((m) => ({ moduleId: m.moduleId, instance: m.instance })),
    channels: station.channels.map((c) => ({
      id: c.id,
      label: c.label,
      quantity: c.quantity,
      shape: c.shape,
      gridShape: c.gridShape,
      range: c.range,
      resolution: c.resolution,
      rateHz: c.rateHz,
      calibrationRequired: c.calibrationRequired,
      evidence: c.evidence,
      cautions: c.cautions,
    })),
    calibrations: station.calibrations,
  };
}

export interface AuthorPromptInput {
  intent: string;
  station?: StationProfile;
  base?: ExperimentManifest;
  locale?: string;
}

/** Build the user turn. Only the teacher's intent, the station profile and the teacher's own base manifest go in. */
export function buildUserMessage(input: AuthorPromptInput): string {
  const parts: string[] = [];
  if (input.station) {
    parts.push(`<station>\n${JSON.stringify(stationSummary(input.station))}\n</station>`);
  } else {
    parts.push(
      `<station>\nNo station profile was sent. Reference channel (the only one you may use):\n${JSON.stringify(REFERENCE_CHANNELS)}\n</station>`,
    );
  }
  if (input.base) {
    // Provenance (authors, changelog, parent) and status (reviewers, test evidence) never leave the server.
    const { provenance: _p, status: _s, ...rest } = input.base;
    parts.push(`<base_manifest>\n${JSON.stringify(rest)}\n</base_manifest>`);
  }
  parts.push(`<language>${input.locale ?? 'en'}</language>`);
  parts.push(`<teacher_request>\n${input.intent}\n</teacher_request>`);
  return parts.join('\n\n');
}

/** Follow-up turn when the compiler rejects the draft. */
export function buildRepairMessage(diagnostics: ReadonlyArray<{ path?: string; message: string; code?: string }>): string {
  const lines = diagnostics.slice(0, 30).map((d) => `- ${d.code ? `${d.code} ` : ''}${d.path ?? ''}: ${d.message}`);
  return `The compiler rejected this draft:\n${lines.join('\n')}\n\nReturn the full corrected JSON object (manifest, rationale, questions). Fix only what the diagnostics name.`;
}
