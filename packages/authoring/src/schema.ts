/**
 * JSON Schemas for authoring.
 *
 * `MANIFEST_JSON_SCHEMA` is the canonical ExperimentManifest schema, generated from @together/protocol.
 * `AUTHOR_OUTPUT_SCHEMA` is the shape the model must emit. It is derived from the canonical schema so the
 * two never drift, and reshaped to fit grammar-constrained decoding:
 *   - maps (`z.record`) become arrays of `{key, value}` entries, because a constrained object can only carry
 *     keys listed in advance;
 *   - optional strings and arrays become required, with "" / [] meaning "not set", which keeps the number of
 *     optional parameters small;
 *   - fields the server owns (provenance, status, curriculum links) are left out and filled in afterwards.
 * `fromWire` turns a model response back into the canonical manifest shape, walking the same schema.
 */
import { ExperimentManifest } from '@together/protocol';
import { zodToJsonSchema } from 'zod-to-json-schema';

export type JsonSchema = {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  items?: JsonSchema | JsonSchema[];
  anyOf?: JsonSchema[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  description?: string;
  pattern?: string;
  format?: string;
  minItems?: number;
  [k: string]: unknown;
};

/** Canonical manifest schema (inlined, no $refs). */
export const MANIFEST_JSON_SCHEMA: JsonSchema = (() => {
  const s = zodToJsonSchema(ExperimentManifest, { $refStrategy: 'none', target: 'jsonSchema7' }) as JsonSchema;
  delete s.$schema;
  return s;
})();

/** Manifest fields the server fills in; the model never writes them. */
const SERVER_OWNED: ReadonlyArray<readonly string[]> = [['provenance'], ['status'], ['learning', 'curriculum']];


const SUPPORTED_FORMATS = new Set(['date-time', 'time', 'date', 'duration', 'email', 'hostname', 'uri', 'ipv4', 'ipv6', 'uuid']);

const isRecord = (s: JsonSchema): boolean =>
  s.type === 'object' && typeof s.additionalProperties === 'object' && s.additionalProperties !== null && !s.properties;

const isUnknown = (s: JsonSchema): boolean => s.type === undefined && !s.anyOf && s.enum === undefined && s.const === undefined;

/** A value of unknown type (operator params): the scalar and list shapes operator params use. */
const PARAM_VALUE: JsonSchema = {
  anyOf: [
    { type: 'number' },
    { type: 'string' },
    { type: 'boolean' },
    { type: 'array', items: { type: 'number' } },
    { type: 'array', items: { type: 'string' } },
  ],
};

function describe(s: JsonSchema, extra?: string): string | undefined {
  const parts = [s.description, s.pattern ? `Must match /${s.pattern}/.` : undefined, extra].filter(Boolean);
  return parts.length ? parts.join(' ') : undefined;
}

function withDescription(out: JsonSchema, description: string | undefined): JsonSchema {
  if (description) out.description = description;
  return out;
}

/** Optional in the canonical schema with no default: "" or [] stands for "not set" in the wire form. */
function emptyMeansUnset(s: JsonSchema): boolean {
  return (s.type === 'string' && s.enum === undefined && s.const === undefined) || s.type === 'array';
}

/** Property every branch pins with a `const` (a discriminated union's tag), if any. */
function discriminatorOf(branches: JsonSchema[]): string | undefined {
  const first = branches[0]?.properties ?? {};
  return Object.keys(first).find((k) => branches.every((b) => b.properties?.[k]?.const !== undefined));
}

/**
 * A discriminated union becomes one flat object: the tag plus every branch's fields, where fields that do not
 * belong to the chosen tag are left empty. `fromWire` keeps only the chosen branch's fields.
 */
function mergeUnion(s: JsonSchema, tag: string, enumMax: number): JsonSchema {
  const branches = s.anyOf!;
  const properties: Record<string, JsonSchema> = {};
  const owners: string[] = [];
  for (const b of branches) {
    const kind = String(b.properties![tag]!.const);
    const own = Object.keys(b.properties ?? {}).filter((k) => k !== tag);
    owners.push(`"${kind}": ${own.length ? own.join(', ') : 'no other fields'}`);
    for (const k of own) properties[k] ??= { ...b.properties![k]! };
  }
  const merged: JsonSchema = {
    type: 'object',
    properties: { [tag]: { type: 'string', enum: branches.map((b) => b.properties![tag]!.const) }, ...properties },
    required: [tag],
    description: describe(s, `Set "${tag}", then fill only that kind's fields (${owners.join('; ')}); leave the others empty.`),
  };
  return toWire(merged, enumMax);
}

/** `enumMax`: enums longer than this are sent as described strings rather than grammar alternatives. */
function toWire(s: JsonSchema, enumMax: number): JsonSchema {
  if (s.anyOf) {
    const tag = discriminatorOf(s.anyOf);
    if (tag) return mergeUnion(s, tag, enumMax);
    return withDescription({ anyOf: s.anyOf.map((b) => toWire(b, enumMax)) }, describe(s));
  }
  if (isUnknown(s)) return withDescription(structuredClone(PARAM_VALUE), describe(s));
  if (isRecord(s)) {
    return withDescription(
      {
        type: 'array',
        items: {
          type: 'object',
          properties: { key: { type: 'string' }, value: toWire(s.additionalProperties as JsonSchema, enumMax) },
          required: ['key', 'value'],
          additionalProperties: false,
        },
      },
      describe(s, 'A map written as a list of {key, value} entries with unique keys.'),
    );
  }
  if (s.type === 'object') {
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    const canonicalRequired = new Set(s.required ?? []);
    for (const [key, child] of Object.entries(s.properties ?? {})) {
      const optional = !canonicalRequired.has(key);
      const wired = toWire(child, enumMax);
      if (optional && child.default === undefined && emptyMeansUnset(child)) {
        wired.description = [wired.description, child.type === 'array' ? 'Use [] when not applicable.' : 'Use "" when not applicable.']
          .filter(Boolean)
          .join(' ');
      }
      properties[key] = wired;
      if (!optional || child.default !== undefined || emptyMeansUnset(child)) required.push(key);
    }
    return withDescription({ type: 'object', properties, required, additionalProperties: false }, describe(s));
  }
  if (s.type === 'array') {
    const out: JsonSchema = { type: 'array' };
    if (s.items && !Array.isArray(s.items)) out.items = toWire(s.items, enumMax);
    if (s.minItems === 0 || s.minItems === 1) out.minItems = s.minItems;
    return withDescription(out, describe(s));
  }
  const out: JsonSchema = {};
  if (s.const !== undefined) out.const = s.const;
  else if (s.enum !== undefined && s.enum.length <= enumMax) out.enum = s.enum;
  else out.type = s.type ?? 'string';
  // Long enums are written as plain strings (the compiler's parser still enforces them): keeps the grammar small.
  const enumNote = s.enum !== undefined && s.enum.length > enumMax ? `One of: ${s.enum.join(', ')}.` : undefined;
  if (s.type === 'string' && s.format && SUPPORTED_FORMATS.has(s.format)) out.format = s.format;
  return withDescription(out, describe(s, enumNote));
}

function withoutServerOwned(schema: JsonSchema): JsonSchema {
  const copy = structuredClone(schema);
  for (const path of SERVER_OWNED) {
    let node: JsonSchema | undefined = copy;
    for (const key of path.slice(0, -1)) node = node?.properties?.[key];
    const last = path[path.length - 1]!;
    if (node?.properties) delete node.properties[last];
    if (node?.required) node.required = node.required.filter((k) => k !== last);
  }
  return copy;
}

/**
 * Manifest sections the model writes as JSON text instead of grammar-constrained objects. The full manifest
 * compiles to a grammar larger than the API accepts, so the sections where a schema slip matters most for
 * observability (apparatus, variables, analysis) stay constrained and the rest are encoded. The parser checks
 * every section either way.
 */
export const ENCODED_SECTIONS = ['learning', 'acquisition', 'models', 'visualization', 'learner', 'safety'] as const;

/** Canonical JSON Schema of each encoded section, for the system prompt. */
export const ENCODED_SECTION_SCHEMAS: Record<string, JsonSchema> = (() => {
  const canonical = withoutServerOwned(MANIFEST_JSON_SCHEMA);
  return Object.fromEntries(ENCODED_SECTIONS.map((k) => [k, canonical.properties![k]!]));
})();

export interface OutputSchemaOptions {
  /** Enums longer than this are sent as described strings rather than grammar alternatives. */
  enumMax?: number;
  encoded?: readonly string[];
}

/** Build the structured output the model must produce: a manifest draft, a short rationale and open questions. */
export function buildAuthorOutputSchema({ enumMax = 6, encoded = ENCODED_SECTIONS }: OutputSchemaOptions = {}): JsonSchema {
  const canonical = withoutServerOwned(MANIFEST_JSON_SCHEMA);
  for (const key of encoded) {
    canonical.properties![key] = {
      type: 'string',
      description: `The "${key}" section as JSON text, following its canonical schema in the instructions.`,
    };
    if (!canonical.required!.includes(key)) canonical.required!.push(key);
  }
  return {
    type: 'object',
    properties: {
      manifest: toWire(canonical, enumMax),
      rationale: { type: 'string', description: 'Two to five sentences for the teacher: what the design measures and why.' },
      questions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Open questions for the teacher, including any part of the request the station cannot observe.',
      },
    },
    required: ['manifest', 'rationale', 'questions'],
    additionalProperties: false,
  };
}

export const AUTHOR_OUTPUT_SCHEMA: JsonSchema = buildAuthorOutputSchema();

function pickBranch(branches: JsonSchema[], data: unknown): JsonSchema | undefined {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return undefined;
  const obj = data as Record<string, unknown>;
  return (
    branches.find((b) =>
      Object.entries(b.properties ?? {}).every(([k, p]) => p.const === undefined || obj[k] === p.const),
    ) ?? branches.find((b) => b.type === 'object')
  );
}

/** Convert wire-form data back to the canonical shape described by `schema` (a canonical JSON Schema node). */
export function fromWire(data: unknown, schema: JsonSchema = MANIFEST_JSON_SCHEMA): unknown {
  if (typeof data === 'string' && (schema.type === 'object' || schema.type === 'array')) {
    // An encoded section: JSON text in canonical form.
    try {
      data = JSON.parse(data);
    } catch {
      return data;
    }
  }
  if (schema.anyOf) {
    const branch = pickBranch(schema.anyOf, data);
    return branch ? fromWire(data, branch) : data;
  }
  if (isRecord(schema)) {
    if (!Array.isArray(data)) return data;
    const out: Record<string, unknown> = {};
    for (const entry of data) {
      if (entry && typeof entry === 'object' && typeof (entry as { key?: unknown }).key === 'string') {
        const { key, value } = entry as { key: string; value: unknown };
        out[key] = fromWire(value, schema.additionalProperties as JsonSchema);
      }
    }
    return out;
  }
  if (schema.type === 'object' && schema.properties) {
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return data;
    const obj = data as Record<string, unknown>;
    const required = new Set(schema.required ?? []);
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(schema.properties)) {
      if (!(key in obj)) continue;
      const value = fromWire(obj[key], child);
      const unsettable = !required.has(key) && child.default === undefined;
      if (unsettable && (value === '' || value === null || (Array.isArray(value) && value.length === 0))) continue;
      out[key] = value;
    }
    return out;
  }
  if (schema.type === 'array' && Array.isArray(data) && schema.items && !Array.isArray(schema.items)) {
    const items = schema.items;
    return data.map((d) => fromWire(d, items));
  }
  return data;
}

/** Convert a canonical manifest into wire form (used to show the model a base manifest in its own format). */
export function toWireData(data: unknown, schema: JsonSchema = MANIFEST_JSON_SCHEMA): unknown {
  if (schema.anyOf) {
    const branch = pickBranch(schema.anyOf, data);
    return branch ? toWireData(data, branch) : data;
  }
  if (isRecord(schema)) {
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return data;
    return Object.entries(data as Record<string, unknown>).map(([key, value]) => ({
      key,
      value: toWireData(value, schema.additionalProperties as JsonSchema),
    }));
  }
  if (schema.type === 'object' && schema.properties) {
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return data;
    const obj = data as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(schema.properties)) {
      if (key in obj) out[key] = toWireData(obj[key], child);
    }
    return out;
  }
  if (schema.type === 'array' && Array.isArray(data) && schema.items && !Array.isArray(schema.items)) {
    const items = schema.items;
    return data.map((d) => toWireData(d, items));
  }
  return data;
}

/** Count optional and union-typed parameters across a schema (grammar compilation limits: 24 and 16). */
export function schemaComplexity(schema: JsonSchema): { optional: number; unions: number } {
  let optional = 0;
  let unions = 0;
  const walk = (s: JsonSchema): void => {
    if (s.anyOf || Array.isArray(s.type)) unions++;
    s.anyOf?.forEach(walk);
    if (s.properties) {
      const req = new Set(s.required ?? []);
      for (const [k, child] of Object.entries(s.properties)) {
        if (!req.has(k)) optional++;
        walk(child);
      }
    }
    if (s.items && !Array.isArray(s.items)) walk(s.items);
  };
  walk(schema);
  return { optional, unions };
}
