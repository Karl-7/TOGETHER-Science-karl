// Station-aware readiness, marginal unlocks and a small kit planner. Pure functions; used directly
// when @together/planner does not provide an answer.
import type { ExperimentManifest, ModuleDescriptor, Readiness, RequiredCapability } from '@together/protocol';

export type StationKind = 'kit' | 'connected' | 'rehearsal';

export interface Station {
  kind: StationKind;
  /** Described modules present at the station. */
  modules: ModuleDescriptor[];
  /** Apparatus items the teacher has marked as on hand (lower-case). */
  apparatusOnHand: string[];
  /** Channel ids with a current calibration. */
  calibrated?: string[];
}

export interface Assessment {
  readiness: Readiness;
  why: string[];
  /** Module ids that would satisfy the missing capabilities. */
  missingModules: string[];
  /** Apparatus still needed. */
  apparatus: string[];
}

export const READINESS_LABEL: Record<Readiness, string> = {
  ready: 'Ready',
  'needs-calibration': 'Needs calibration',
  'needs-apparatus': 'Needs apparatus',
  'compatible-alternative': 'Compatible alternative',
  'missing-module': 'Requires missing module',
  'rehearsal-only': 'Rehearsal only',
  invalid: 'Invalid package',
};

/** The instrument itself: an item that starts with "Atech" ("Atech board with the distance sensor ..."). */
const INSTRUMENT_ITEM = /^\s*(?:an?\s+|the\s+)?atech\b/i;
/** An item that is only the computer or its cable ("USB cable", "Laptop or tablet"), nothing else. */
const DEVICE = String.raw`(?:usb(?:\s+data)?\s+cable|laptop|computer|tablet|chromebook)`;
const DEVICE_ITEM = new RegExp(String.raw`^\s*(?:an?\s+|the\s+)?${DEVICE}(?:\s*(?:,|/|\bor\b|\band\b)\s*(?:an?\s+|the\s+)?${DEVICE})*\s*$`, 'i');

/** True when an apparatus line names the instrument or the computer running the app, not a classroom material. */
export function isInstrumentItem(item: string): boolean {
  return INSTRUMENT_ITEM.test(item) || DEVICE_ITEM.test(item);
}

/**
 * Physical objects beyond the instrument itself. Matching is on the whole item, so ordinary materials
 * that mention a board ("a book or board", "Stack of books to raise the board") stay on the list.
 */
export function extraApparatus(objects: string[]): string[] {
  return objects.filter((o) => !isInstrumentItem(o));
}

/** Requirements from a manifest, or the plain capability list from a catalog entry. */
export function requirementsOf(manifest: ExperimentManifest | undefined, fallback: string[]): RequiredCapability[] {
  if (manifest) return manifest.apparatus.requires;
  return fallback.map((id) => ({ id, accepts: [id], why: '' }));
}

export function assess(
  manifest: ExperimentManifest | undefined,
  requires: string[],
  station: Station,
  registry: ModuleDescriptor[],
): Assessment {
  if (manifest?.status.validation === 'withdrawn') {
    return { readiness: 'invalid', why: ['Withdrawn by its authors.'], missingModules: [], apparatus: [] };
  }
  if (station.kind === 'rehearsal') {
    return {
      readiness: 'rehearsal-only',
      why: ['Labelled rehearsal data, never shown as a measurement.'],
      missingModules: [],
      apparatus: [],
    };
  }
  const channels = station.modules.flatMap((m) => m.channels);
  const why: string[] = [];
  const missingModules = new Set<string>();
  let missing = false;
  let alternative = false;
  let calibration = false;
  let unconfirmed = false;

  for (const req of requirementsOf(manifest, requires)) {
    const hitIndex = req.accepts.findIndex((cap) => channels.some((c) => c.id === cap));
    if (hitIndex < 0) {
      missing = true;
      const providers = registry.filter((m) => m.channels.some((c) => req.accepts.includes(c.id)));
      providers.forEach((p) => missingModules.add(p.id));
      why.push(
        providers.length
          ? `Needs ${req.accepts[0]} (${providers.map((p) => p.name).join(' or ')}).`
          : `Needs ${req.accepts[0]}; no described module provides it yet.`,
      );
      continue;
    }
    const cap = req.accepts[hitIndex]!;
    const channel = channels.find((c) => c.id === cap)!;
    if (req.minRateHz && channel.rateHz !== undefined && channel.rateHz < req.minRateHz) {
      missing = true;
      why.push(`${cap} runs at ${channel.rateHz} Hz; this experiment needs ${req.minRateHz} Hz.`);
      continue;
    }
    // A kit is the modules a school owns, with no measured configuration. A channel only documented for
    // the module (e.g. zones that need a firmware profile the stock firmware never sends) is not ready
    // there; a connected station's channels are its actual configuration and count as they are.
    if (station.kind === 'kit' && channel.evidence !== 'measured-on-configuration') {
      unconfirmed = true;
      const firmware = channel.cautions.find((c) => /firmware/i.test(c));
      why.push(`${cap} is documented for this module but not measured on a known configuration${firmware ? `: ${firmware}` : '.'} Connect the instrument to check it.`);
      continue;
    }
    if (hitIndex > 0) {
      alternative = true;
      why.push(`Uses ${cap} in place of ${req.accepts[0]}.`);
    }
    if (channel.calibrationRequired && !(station.calibrated ?? []).includes(cap)) {
      calibration = true;
      why.push(`${channel.label} must be calibrated first.`);
    }
  }

  const onHand = new Set(station.apparatusOnHand.map((a) => a.toLowerCase()));
  const apparatus = extraApparatus(manifest?.apparatus.objects ?? []).filter((o) => !onHand.has(o.toLowerCase()));

  let readiness: Readiness = 'ready';
  if (missing) readiness = 'missing-module';
  else if (unconfirmed) readiness = 'rehearsal-only';
  else if (calibration) readiness = 'needs-calibration';
  else if (apparatus.length) {
    readiness = 'needs-apparatus';
    why.push(`${apparatus.length} item${apparatus.length === 1 ? '' : 's'} not marked on hand.`);
  } else if (alternative) readiness = 'compatible-alternative';
  if (readiness === 'ready') why.push('Every required channel is present at this station.');
  return { readiness, why, missingModules: [...missingModules], apparatus };
}

/** How far from ready each readiness is; used to keep the more cautious of two answers. */
export const READINESS_SEVERITY: Record<Readiness, number> = {
  ready: 0, 'compatible-alternative': 1, 'needs-apparatus': 2, 'needs-calibration': 3, 'rehearsal-only': 4, 'missing-module': 5, invalid: 6,
};

/** True when the station's modules cover every required capability (apparatus ignored). */
export function capabilitiesMet(requires: RequiredCapability[], modules: ModuleDescriptor[]): boolean {
  const caps = new Set(modules.flatMap((m) => m.channels.map((c) => c.id)));
  return requires.every((r) => r.accepts.some((a) => caps.has(a)));
}

export interface CatalogRequirement { id: string; title: string; requires: RequiredCapability[] }

/** For each module not owned: the experiments that adding it would newly enable. */
export function marginalUnlocks(
  owned: ModuleDescriptor[],
  candidates: ModuleDescriptor[],
  catalog: CatalogRequirement[],
): Map<string, string[]> {
  const before = new Set(catalog.filter((e) => capabilitiesMet(e.requires, owned)).map((e) => e.id));
  const out = new Map<string, string[]>();
  for (const m of candidates) {
    if (owned.some((o) => o.id === m.id)) continue;
    const after = catalog.filter((e) => !before.has(e.id) && capabilitiesMet(e.requires, [...owned, m]));
    out.set(m.id, after.map((e) => e.id));
  }
  return out;
}

export interface KitPlan {
  method: 'exact' | 'heuristic';
  /** Modules each station needs in addition to what it already has. */
  perStation: string[];
  /** Units to acquire across all stations. */
  toAcquire: Record<string, number>;
  /** Goals no described module combination can reach. */
  unreachable: string[];
}

/**
 * Smallest set of modules that, together with the owned ones, covers every goal at one station;
 * then scaled to N stations. Exact search up to 14 candidate modules, greedy beyond that.
 */
export function planKitsLocal(
  goals: CatalogRequirement[],
  stations: number,
  owned: Record<string, number>,
  registry: ModuleDescriptor[],
): KitPlan {
  const ownedMods = registry.filter((m) => (owned[m.id] ?? 0) > 0);
  const candidates = registry.filter((m) => !(owned[m.id] ?? 0) && m.channels.length > 0);
  const reachable = goals.filter((g) => capabilitiesMet(g.requires, [...ownedMods, ...candidates]));
  const unreachable = goals.filter((g) => !reachable.includes(g)).map((g) => g.id);
  const covers = (set: ModuleDescriptor[]) => reachable.every((g) => capabilitiesMet(g.requires, [...ownedMods, ...set]));

  let chosen: ModuleDescriptor[] = [];
  let method: KitPlan['method'] = 'exact';
  if (candidates.length <= 14) {
    let best: ModuleDescriptor[] | undefined;
    for (let mask = 0; mask < 1 << candidates.length; mask++) {
      const set = candidates.filter((_, i) => mask & (1 << i));
      if ((!best || set.length < best.length) && covers(set)) best = set;
    }
    chosen = best ?? [];
  } else {
    method = 'heuristic';
    while (!covers(chosen)) {
      const done = (s: ModuleDescriptor[]) => reachable.filter((g) => capabilitiesMet(g.requires, [...ownedMods, ...s])).length;
      const next = candidates
        .filter((c) => !chosen.includes(c))
        .map((c) => ({ c, gain: done([...chosen, c]) }))
        .sort((a, b) => b.gain - a.gain)[0];
      if (!next) break;
      chosen.push(next.c);
    }
  }
  const toAcquire: Record<string, number> = {};
  const needed = new Set([...chosen.map((c) => c.id), ...ownedMods.filter((m) => reachable.some((g) => g.requires.some((r) => r.accepts.some((a) => m.channels.some((ch) => ch.id === a))))).map((m) => m.id)]);
  for (const id of needed) {
    const missing = stations - (owned[id] ?? 0);
    if (missing > 0) toAcquire[id] = missing;
  }
  return { method, perStation: chosen.map((c) => c.id), toAcquire, unreachable };
}

export interface ManifestChange { path: string; summary: string }

/** Compact semantic diff used when @together/library's diffManifests is unavailable. */
export function diffManifestsLocal(a: ExperimentManifest, b: ExperimentManifest): ManifestChange[] {
  const out: ManifestChange[] = [];
  const cmp = (path: string, label: string, x: unknown, y: unknown) => {
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ path, summary: `${label} changed` });
  };
  cmp('/learning/question', 'Question', a.learning.question, b.learning.question);
  cmp('/learning/mode', 'Mode', a.learning.mode, b.learning.mode);
  cmp('/apparatus/objects', 'Apparatus', a.apparatus.objects, b.apparatus.objects);
  const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
  const setDiff = (path: string, label: string, xs: { id: string }[], ys: { id: string }[]) => {
    const A = ids(xs), B = ids(ys);
    for (const id of B) if (!A.has(id)) out.push({ path, summary: `${label} added: ${id}` });
    for (const id of A) if (!B.has(id)) out.push({ path, summary: `${label} removed: ${id}` });
    for (const y of ys) {
      const x = xs.find((v) => v.id === y.id);
      if (x && JSON.stringify(x) !== JSON.stringify(y)) out.push({ path, summary: `${label} edited: ${y.id}` });
    }
  };
  setDiff('/apparatus/requires', 'Requirement', a.apparatus.requires, b.apparatus.requires);
  setDiff('/variables', 'Variable', a.variables, b.variables);
  setDiff('/analysis', 'Analysis step', a.analysis, b.analysis);
  setDiff('/models', 'Model', a.models, b.models);
  cmp('/acquisition', 'Acquisition', a.acquisition, b.acquisition);
  cmp('/visualization/scene', 'Scene', a.visualization.scene, b.visualization.scene);
  cmp('/learner', 'Learner prompts', a.learner, b.learner);
  cmp('/safety', 'Safety', a.safety, b.safety);
  return out;
}
