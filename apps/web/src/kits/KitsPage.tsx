// Laboratory planning (teacher context): what the school owns, what that already makes possible, what
// one more module would add, and a class plan. Purchases are only proposed for experiments the owned
// equipment cannot run; prices are shown only where published, never estimated.
import { Fragment, useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { ExperimentManifest, ModuleDescriptor } from '@together/protocol';
import { planKits, type KitPlan as PlannerPlan } from '@together/planner';
import { Button, Disclosure, EmptyState, IconButton } from '../design';
import { useCatalog, type CatalogItem } from '../library/data/catalog';
import { ownedDescriptors, useInventory, useRegistry } from '../library/data/inventory';
import { assess, planKitsLocal, requirementsOf, type Assessment, type CatalogRequirement } from '../library/data/readiness';
import type { RegistryModule } from '../library/data/registry';
import { fitOf } from '../library/status';
import { PartnerModule } from './PartnerModule';
import { PRICE_SOURCE, USD_LIST_PRICE } from './prices';
import '../library/spaces.css';
import './kits.css';

const BLOCKED = new Set(['missing-module', 'invalid', 'rehearsal-only']);

/** One entry per experiment id (the newest catalog item wins), so versions are not counted twice. */
function uniqueById(items: CatalogItem[]): CatalogItem[] {
  const out = new Map<string, CatalogItem>();
  for (const i of items) if (!out.has(i.entry.id) || i.origin === 'project') out.set(i.entry.id, i);
  return [...out.values()];
}

export default function KitsPage() {
  const catalog = useCatalog();
  const registry = useRegistry();
  const owned = useInventory((s) => s.owned);
  const setOwned = useInventory((s) => s.setOwned);
  const apparatus = useInventory((s) => s.apparatus);

  const items = useMemo(() => uniqueById(catalog.items), [catalog.items]);
  const descriptors = useMemo(() => registry.map((r) => r.descriptor), [registry]);
  const ownedMods = useMemo(() => ownedDescriptors(registry, owned), [registry, owned]);
  const name = (id: string) => registry.find((m) => m.descriptor.id === id)?.descriptor.name ?? id;

  const station = (modules: ModuleDescriptor[]) => ({ kind: 'kit' as const, modules, apparatusOnHand: apparatus });
  const now = useMemo(() => new Map(items.map((i) => [i.key, assess(i.manifest, i.entry.requires, station(ownedMods), descriptors)])), [items, ownedMods, descriptors, apparatus]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const enabled: CatalogItem[] = [], needsItems: CatalogItem[] = [], notYet: CatalogItem[] = [];
    for (const i of items) {
      const r = now.get(i.key)!.readiness;
      if (BLOCKED.has(r)) notYet.push(i);
      else if (r === 'needs-apparatus' || r === 'needs-calibration') needsItems.push(i);
      else enabled.push(i);
    }
    return { enabled, needsItems, notYet };
  }, [items, now]);

  // What adding one unit of each described, unowned module would newly make possible.
  const unlocks = useMemo(() => {
    const out: { module: ModuleDescriptor; status: ModuleDescriptor['status']; unlocked: CatalogItem[] }[] = [];
    for (const m of descriptors) {
      if ((owned[m.id] ?? 0) > 0 || !m.channels.length) continue;
      const unlocked = groups.notYet.filter((i) => {
        const a = assess(i.manifest, i.entry.requires, station([...ownedMods, m]), descriptors);
        return !BLOCKED.has(a.readiness);
      });
      out.push({ module: m, status: m.status, unlocked });
    }
    return out.sort((a, b) => b.unlocked.length - a.unlocked.length || a.module.name.localeCompare(b.module.name));
  }, [descriptors, owned, ownedMods, groups.notYet, apparatus]); // eslint-disable-line react-hooks/exhaustive-deps

  const useful = unlocks.filter((u) => u.unlocked.length > 0);
  const idle = unlocks.filter((u) => !u.unlocked.length);
  const described = registry.filter((r) => r.described);
  const undescribed = registry.filter((r) => !r.described);
  const reqs: CatalogRequirement[] = useMemo(() => items.map((i) => ({ id: i.key, title: i.entry.title, requires: requirementsOf(i.manifest, i.entry.requires) })), [items]);

  return (
    <main className="sp kit">
      <header className="kit-head">
        <h1>Kits</h1>
        <p className="kit-lede">What your equipment runs today, and what one more module would add.</p>
      </header>

      <section className="kit-section" aria-labelledby="kit-own">
        <h2 id="kit-own">Your kit</h2>
        <ul className="kit-inv">
          {described.filter((r) => (owned[r.descriptor.id] ?? 0) > 0).map((r) => (
            <ModuleRow key={r.descriptor.id} m={r} n={owned[r.descriptor.id] ?? 0} onChange={(n) => setOwned(r.descriptor.id, n)} />
          ))}
        </ul>
        {!ownedMods.length && <p className="kit-hint">Nothing marked as owned yet. Add the modules you have below.</p>}
        <Disclosure className="kit-more" summary="Add modules you already own" meta={`${described.length + undescribed.length} modules`}>
          <ul className="kit-inv">
            {described.filter((r) => !(owned[r.descriptor.id] ?? 0)).map((r) => (
              <ModuleRow key={r.descriptor.id} m={r} n={0} onChange={(n) => setOwned(r.descriptor.id, n)} />
            ))}
            {undescribed.length > 0 && <li className="kit-inv__sep">Not described yet; capabilities unknown</li>}
            {undescribed.map((r) => (
              <ModuleRow key={r.descriptor.id} m={r} n={owned[r.descriptor.id] ?? 0} onChange={(n) => setOwned(r.descriptor.id, n)} />
            ))}
          </ul>
        </Disclosure>
      </section>

      <section className="kit-section" aria-labelledby="kit-now">
        <h2 id="kit-now">What you can run</h2>
        {!catalog.loading && !items.length ? (
          <EmptyState title="The library is empty">Install experiments in the Library to see what your kit runs.</EmptyState>
        ) : (
          <div className="kit-cols">
            <Column title="Enabled" note="Every required sensor is in your kit." items={groups.enabled} />
            <Column title="Needs apparatus" note="Your kit fits; some items are not marked as on hand." items={groups.needsItems} detail={(i) => now.get(i.key)!.why.at(-1)} />
            <Column title="Not possible yet" items={groups.notYet} detail={(i) => why(now.get(i.key), name)} />
          </div>
        )}
      </section>

      <section className="kit-section" aria-labelledby="kit-next">
        <h2 id="kit-next">One more module</h2>
        {!groups.notYet.length ? (
          <p className="kit-hint">Your kit already covers every experiment in the library. Nothing to add.</p>
        ) : (
          <>
            {useful.length > 0 ? (
              <ol className="kit-steps">
                {useful.map((u) => (
                  <li key={u.module.id} className="kit-step">
                    <div className="kit-step__head">
                      <span className="kit-step__plus" aria-hidden="true">+</span>
                      <div className="kit-step__title">
                        <strong>{u.module.name}</strong>
                        <span className="kit-step__meta">{u.status === 'tested' ? 'Tested on a real station' : 'Documented by the vendor, not yet tested here'} · not owned</span>
                      </div>
                      <Button size="sm" variant="quiet" onClick={() => setOwned(u.module.id, 1)}>I have one</Button>
                    </div>
                    <p className="kit-step__adds">Adds {u.unlocked.length} {u.unlocked.length === 1 ? 'experiment' : 'experiments'}: {u.unlocked.map((i) => i.entry.title).join(', ')}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="kit-hint">No single module makes another experiment possible. See the reasons under Not possible yet.</p>
            )}
            {idle.length > 0 && (
              <Disclosure summary="Modules that add nothing on their own" meta={idle.length}>
                <ul className="kit-plain">{idle.map((u) => <li key={u.module.id}>{u.module.name}</li>)}</ul>
              </Disclosure>
            )}
          </>
        )}
      </section>

      <Planner items={items} reqs={reqs} owned={owned} registry={descriptors} name={name} />

      <section className="kit-section" aria-labelledby="kit-partner">
        <Disclosure summary={<span id="kit-partner">Add a module description</span>} meta="For module makers">
          <PartnerModule reqs={reqs} owned={ownedMods} />
        </Disclosure>
      </section>
    </main>
  );
}

function why(a: Assessment | undefined, name: (id: string) => string): string | undefined {
  if (!a) return undefined;
  return a.why[0] ?? fitOf(a, 'kit', name)?.label;
}

function ModuleRow({ m, n, onChange }: { m: RegistryModule; n: number; onChange: (n: number) => void }) {
  const d = m.descriptor;
  return (
    <li className="kit-inv__row">
      <div className="kit-inv__name">
        <span>{d.name}</span>
        {m.described && <span className="kit-inv__caps">{d.channels.map((c) => c.label).slice(0, 3).join(', ')}{d.channels.length > 3 ? `, +${d.channels.length - 3}` : ''}</span>}
      </div>
      <div className="kit-num">
        <IconButton label={`One fewer ${d.name}`} icon={<Minus size={16} />} size="sm" disabled={n <= 0} onClick={() => onChange(Math.max(0, n - 1))} />
        <input type="number" min={0} max={99} value={n} className="tnum" aria-label={`${d.name} units owned`} onChange={(e) => onChange(Math.max(0, Math.min(99, Number(e.target.value) || 0)))} />
        <IconButton label={`One more ${d.name}`} icon={<Plus size={16} />} size="sm" disabled={n >= 99} onClick={() => onChange(Math.min(99, n + 1))} />
      </div>
    </li>
  );
}

function Column({ title, note, items, detail }: { title: string; note?: string; items: CatalogItem[]; detail?: (i: CatalogItem) => string | undefined }) {
  return (
    <section className="card kit-col" aria-label={title}>
      <h3>{title} <span className="kit-col__n tnum">{items.length}</span></h3>
      {note && items.length > 0 && <p className="kit-col__note">{note}</p>}
      {items.length ? (
        <ul className="kit-col__list">
          {items.map((i) => {
            const d = detail?.(i);
            return (
              <li key={i.key}>
                <span>{i.entry.title}</span>
                {d && <span className="kit-col__why">{d}</span>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="kit-col__note">None</p>
      )}
    </section>
  );
}

interface Proposal {
  method: 'exact' | 'heuristic';
  bound?: string;
  /** Units to obtain beyond what is owned. */
  add: Record<string, number>;
  /** Goals that cannot be reached, with the reason when known. */
  unreachable: { title: string; reason?: string }[];
  sessions?: number;
  fromPlanner: boolean;
}

function propose(goalItems: CatalogItem[], reqs: CatalogRequirement[], stations: number, owned: Record<string, number>, registry: ModuleDescriptor[]): Proposal {
  const catalog = goalItems.flatMap((i) => (i.manifest ? [i.manifest] : [])) as ExperimentManifest[];
  if (catalog.length === goalItems.length) {
    try {
      const sessions = Math.max(1, catalog.length);
      const plan: PlannerPlan = planKits(catalog.map((m) => ({ experimentId: m.id })), {
        catalog, registry, groups: stations, sessions,
        inventory: Object.entries(owned).filter(([, n]) => n > 0).map(([moduleId, count]) => ({ moduleId, count })),
      });
      const title = (id: string) => goalItems.find((i) => i.entry.id === id)?.entry.title ?? id;
      return {
        method: plan.method, bound: plan.bound, add: plan.additions, sessions, fromPlanner: true,
        unreachable: plan.goals.filter((g) => !g.covered).map((g) => ({ title: title(g.goal), reason: g.reason })),
      };
    } catch {
      /* fall through to the local planner */
    }
  }
  const goals = reqs.filter((r) => goalItems.some((i) => i.key === r.id));
  const local = planKitsLocal(goals, stations, owned, registry);
  return {
    method: local.method, add: local.toAcquire, fromPlanner: false,
    unreachable: local.unreachable.map((id) => ({ title: reqs.find((r) => r.id === id)?.title ?? id })),
  };
}

function Planner({ items, reqs, owned, registry, name }: { items: CatalogItem[]; reqs: CatalogRequirement[]; owned: Record<string, number>; registry: ModuleDescriptor[]; name: (id: string) => string }) {
  const [stations, setStations] = useState(4);
  const [goals, setGoals] = useState<string[]>([]);
  const goalItems = items.filter((i) => goals.includes(i.key));
  const plan = useMemo(() => (goalItems.length ? propose(goalItems, reqs, stations, owned, registry) : undefined), [goals.join(), stations, owned, registry, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = plan ? Object.entries(plan.add).filter(([, n]) => n > 0) : [];

  return (
    <section className="card kit-section kit-plan" aria-labelledby="kit-plan-h">
      <h2 id="kit-plan-h">Plan for a class</h2>
      <div className="kit-plan__stations">
        <span id="kit-stations-l">Groups working at once</span>
        <div className="kit-num" role="group" aria-labelledby="kit-stations-l">
          <IconButton label="Fewer groups" icon={<Minus size={16} />} size="sm" disabled={stations <= 1} onClick={() => setStations(Math.max(1, stations - 1))} />
          <input type="number" min={1} max={40} value={stations} className="tnum" aria-label="Stations" onChange={(e) => setStations(Math.max(1, Math.min(40, Number(e.target.value) || 1)))} />
          <IconButton label="More groups" icon={<Plus size={16} />} size="sm" disabled={stations >= 40} onClick={() => setStations(Math.min(40, stations + 1))} />
        </div>
      </div>
      <fieldset className="kit-goals">
        <legend>Experiments the class should do</legend>
        {items.map((i) => (
          <label key={i.key} className="kit-goal">
            <input type="checkbox" checked={goals.includes(i.key)} onChange={() => setGoals((g) => (g.includes(i.key) ? g.filter((x) => x !== i.key) : [...g, i.key]))} />
            <span>{i.entry.title}</span>
          </label>
        ))}
        {!items.length && <p className="kit-hint">No experiments to choose from yet.</p>}
      </fieldset>

      {plan && (
        <div className="kit-plan__result" aria-live="polite">
          {rows.length ? (
            <>
              <p className="kit-plan__lead">Proposed additions for {stations} {stations === 1 ? 'group' : 'groups'} working at once:</p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th scope="col">Module</th><th scope="col">You own</th><th scope="col">Proposed to add</th><th scope="col">Price</th></tr></thead>
                  <tbody>
                    {rows.map(([id, n]) => (
                      <tr key={id}>
                        <th scope="row">{name(id)}</th>
                        <td className="tnum">{owned[id] ?? 0}</td>
                        <td className="tnum">{n}</td>
                        <td className="muted">SEK price unknown</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="kit-plan__lead">You already own enough for {stations} {stations === 1 ? 'group' : 'groups'}. Nothing to buy.</p>
          )}
          {plan.unreachable.length > 0 && (
            <ul className="kit-unreach">
              {plan.unreachable.map((u) => <li key={u.title}><strong>{u.title}</strong>: {u.reason ?? 'no described module provides what it needs.'}</li>)}
            </ul>
          )}
          <Disclosure summary="How this plan was made">
            <ul className="kit-plain">
              <li>{plan.method === 'exact' ? 'Exact search: the smallest set of extra units that covers the chosen experiments.' : 'Heuristic search (greedy); the result may not be the smallest.'}</li>
              {plan.bound && <li>{plan.bound}</li>}
              {plan.fromPlanner && plan.sessions && <li>Assumes {plan.sessions} {plan.sessions === 1 ? 'session' : 'sessions'} in which every group does each chosen experiment once, with modules moving between groups between sessions.</li>}
              <li>Uses the sensor rates each module documents. Modules marked as documented have not been tested on a real station.</li>
              <li>Proposed additions are not owned. Equipment you already have is used first.</li>
              {rows.length > 0 && (
                <li>
                  Published list prices ({PRICE_SOURCE}, may change):{' '}
                  {rows.map(([id], k) => (
                    <Fragment key={id}>{k > 0 && '; '}{name(id)} {USD_LIST_PRICE[id] !== undefined ? `USD ${USD_LIST_PRICE[id]} each` : 'unknown'}</Fragment>
                  ))}
                  . No SEK prices are published; board, shipping and kit prices are unknown, so no total is given.
                </li>
              )}
            </ul>
          </Disclosure>
        </div>
      )}
    </section>
  );
}
