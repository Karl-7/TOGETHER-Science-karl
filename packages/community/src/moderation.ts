/**
 * Content checks for what people publish: control and direction characters stripped from every string, caps on
 * the title and description, and a denylist. The denylist is the COMMUNITY_DENYLIST setting (comma separated
 * words or phrases, matched as whole words, case and accents ignored) plus an optional filter function.
 */
import { cleanText, validateLabSpec, type LabSpec } from '@together/labspec';

export const TITLE_MAX = 80;
export const SUMMARY_MAX = 220;
export const AUTHOR_MAX = 40;
export const REASON_MAX = 200;

/** Return true (or a reason) to refuse a text. Gets the published text joined into one string. */
export type ContentFilter = (text: string) => boolean | string;

// C0 controls except tab and newline, DEL, C1 controls, zero-width and direction marks, bidi overrides.
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

export function stripControl(s: string): string {
  return s.replace(CONTROL, '');
}

function stripDeep<T>(v: T): T {
  if (typeof v === 'string') return stripControl(v) as T;
  if (Array.isArray(v)) return v.map(stripDeep) as T;
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = stripDeep(x);
    return out as T;
  }
  return v;
}

export function cleanAuthor(v: unknown): string {
  if (typeof v !== 'string') return '';
  return stripControl(v).replace(/[\r\n\t<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, AUTHOR_MAX);
}

export function cleanReason(v: unknown): string {
  if (typeof v !== 'string') return '';
  return stripControl(v).replace(/\s+/g, ' ').trim().slice(0, REASON_MAX);
}

/** The spec with every string stripped of control characters and the title and description capped. */
export function cleanSpec(spec: LabSpec): LabSpec | null {
  const s = stripDeep(spec);
  const title = cleanText(s.title, TITLE_MAX);
  const summary = cleanText(s.summary, SUMMARY_MAX);
  const checked = validateLabSpec({ ...s, title, summary });
  return checked.ok ? checked.spec : null;
}

/** All the words a person reads in a lab, for the denylist. */
export function publicText(spec: LabSpec, author: string): string {
  const parts: string[] = [spec.title, spec.summary, spec.why, author, spec.input.label, spec.input.unit];
  for (const c of spec.controls) parts.push(c.label, c.unit ?? '');
  for (const v of spec.variables) parts.push(v.label ?? '', v.unit ?? '');
  for (const r of spec.readouts) parts.push(r.label, r.unit ?? '');
  for (const f of spec.facts) parts.push(f.text);
  parts.push(spec.board?.screen?.title ?? '', spec.board?.vessel?.label ?? '');
  for (const o of spec.scene.objects) {
    const label = (o as { label?: unknown }).label;
    const text = (o as { text?: unknown }).text;
    if (typeof label === 'string') parts.push(label);
    if (typeof text === 'string') parts.push(text);
  }
  return parts.filter(Boolean).join('\n');
}

const fold = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function parseDenylist(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((t) => fold(t).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** The first denylisted term found in the text, matched as a whole word or phrase. */
export function deniedTerm(text: string, terms: string[]): string | null {
  if (terms.length === 0) return null;
  const t = fold(text).replace(/\s+/g, ' ');
  for (const term of terms) {
    if (new RegExp(`(^|[^\\p{L}\\p{N}])${escape(term)}($|[^\\p{L}\\p{N}])`, 'u').test(t)) return term;
  }
  return null;
}

/** True when the text may be published. */
export function textAllowed(text: string, terms: string[], filter?: ContentFilter): boolean {
  if (deniedTerm(text, terms)) return false;
  if (filter) {
    try {
      const r = filter(text);
      if (r === true || (typeof r === 'string' && r !== '')) return false;
    } catch {
      return false;
    }
  }
  return true;
}
