import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { ExperimentManifest, ModuleDescriptor } from '@together/protocol';
import { availability, buildAtlas, focusOf, namesExperiment, normalizeConcept } from './graph';
import { layoutAtlas, wrap } from './layout';

const root = join(__dirname, '../../../..');
const manifests = readdirSync(join(root, 'experiments'))
  .filter((d) => d !== '_template' && existsSync(join(root, 'experiments', d, 'experiment.yaml')))
  .map((d) => ExperimentManifest.parse(parse(readFileSync(join(root, 'experiments', d, 'experiment.yaml'), 'utf8'))));
const registry = readdirSync(join(root, 'registry/modules')).map((f) => ({
  descriptor: ModuleDescriptor.parse(JSON.parse(readFileSync(join(root, 'registry/modules', f), 'utf8'))),
  described: true,
}));
const graph = buildAtlas(manifests, registry);

describe('atlas graph', () => {
  it('names an experiment only by id or full short name', () => {
    expect(namesExperiment('Has done mechanics.pendulum-period, or knows the model.', 'mechanics.pendulum-period')).toBeTruthy();
    expect(namesExperiment('Has done, or watched, the pendulum period experiment.', 'mechanics.pendulum-period')).toBe('pendulum period');
    expect(namesExperiment('Knows what a pendulum is.', 'mechanics.pendulum-period')).toBeUndefined();
    expect(namesExperiment('Knows that speed = distance / time.', 'kinematics.constant-speed')).toBeUndefined();
  });

  it('merges prerequisites that differ only in case and full stop', () => {
    expect(normalizeConcept('Knows mean and median.')).toBe(normalizeConcept(' knows  mean and median'));
  });

  it('gives every edge at least one source and two existing ends', () => {
    expect(graph.edges.length).toBeGreaterThan(0);
    for (const e of graph.edges) {
      expect(e.sources.length).toBeGreaterThan(0);
      expect(graph.byId.has(e.from) && graph.byId.has(e.to)).toBe(true);
    }
  });

  it('links pendulum period as a first step for hidden length, and nothing invented', () => {
    const follows = graph.edges.filter((e) => e.kind === 'follows');
    expect(follows.some((e) => e.from === 'exp:mechanics.pendulum-period' && e.to === 'exp:mechanics.hidden-length')).toBe(true);
    for (const e of follows) {
      const target = graph.byId.get(e.to)!.manifest!;
      const source = graph.byId.get(e.from)!.manifest!;
      expect(target.learning.prerequisites.some((p) => namesExperiment(p, source.id))).toBe(true);
    }
  });

  it('connects a module only through a declared accepted channel', () => {
    for (const e of graph.edges.filter((x) => x.kind === 'capability')) {
      const m = graph.byId.get(e.from)!.manifest!;
      const mod = graph.byId.get(e.to)!.module!;
      const accepted = m.apparatus.requires.flatMap((r) => r.accepts);
      expect(mod.channels.some((c) => accepted.includes(c.id))).toBe(true);
    }
  });

  it('marks experiment prerequisites as before and follow-ups as after', () => {
    const f = focusOf(graph, 'exp:mechanics.hidden-length');
    expect(f.nodes.get('exp:mechanics.pendulum-period')).toBe('before');
    const g = focusOf(graph, 'exp:mechanics.pendulum-period');
    expect(g.nodes.get('exp:mechanics.hidden-length')).toBe('after');
  });

  it('dims experiments the kit cannot run', () => {
    const a = availability(graph, new Set(['distance_sensor']));
    expect(a.nodes.has('exp:mechanics.pendulum-period')).toBe(true);
    expect(a.nodes.has('exp:thermal.sensor-cooling')).toBe(false);
    expect(a.nodes.has('mod:aht20')).toBe(false);
  });

  it('lays out deterministically with experiments in the middle', () => {
    const a = layoutAtlas(graph);
    const b = layoutAtlas(buildAtlas([...manifests].reverse(), [...registry].reverse()));
    expect([...a.boxes.values()].map((x) => [x.id, x.x, x.y])).toEqual(
      [...a.boxes.keys()].map((id) => [id, b.boxes.get(id)!.x, b.boxes.get(id)!.y]),
    );
    const xs = a.columns.map((c) => c.kind);
    expect(xs.indexOf('experiment')).toBeGreaterThan(xs.indexOf('concept'));
    expect(xs.indexOf('experiment')).toBeLessThan(xs.indexOf('module'));
  });

  it('wraps to the line limit with an ellipsis', () => {
    expect(wrap('one two three four five six', 9, 2)).toEqual(['one two', 'three…']);
    expect(wrap('short', 20, 2)).toEqual(['short']);
  });
});
