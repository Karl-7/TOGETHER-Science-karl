import { ModuleDescriptor, type ChannelCapability } from '@together/protocol';
import { tryParseUnit, unitMatchesKind, kindDimension, formatDimension, dimensionOf } from '@together/units';
import { verdictOf } from './stats';
import type { ConformanceCheck, DescriptorReport } from './types';

/** `<namespace>.<name>`, lower snake case on both sides, e.g. "tof.min_distance". */
export const CHANNEL_ID_RE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
export const INSTANCE_PLACEHOLDER = '<instance>';

/** Known measurement pitfalls a teacher must be told about. Each applies to matching channels and is
 * satisfied by a caution that mentions it (or, for microphones, by requiring calibration). */
interface Pitfall {
  id: string;
  title: string;
  applies(ch: ChannelCapability, moduleId: string): boolean;
  satisfiedBy(ch: ChannelCapability): boolean;
  hint: string;
}

const text = (ch: ChannelCapability) => `${ch.id} ${ch.label} ${ch.quantity.semantics ?? ''}`;
const cautions = (ch: ChannelCapability) => ch.cautions.join(' ');

export const PITFALLS: Pitfall[] = [
  {
    id: 'die-temperature',
    title: 'Die temperature is not air temperature',
    applies: (ch) => ch.quantity.kind === 'temperature' && /\bdie\b|_die_|\bchip\b|internal/i.test(text(ch)),
    satisfiedBy: (ch) => /\bdie\b|\bchip\b|not (the )?(room|air|ambient)|warm/i.test(cautions(ch)),
    hint: 'Add a caution that this is the chip temperature, warmed by the chip and board, not room temperature.',
  },
  {
    id: 'accel-gravity',
    title: 'Acceleration includes gravity',
    applies: (ch) => ch.quantity.kind === 'acceleration' || ch.quantity.kind === 'acceleration-g',
    satisfiedBy: (ch) => /gravity|\b1\s*g\b/i.test(cautions(ch)),
    hint: 'Add a caution that the reading includes gravity (about 1 g at rest), not motion alone.',
  },
  {
    id: 'uncalibrated-mic',
    title: 'Microphone level is uncalibrated',
    applies: (ch, moduleId) => /mic|microphone|audio|sound/i.test(`${moduleId} ${ch.id}`),
    satisfiedBy: (ch) => ch.calibrationRequired || /uncalibrated|not calibrated|calibrat|not dB ?SPL/i.test(cautions(ch)),
    hint: 'Add a caution that the level is uncalibrated (not dB SPL), or mark the channel calibrationRequired.',
  },
];

function check(id: string, title: string, status: ConformanceCheck['status'], message: string, extra: Partial<ConformanceCheck> = {}): ConformanceCheck {
  return { id, title, status, evidence: 'documented', message, ...extra };
}

function patternFor(p: string): RegExp {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('^' + esc(p).replace(esc(INSTANCE_PLACEHOLDER), '[A-Za-z0-9_]+?') + '$');
}

/** Static checks of a module description: schema, ids, units, ranges, event keys, pitfall cautions. */
export function checkDescriptor(input: unknown): DescriptorReport {
  const parsed = ModuleDescriptor.safeParse(input);
  const rawId = input && typeof input === 'object' ? (input as { id?: unknown }).id : undefined;
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    const checks = [check('descriptor.schema', 'Schema', 'fail', `Not a valid module description: ${issues.slice(0, 5).join('; ')}${issues.length > 5 ? ` (+${issues.length - 5} more)` : ''}.`, { details: { issues } })];
    return { moduleId: typeof rawId === 'string' ? rawId : undefined, schemaValid: false, checks, verdict: 'fail' };
  }
  const desc = parsed.data;
  const checks: ConformanceCheck[] = [check('descriptor.schema', 'Schema', 'pass', `Valid module description with ${desc.channels.length} channel${desc.channels.length === 1 ? '' : 's'}.`)];

  // Channel ids: unique and namespaced.
  const seen = new Map<string, number>();
  for (const ch of desc.channels) seen.set(ch.id, (seen.get(ch.id) ?? 0) + 1);
  const dupes = [...seen].filter(([, n]) => n > 1).map(([id]) => id);
  const unspaced = desc.channels.map((c) => c.id).filter((id) => !CHANNEL_ID_RE.test(id));
  const namespaces = [...new Set(desc.channels.map((c) => c.id.split('.')[0]))];
  checks.push(
    dupes.length || unspaced.length
      ? check('descriptor.channel-ids', 'Channel ids', 'fail', [dupes.length ? `Duplicate channel ids: ${dupes.join(', ')}.` : '', unspaced.length ? `Not namespaced as <namespace>.<name> (lower snake case): ${unspaced.join(', ')}.` : ''].filter(Boolean).join(' '), { details: { duplicates: dupes, unnamespaced: unspaced } })
      : check('descriptor.channel-ids', 'Channel ids', 'pass', desc.channels.length ? `Unique and namespaced (${namespaces.join(', ')}).` : 'Module declares no channels (output-only).'),
  );

  for (const ch of desc.channels) {
    // Units parse and match the quantity kind.
    const { unit, kind } = ch.quantity;
    const parsedUnit = tryParseUnit(unit);
    if (!parsedUnit.ok) {
      checks.push(check(`descriptor.unit.${ch.id}`, 'Unit', 'fail', `Unit "${unit}" does not parse: ${parsedUnit.error.message}`, { channelId: ch.id }));
    } else if (!unitMatchesKind(unit, kind)) {
      const expected = kindDimension(kind);
      checks.push(check(`descriptor.unit.${ch.id}`, 'Unit', 'fail', `Unit "${unit}" (${formatDimension(dimensionOf(unit))}) does not fit quantity kind "${kind}"${expected ? ` (${formatDimension(expected)})` : ''}.`, { channelId: ch.id }));
    } else if (kindDimension(kind) === null) {
      checks.push(check(`descriptor.unit.${ch.id}`, 'Unit', 'warn', `Unit "${unit}" parses, but kind "other" cannot be checked against it.`, { channelId: ch.id }));
    } else {
      checks.push(check(`descriptor.unit.${ch.id}`, 'Unit', 'pass', `"${unit}" fits ${kind}.`, { channelId: ch.id }));
    }

    // Ranges, resolution, rate and shape are physically sane.
    const problems: string[] = [];
    const warnings: string[] = [];
    if (ch.range) {
      const [lo, hi] = ch.range;
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(lo < hi)) problems.push(`range [${lo}, ${hi}] must be finite with min < max`);
      else if (ch.resolution !== undefined && !(ch.resolution > 0 && ch.resolution <= hi - lo)) problems.push(`resolution ${ch.resolution} must be > 0 and no larger than the range`);
    } else if (ch.shape !== 'event') {
      warnings.push('no declared range, so out-of-range readings cannot be flagged');
    }
    if (ch.resolution !== undefined && !ch.range && !(ch.resolution > 0)) problems.push(`resolution ${ch.resolution} must be > 0`);
    if (ch.rateHz !== undefined && !(Number.isFinite(ch.rateHz) && ch.rateHz > 0)) problems.push(`rateHz ${ch.rateHz} must be a positive number`);
    if (ch.shape === 'grid' && !ch.gridShape) problems.push('grid channel without gridShape');
    if (ch.shape !== 'grid' && ch.gridShape) problems.push(`gridShape on a ${ch.shape} channel`);
    if (ch.gridShape && ch.gridShape.some((n) => n < 1)) problems.push(`gridShape ${ch.gridShape.join('x')} must be positive`);
    checks.push(
      problems.length
        ? check(`descriptor.ranges.${ch.id}`, 'Range and rate', 'fail', `${problems.join('; ')}.`, { channelId: ch.id })
        : warnings.length
          ? check(`descriptor.ranges.${ch.id}`, 'Range and rate', 'warn', `${warnings.join('; ')}.`, { channelId: ch.id })
          : check(`descriptor.ranges.${ch.id}`, 'Range and rate', 'pass', ch.range ? `Range [${ch.range[0]}, ${ch.range[1]}] ${unit}${ch.rateHz ? `, ${ch.rateHz} Hz` : ''}.` : 'Event channel.', { channelId: ch.id }),
    );
  }

  // Event keys point at declared channels; every channel can be fed from the wire.
  const ids = new Set(desc.channels.map((c) => c.id));
  const entries = Object.entries(desc.eventKeys);
  const orphanKeys = entries.filter(([id]) => !ids.has(id)).map(([id]) => id);
  const byPattern = new Map<string, string[]>();
  for (const [id, p] of entries) byPattern.set(p, [...(byPattern.get(p) ?? []), id]);
  const sharedPatterns = [...byPattern].filter(([, v]) => v.length > 1).map(([p, v]) => `${p} -> ${v.join(', ')}`);
  const overlapping: string[] = [];
  for (const [a, pa] of entries) for (const [b, pb] of entries) if (a < b && pa !== pb && (patternFor(pa).test(pb.replace(INSTANCE_PLACEHOLDER, 'x')) || patternFor(pb).test(pa.replace(INSTANCE_PLACEHOLDER, 'x')))) overlapping.push(`${pa} / ${pb}`);
  const noPlaceholder = entries.filter(([, p]) => !p.includes(INSTANCE_PLACEHOLDER)).map(([id]) => id);
  const unfed = desc.channels.filter((c) => !(c.id in desc.eventKeys)).map((c) => c.id);
  if (orphanKeys.length || sharedPatterns.length) {
    checks.push(check('descriptor.event-keys', 'Event keys', 'fail', [orphanKeys.length ? `eventKeys name undeclared channels: ${orphanKeys.join(', ')}.` : '', sharedPatterns.length ? `One key pattern feeds several channels: ${sharedPatterns.join('; ')}.` : ''].filter(Boolean).join(' '), { details: { orphanKeys, sharedPatterns } }));
  } else if (overlapping.length || noPlaceholder.length || unfed.length) {
    checks.push(check('descriptor.event-keys', 'Event keys', 'warn', [unfed.length ? `No event key, so not readable from the wire with this description: ${unfed.join(', ')}.` : '', noPlaceholder.length ? `Patterns without ${INSTANCE_PLACEHOLDER} only match one module instance: ${noPlaceholder.join(', ')}.` : '', overlapping.length ? `Patterns can match the same key: ${overlapping.join('; ')}.` : ''].filter(Boolean).join(' '), { details: { unfed, noPlaceholder, overlapping } }));
  } else {
    checks.push(check('descriptor.event-keys', 'Event keys', 'pass', entries.length ? `${entries.length} key pattern${entries.length === 1 ? '' : 's'}, all pointing at declared channels.` : 'No channels to feed.'));
  }

  // Known pitfalls carry a caution.
  for (const pit of PITFALLS) {
    for (const ch of desc.channels) {
      if (!pit.applies(ch, desc.id)) continue;
      const ok = pit.satisfiedBy(ch);
      checks.push(check(`descriptor.caution.${pit.id}.${ch.id}`, pit.title, ok ? 'pass' : 'fail', ok ? 'Caution present.' : pit.hint, { channelId: ch.id }));
    }
  }

  // A module marked tested should carry at least one measured channel.
  if (desc.status === 'tested' && desc.channels.length && !desc.channels.some((c) => c.evidence === 'measured-on-configuration')) {
    checks.push(check('descriptor.status', 'Status', 'warn', 'Marked "tested", but no channel carries measured-on-configuration evidence.'));
  }

  return { moduleId: desc.id, schemaValid: true, checks, verdict: verdictOf(checks) };
}
