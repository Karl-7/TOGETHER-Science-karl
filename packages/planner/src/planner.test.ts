import { describe, expect, it } from 'vitest';
import type { ChannelCapability, ExperimentManifest, ModuleDescriptor, RequiredCapability } from '@together/protocol';
import { bruteForce, coverage, marginalUnlocks, planKits, type Goal, type InventoryItem, type PlanConstraints } from './index.js';

function ch(id: string, kind: ChannelCapability['quantity']['kind'], unit: string, extra: Partial<ChannelCapability> = {}): ChannelCapability {
  return { id, label: id, quantity: { kind, unit }, shape: 'scalar', calibrationRequired: false, evidence: 'documented', cautions: [], ...extra };
}

function mod(id: string, channels: ChannelCapability[], status: ModuleDescriptor['status'] = 'documented-untested'): ModuleDescriptor {
  return { id, vendor: 'Atech', name: id, ports: 1, channels, eventKeys: {}, status, notes: [] };
}

const REGISTRY: ModuleDescriptor[] = [
  mod('distance_sensor', [ch('tof.min_distance', 'length', 'mm', { rateHz: 10 }), ch('tof.zones', 'length', 'mm', { shape: 'grid', gridShape: [8, 8], rateHz: 15 })], 'tested'),
  mod('icm40608', [
    ch('imu.accel', 'acceleration', 'm/s^2', { shape: 'vector3', rateHz: 100 }),
    ch('imu.gyro', 'angular-rate', 'deg/s', { shape: 'vector3', rateHz: 100 }),
    ch('imu.die_temperature', 'temperature', 'degC', { rateHz: 1, calibrationRequired: true }),
  ]),
  mod('aht20', [ch('climate.temperature', 'temperature', 'degC', { rateHz: 1 }), ch('climate.humidity', 'relative-humidity', '%RH', { rateHz: 1 })]),
  mod('microphone', [ch('mic.level', 'signal-level', 'dB', { rateHz: 20 }), ch('mic.samples', 'signal-level', '1', { shape: 'waveform', rateHz: 8000 })]),
  mod('scd40', [ch('co2.ppm', 'concentration', 'ppm', { rateHz: 0.2 })]),
  mod('button', [ch('button.press', 'count', '1', { shape: 'event' })]),
];

function req(id: string, accepts: string[], minRateHz?: number): RequiredCapability {
  return { id, accepts, why: `needs ${id}`, ...(minRateHz !== undefined ? { minRateHz } : {}) };
}

function exp(id: string, requires: RequiredCapability[], extra: { objective?: string; codes?: string[]; objects?: string[] } = {}): ExperimentManifest {
  return {
    schema: 'together.experiment/0.1',
    id,
    version: '0.1.0',
    title: id,
    summary: 'test experiment',
    family: 'other',
    learning: {
      question: 'q?',
      objective: extra.objective ?? `objective of ${id}`,
      mode: 'guided',
      prerequisites: [],
      curriculum: (extra.codes ?? []).map((code) => ({ framework: 'Lgr22', code, version: '2022', sourceUrl: 'https://example.org', note: '', reviewed: false })),
      misconceptions: [],
    },
    apparatus: { objects: extra.objects ?? [], requires, setup: [] },
    variables: [],
    acquisition: { trials: { conditions: [], repeats: 1 }, durationS: 10, missingData: 'flag' },
    analysis: [],
    models: [],
    visualization: { scene: 'sensor-bench', bindings: [], plots: [] },
    learner: { prompts: [], roles: [], hints: [] },
    safety: { scope: 'table', supervision: 'teacher-present', stopConditions: [] },
    provenance: { authors: ['t'], license: 'CC-BY-4.0', createdWith: 'hand-authored', changelog: [] },
    status: { validation: 'draft', hardwareTested: [], reviewedBy: [] },
  };
}

const CATALOG: ExperimentManifest[] = [
  exp('kin.distance', [req('range', ['tof.min_distance'], 5)], { codes: ['FY-1'] }),
  exp('kin.zones', [req('grid', ['tof.zones'])]),
  exp('kin.speed', [req('range', ['tof.min_distance'])]),
  exp('mech.tilt', [req('accel', ['imu.accel'])]),
  exp('mech.pendulum', [req('accel', ['imu.accel']), req('rate', ['imu.gyro'])], { codes: ['FY-2'] }),
  exp('thermal.room', [req('temp', ['climate.temperature', 'imu.die_temperature'])], { codes: ['FY-3'] }),
  exp('thermal.gradient', [req('t_in', ['climate.temperature']), req('t_out', ['climate.temperature'])]),
  exp('env.co2', [req('co2', ['co2.ppm']), req('rh', ['climate.humidity'])], { codes: ['FY-3'] }),
  exp('sound.level', [req('level', ['mic.level'])]),
  exp('sound.fft', [req('wave', ['mic.samples'], 20000)]),
  exp('opt.lidar', [req('cloud', ['lidar.points'])]),
];

const byId = <T extends { experimentId: string }>(rows: T[]): Record<string, T> => Object.fromEntries(rows.map((r) => [r.experimentId, r]));
const OFF = { compiler: 'off' as const };

describe('coverage', () => {
  it('derives readiness from requires.accepts and registry channels', () => {
    const inv: InventoryItem[] = [
      { moduleId: 'distance_sensor', count: 1 },
      { moduleId: 'icm40608', count: 1 },
    ];
    const c = byId(coverage(inv, CATALOG, REGISTRY, OFF));
    expect(c['kin.distance']!.readiness).toBe('ready');
    expect(c['kin.distance']!.requirements[0]!.satisfiedBy).toMatchObject({ moduleId: 'distance_sensor', channelId: 'tof.min_distance', alternative: false });
    expect(c['mech.pendulum']!.readiness).toBe('ready');
    expect(c['mech.pendulum']!.modulesUsed).toEqual({ icm40608: 1 });
    // Falls back to the IMU die sensor, which needs calibration.
    expect(c['thermal.room']!.readiness).toBe('needs-calibration');
    expect(c['thermal.room']!.requirements[0]!.satisfiedBy).toMatchObject({ moduleId: 'icm40608', alternative: true });
    expect(byId(coverage(inv, CATALOG, REGISTRY, { ...OFF, calibrated: ['imu.die_temperature'] }))['thermal.room']!.readiness).toBe('compatible-alternative');
    expect(c['sound.level']!.readiness).toBe('missing-module');
    expect(c['sound.level']!.missing[0]!.missing).toMatchObject({ reason: 'not-in-inventory', providers: ['microphone'] });
    // Rate filter: no registry module documents 20 kHz waveform, and lidar has no module at all.
    expect(c['sound.fft']!.readiness).toBe('rehearsal-only');
    expect(c['sound.fft']!.missing[0]!.missing!.reason).toBe('rate-too-low');
    expect(c['opt.lidar']!.missing[0]!.missing!.reason).toBe('no-module-provides');
  });

  it('needs two instances when two requirements read the same channel', () => {
    const one = byId(coverage([{ moduleId: 'aht20', count: 1 }], CATALOG, REGISTRY, OFF));
    expect(one['thermal.gradient']!.readiness).toBe('missing-module');
    expect(one['thermal.gradient']!.missing).toHaveLength(1);
    expect(one['thermal.gradient']!.missing[0]!.missing!.reason).toBe('insufficient-count');
    const two = byId(coverage([{ moduleId: 'aht20', count: 2 }], CATALOG, REGISTRY, OFF));
    expect(two['thermal.gradient']!.readiness).toBe('ready');
    expect(two['thermal.gradient']!.modulesUsed).toEqual({ aht20: 2 });
  });

  it('checks apparatus objects only when they are supplied', () => {
    const cat = [exp('kin.ruler', [req('range', ['tof.min_distance'])], { objects: ['ruler'] })];
    const inv = [{ moduleId: 'distance_sensor', count: 1 }];
    expect(coverage(inv, cat, REGISTRY, OFF)[0]!.readiness).toBe('ready');
    expect(coverage(inv, cat, REGISTRY, { ...OFF, objects: [] })[0]!.readiness).toBe('needs-apparatus');
    expect(coverage(inv, cat, REGISTRY, { ...OFF, objects: ['Ruler'] })[0]!.readiness).toBe('ready');
  });

  it('removing a module invalidates exactly the experiments that depended on it', () => {
    const full: InventoryItem[] = ['distance_sensor', 'icm40608', 'aht20', 'microphone', 'scd40'].map((moduleId) => ({ moduleId, count: 1 }));
    const before = byId(coverage(full, CATALOG, REGISTRY, OFF));
    const after = byId(coverage(full.filter((i) => i.moduleId !== 'aht20'), CATALOG, REGISTRY, OFF));
    const broken = CATALOG.map((m) => m.id).filter((id) => before[id]!.readiness !== 'missing-module' && after[id]!.readiness === 'missing-module');
    expect(broken.sort()).toEqual(['env.co2']);
    // thermal.room survives on the IMU alternative; thermal.gradient never ran with a single aht20.
    expect(after['thermal.room']!.requirements[0]!.satisfiedBy!.moduleId).toBe('icm40608');
    expect(before['thermal.gradient']!.readiness).toBe('missing-module');

    const noImu = byId(coverage(full.filter((i) => i.moduleId !== 'icm40608'), CATALOG, REGISTRY, OFF));
    const brokenImu = CATALOG.map((m) => m.id).filter((id) => before[id]!.readiness !== 'missing-module' && noImu[id]!.readiness === 'missing-module');
    expect(brokenImu.sort()).toEqual(['mech.pendulum', 'mech.tilt']);
  });

  it('runs with the compiler in auto mode without changing capability verdicts when it is unavailable', () => {
    const c = coverage([{ moduleId: 'distance_sensor', count: 1 }], CATALOG.slice(0, 1), REGISTRY);
    expect(c[0]!.capabilityReadiness).toBe('ready');
  });
});

describe('marginalUnlocks', () => {
  it('lists experiments newly enabled by one more module', () => {
    const inv = [{ moduleId: 'aht20', count: 1 }];
    const ids = (m: string) => marginalUnlocks(inv, m, CATALOG, REGISTRY, OFF).map((u) => u.experimentId).sort();
    expect(ids('scd40')).toEqual(['env.co2']);
    expect(ids('aht20')).toEqual(['thermal.gradient']);
    expect(ids('icm40608')).toEqual(['mech.pendulum', 'mech.tilt']);
    expect(ids('button')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// planKits
// ---------------------------------------------------------------------------------------------

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const PRICES: Record<string, number | null> = { distance_sensor: 20, icm40608: 12, aht20: 5, microphone: null, scd40: 45, button: 2 };

function randomInstance(seed: number): { goals: Goal[]; c: PlanConstraints } {
  const r = rng(seed);
  const pickN = <T>(xs: T[], n: number) => [...xs].sort(() => r() - 0.5).slice(0, n);
  const catalog = pickN(CATALOG, 3 + Math.floor(r() * 3));
  const goals: Goal[] = catalog.slice(0, 2 + Math.floor(r() * 2)).map((m) => ({ experimentId: m.id, weight: 1 + Math.floor(r() * 4) }));
  if (r() < 0.5) goals.push({ objective: 'FY-3', weight: 2 });
  const inventory = pickN(['distance_sensor', 'icm40608', 'aht20', 'microphone'], Math.floor(r() * 3)).map((moduleId) => ({ moduleId, count: 1 }));
  const c: PlanConstraints = {
    catalog,
    registry: REGISTRY,
    inventory,
    groups: 1 + Math.floor(r() * 3),
    sessions: 1 + Math.floor(r() * 4),
    maxExtraModules: r() < 0.3 ? undefined : Math.floor(r() * 5),
    prices: PRICES,
    method: 'exact',
  };
  if (r() < 0.4) c.budget = 10 + Math.floor(r() * 60);
  return { goals, c };
}

describe('planKits', () => {
  it('matches bruteForce on small random instances', () => {
    let withAdditions = 0;
    let withUncovered = 0;
    let budgeted = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const { goals, c } = randomInstance(seed);
      const plan = planKits(goals, c);
      const ref = bruteForce(goals, c);
      if (ref.additionsCount > 0) withAdditions++;
      if (plan.goals.some((g) => !g.covered)) withUncovered++;
      if (c.budget !== undefined) budgeted++;
      expect(plan.method).toBe('exact');
      expect({ seed, w: plan.coveredWeight, n: Object.values(plan.additions).reduce((a, b) => a + b, 0), cost: plan.cost.known }).toEqual({
        seed,
        w: ref.coveredWeight,
        n: ref.additionsCount,
        cost: ref.knownCost,
      });
    }
    // The instances exercise buying, trade-offs and budgets, not only trivial plans.
    expect(withAdditions).toBeGreaterThan(2);
    expect(withUncovered).toBeGreaterThan(2);
    expect(budgeted).toBeGreaterThan(1);
  });

  it('heuristic labels itself, states a bound, and never beats the exact optimum', () => {
    for (let seed = 20; seed <= 26; seed++) {
      const { goals, c } = randomInstance(seed);
      const h = planKits(goals, { ...c, method: 'heuristic' });
      const e = planKits(goals, c);
      expect(h.method).toBe('heuristic');
      expect(h.bound).toMatch(/1 - 1\/e/);
      expect(h.coveredWeight).toBeLessThanOrEqual(e.coveredWeight);
    }
  });

  it('chooses exact automatically for small instances', () => {
    const c: PlanConstraints = { catalog: CATALOG, registry: REGISTRY, inventory: [], groups: 2, sessions: 1 };
    const plan = planKits([{ experimentId: 'kin.distance' }], c);
    expect(plan.method).toBe('exact');
    // Both groups work at once in a single session: two sensors.
    expect(plan.additions).toEqual({ distance_sensor: 2 });
    // With two sessions they take turns with one.
    expect(planKits([{ experimentId: 'kin.distance' }], { ...c, sessions: 2 }).additions).toEqual({ distance_sensor: 1 });
  });

  it('keeps unknown prices out of cost totals', () => {
    const plan = planKits([{ experimentId: 'sound.level' }, { experimentId: 'kin.distance' }], {
      catalog: CATALOG,
      registry: REGISTRY,
      inventory: [],
      groups: 1,
      sessions: 2,
      prices: PRICES,
    });
    expect(plan.additions).toEqual({ microphone: 1, distance_sensor: 1 });
    expect(plan.cost.known).toBe(20);
    expect(plan.cost.total).toBeNull();
    expect(plan.cost.status).toBe('unknown');
    expect(plan.cost.unknownModules).toEqual(['microphone']);

    // With a budget, an unknown-priced module cannot be shown to fit, so it is not bought.
    const budgeted = planKits([{ experimentId: 'sound.level', weight: 5 }, { experimentId: 'kin.distance' }], {
      catalog: CATALOG,
      registry: REGISTRY,
      inventory: [],
      groups: 1,
      sessions: 2,
      prices: PRICES,
      budget: 1000,
    });
    expect(budgeted.additions).toEqual({ distance_sensor: 1 });
    expect(budgeted.cost).toMatchObject({ known: 20, total: 20, status: 'known' });
    const sound = budgeted.goals.find((g) => g.goal === 'sound.level')!;
    expect(sound.covered).toBe(false);
    expect(sound.reason).toMatch(/price is unknown/);
  });

  it('respects rotation: no session uses more units than the pool holds', () => {
    const goals: Goal[] = [{ experimentId: 'kin.distance' }, { experimentId: 'mech.pendulum' }, { experimentId: 'thermal.room' }, { objective: 'FY-3' }];
    const c: PlanConstraints = {
      catalog: CATALOG,
      registry: REGISTRY,
      inventory: [{ moduleId: 'distance_sensor', count: 1 }, { moduleId: 'icm40608', count: 1 }],
      groups: 3,
      sessions: 3,
      maxExtraModules: 4,
    };
    const plan = planKits(goals, c);
    expect(plan.schedule).toHaveLength(3);
    for (const s of plan.schedule) {
      const used: Record<string, number> = {};
      for (const slot of s.slots) for (const [m, n] of Object.entries(slot.modules)) used[m] = (used[m] ?? 0) + n;
      for (const [m, n] of Object.entries(used)) expect(n).toBeLessThanOrEqual(plan.pool[m] ?? 0);
    }
    // Every group does every chosen experiment exactly once.
    for (let g = 0; g < 3; g++) {
      const done = plan.schedule.map((s) => s.slots[g]!.experimentId).filter((x) => x !== null).sort();
      expect(done).toEqual(plan.experiments.map((e) => e.experimentId).sort());
    }
    // Per-station additions account for every added unit.
    const homed: Record<string, number> = {};
    for (const st of plan.perStation) for (const [m, n] of Object.entries(st.add)) homed[m] = (homed[m] ?? 0) + n;
    expect(homed).toEqual(plan.additions);
  });

  it('places experiments on the carousel so shared modules never clash', () => {
    // Two groups, four sessions, one sensor and one IMU: alternate sensor and IMU experiments.
    const goals: Goal[] = ['kin.distance', 'kin.speed', 'mech.pendulum', 'mech.tilt'].map((experimentId) => ({ experimentId }));
    const plan = planKits(goals, {
      catalog: CATALOG,
      registry: REGISTRY,
      inventory: [{ moduleId: 'distance_sensor', count: 1 }, { moduleId: 'icm40608', count: 1 }],
      groups: 2,
      sessions: 4,
      maxExtraModules: 0,
    });
    expect(plan.goals.every((g) => g.covered)).toBe(true);
    expect(plan.additions).toEqual({});
  });

  it('a single shared unit cannot serve two groups in one session', () => {
    const c: PlanConstraints = {
      catalog: CATALOG,
      registry: REGISTRY,
      inventory: [{ moduleId: 'distance_sensor', count: 1 }],
      groups: 2,
      sessions: 2,
      maxExtraModules: 0,
    };
    // One sensor, two groups, two sessions: kin.distance plus an idle session lets groups take turns.
    const plan = planKits([{ experimentId: 'kin.distance' }], c);
    expect(plan.goals[0]!.covered).toBe(true);
    expect(plan.schedule.map((s) => s.slots.filter((x) => x.experimentId).length)).toEqual([1, 1]);
    // With one session both groups would need it at once, which one unit cannot do.
    const tight = planKits([{ experimentId: 'kin.distance' }], { ...c, sessions: 1 });
    expect(tight.goals[0]!.covered).toBe(false);
    expect(tight.goals[0]!.reason).toMatch(/limit is 0/);
  });

  it('explains goals no experiment can meet', () => {
    const plan = planKits([{ experimentId: 'opt.lidar' }, { objective: 'FY-99' }], { catalog: CATALOG, registry: REGISTRY, inventory: [], groups: 1, sessions: 1 });
    expect(plan.goals[0]!.reason).toMatch(/rehearsal only/);
    expect(plan.goals[1]!.reason).toMatch(/No experiment/);
  });
});
