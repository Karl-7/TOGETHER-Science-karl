/**
 * parseManifest: YAML text or a plain object -> validated ExperimentManifest + diagnostics.
 * Never throws on user input.
 */
import { ExperimentManifest, type CompilerDiagnostic } from '@together/protocol';
import { parse as parseYaml, YAMLParseError } from 'yaml';
import type { ZodIssue } from 'zod';

export const MAX_MANIFEST_BYTES = 512 * 1024;

export interface ParseResult {
  manifest?: ExperimentManifest;
  diagnostics: CompilerDiagnostic[];
}

/** JSON pointer from path segments (RFC 6901 escaping). */
export function pointer(path: readonly (string | number)[]): string {
  return path.map((p) => '/' + String(p).replace(/~/g, '~0').replace(/\//g, '~1')).join('');
}

const diag = (severity: CompilerDiagnostic['severity'], code: string, path: string, message: string): CompilerDiagnostic => ({
  severity, code, path, message, remedies: [],
});

function describeIssue(issue: ZodIssue, input: unknown): string {
  const field = issue.path.length ? `"${issue.path[issue.path.length - 1]}"` : 'The manifest';
  switch (issue.code) {
    case 'invalid_type':
      if (issue.received === 'undefined') return `${field} is required but missing.`;
      return `${field} should be ${article(issue.expected)}, not ${article(issue.received)}.`;
    case 'invalid_literal':
      return `${field} must be ${JSON.stringify(issue.expected)}.`;
    case 'invalid_enum_value':
      return `${field} must be one of: ${issue.options.join(', ')} (got ${JSON.stringify(issue.received)}).`;
    case 'invalid_union_discriminator':
      return `${field} must be one of: ${issue.options.map(String).join(', ')}.`;
    case 'invalid_string':
      if (issue.validation === 'regex') return `${field} has an invalid format (${JSON.stringify(valueAt(input, issue.path))}). ${regexHint(issue.path)}`;
      return `${field} is not a valid ${String(issue.validation)}.`;
    case 'too_small':
      return issue.type === 'array' ? `${field} needs at least ${issue.minimum} item${issue.minimum === 1 ? '' : 's'}.` : `${field} is too small (minimum ${issue.minimum}).`;
    case 'too_big':
      return `${field} is too large (maximum ${issue.maximum}).`;
    default:
      return `${field}: ${issue.message}`;
  }
}

function regexHint(path: (string | number)[]): string {
  const last = path[path.length - 1];
  if (last === 'version') return 'Use three numbers like 0.1.0.';
  if (last === 'id' && path.length === 1) return 'Use lowercase family.name, e.g. mechanics.pendulum-period.';
  if (last === 'id') return 'Use lowercase letters, digits and _, starting with a letter.';
  return '';
}

const article = (t: string) => (/^[aeiou]/.test(t) ? `an ${t}` : `a ${t}`);

function valueAt(input: unknown, path: (string | number)[]): unknown {
  let cur: unknown = input;
  for (const p of path) {
    if (cur && typeof cur === 'object' && Object.prototype.hasOwnProperty.call(cur, p)) cur = (cur as Record<string | number, unknown>)[p];
    else return undefined;
  }
  return cur;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Keys present in the input but dropped by the schema (usually typos such as "requries"). */
function unknownKeys(input: unknown, parsed: unknown, path: (string | number)[], out: CompilerDiagnostic[]): void {
  if (Array.isArray(input) && Array.isArray(parsed)) {
    input.forEach((v, i) => unknownKeys(v, parsed[i], [...path, i], out));
    return;
  }
  if (!isPlainObject(input) || !isPlainObject(parsed)) return;
  for (const k of Object.keys(input)) {
    if (!Object.prototype.hasOwnProperty.call(parsed, k)) {
      out.push(diag('warning', 'UNKNOWN_FIELD', pointer([...path, k]), `"${k}" is not a manifest field and will be ignored. Check the spelling.`));
    } else unknownKeys(input[k], parsed[k], [...path, k], out);
  }
}

export function parseManifest(input: string | object): ParseResult {
  const diagnostics: CompilerDiagnostic[] = [];
  let data: unknown = input;
  try {
    if (typeof input === 'string') {
      if (input.length > MAX_MANIFEST_BYTES) {
        return { diagnostics: [diag('error', 'MANIFEST_TOO_LARGE', '', `The manifest is larger than ${MAX_MANIFEST_BYTES / 1024} KB.`)] };
      }
      try {
        data = parseYaml(input, { maxAliasCount: 50, prettyErrors: true });
      } catch (e) {
        const where = e instanceof YAMLParseError && e.linePos ? ` (line ${e.linePos[0].line}, column ${e.linePos[0].col})` : '';
        const first = e instanceof Error ? e.message.split('\n')[0] : 'unreadable text';
        return { diagnostics: [diag('error', 'YAML_SYNTAX', '', `The YAML could not be read${where}: ${first}`)] };
      }
    }
    if (!isPlainObject(data)) {
      return { diagnostics: [diag('error', 'SCHEMA_INVALID', '', 'The manifest must be a mapping of fields (schema, id, title, ...).')] };
    }
    const r = ExperimentManifest.safeParse(data);
    if (!r.success) {
      for (const issue of r.error.issues) diagnostics.push(diag('error', 'SCHEMA_INVALID', pointer(issue.path), describeIssue(issue, data)));
      return { diagnostics };
    }
    unknownKeys(data, r.data, [], diagnostics);
    return { manifest: r.data, diagnostics };
  } catch (e) {
    return { diagnostics: [diag('error', 'SCHEMA_INVALID', '', `The manifest could not be checked: ${e instanceof Error ? e.message : String(e)}`)] };
  }
}
