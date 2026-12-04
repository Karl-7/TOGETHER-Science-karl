import { Fragment, useEffect, useMemo, useState } from 'react';
import type { ModuleDescriptor } from '@together/protocol';
import { useCatalog } from '../library/data/catalog';
import { ownedDescriptors, useInventory, useRegistry } from '../library/data/inventory';
import { capabilitiesMet, extraApparatus, marginalUnlocks, planKitsLocal, requirementsOf, type CatalogRequirement, type KitPlan } from '../library/data/readiness';
import { tryCall } from '../library/data/optional';
import { Empty, Space } from '../library/ui';
import { PartnerModule } from './PartnerModule';

export default function KitsPage() {
  const catalog = useCatalog();
  const registry = useRegistry();
  const owned = useInventory((s) => s.owned);
  const setOwned = useInventory((s) => s.setOwned);
  const [focus, setFocus] = useState<string>();

  const ownedMods = ownedDescriptors(registry, owned);
  const descriptors = useMemo(() => registry.map((r) => r.descriptor), [registry]);
  const reqs: CatalogRequirement[] = useMemo(
    () => catalog.items.map((i) => ({ id: i.key, title: i.entry.title, requires: requirementsOf(i.manifest, i.entry.requires) })),
    [catalog.items],
  );

  const groups = useMemo(() => {
    const enabled: string[] = [], apparatus: string[] = [], impossible: string[] = [];
    for (const i of catalog.items) {
      const r = reqs.find((x) => x.id === i.key)!;
      if (!capabilitiesMet(r.requires, ownedMods)) impossible.push(i.entry.title);
      else if (extraApparatus(i.manifest?.apparatus.objects ?? []).length) apparatus.push(i.entry.title);
      else enabled.push(i.entry.title);
    }
    return { enabled, apparatus, impossible };
  }, [catalog.items, reqs, ownedMods]);

  const unlocks = useMemo(() => marginalUnlocks(ownedMods, descriptors, reqs), [ownedMods, descriptors, reqs]);
  const focused = registry.find((m) => m.descriptor.id === focus);

  return (
    <Space title="Kits" wide>
      <div className="split">
        <div className="stack">
          <div className="map">
            <MapColumn title="Enabled" items={groups.enabled} />
            <MapColumn title="Needs apparatus" items={groups.apparatus} />
            <MapColumn title="Not possible yet" items={groups.impossible} />
          </div>
          {!catalog.loading && !catalog.items.length && <Empty>The library is empty, so there is nothing to map yet.</Empty>}

          {focused && (
            <div className="card stack">
              <h2>{focused.descriptor.name}</h2>
              {!focused.described ? (
                <p className="small muted" style={{ margin: 0 }}>Not described yet; capabilities unknown.</p>
              ) : (
                <>
                  <p className="small muted" style={{ margin: 0 }}>
                    {focused.descriptor.channels.map((c) => `${c.label} (${c.quantity.unit}${c.rateHz ? `, ${c.rateHz} Hz ${c.evidence === 'measured-on-configuration' ? 'measured' : 'documented'}` : ''})`).join(' · ')}
                  </p>
                  {!(owned[focused.descriptor.id] ?? 0) && <UnlockList ids={unlocks.get(focused.descriptor.id) ?? []} titles={reqs} />}
                </>
              )}
            </div>
          )}

          <Planner reqs={reqs} owned={owned} registry={descriptors} />
          <PartnerModule reqs={reqs} owned={ownedMods} />
        </div>

        <aside className="pane-side card">
          <h2>Modules you own</h2>
          <div>
            {registry.map(({ descriptor: d, described }, i) => {
              const n = owned[d.id] ?? 0;
              const gain = unlocks.get(d.id)?.length ?? 0;
              return (
                <Fragment key={d.id}>
                {!described && registry[i - 1]?.described !== false && <h3 style={{ margin: '14px 0 2px' }} className="muted">Not described</h3>}
                <div className="module-row">
                  <input type="number" min={0} max={99} value={n} aria-label={`${d.name} units owned`} style={{ width: 56 }} onChange={(e) => setOwned(d.id, Math.max(0, Number(e.target.value) || 0))} />
                  <button className="name" aria-pressed={focus === d.id} onClick={() => setFocus(d.id)}>
                    {d.name}
                  </button>
                  <span className="small muted">{n === 0 && gain > 0 ? `+${gain}` : ''}</span>
                </div>
                </Fragment>
              );
            })}
          </div>
        </aside>
      </div>
    </Space>
  );
}

function MapColumn({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="card">
      <h3>{title} <span className="muted">{items.length}</span></h3>
      <div className="chips">{items.map((t) => <span className="chip" key={t}>{t}</span>)}</div>
    </div>
  );
}

function UnlockList({ ids, titles }: { ids: string[]; titles: CatalogRequirement[] }) {
  if (!ids.length) return <p className="small muted" style={{ margin: 0 }}>Enables nothing on its own.</p>;
  return (
    <div>
      <p className="small" style={{ margin: '0 0 6px' }}>Enables:</p>
      <div className="chips">{ids.map((id) => <span className="chip" key={id}>{titles.find((t) => t.id === id)?.title ?? id}</span>)}</div>
    </div>
  );
}

function Planner({ reqs, owned, registry }: { reqs: CatalogRequirement[]; owned: Record<string, number>; registry: ModuleDescriptor[] }) {
  const [stations, setStations] = useState(4);
  const [goals, setGoals] = useState<string[]>([]);
  const [external, setExternal] = useState<unknown>();
  const goalReqs = reqs.filter((r) => goals.includes(r.id));

  useEffect(() => {
    if (!goalReqs.length) return setExternal(undefined);
    let live = true;
    tryCall('planner', 'planKits', goalReqs.map((g) => ({ experimentId: g.id, requires: g.requires })), { stations, owned, registry }).then((r) => live && setExternal(r));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goals.join(), stations, owned, registry]);

  const plan: KitPlan | undefined = useMemo(() => {
    if (!goalReqs.length) return undefined;
    const ext = external as Partial<KitPlan> & { exact?: boolean; purchase?: Record<string, number> } | undefined;
    const toAcquire = ext?.toAcquire ?? ext?.purchase;
    if (ext && toAcquire && typeof toAcquire === 'object') {
      return { method: ext.method ?? (ext.exact ? 'exact' : 'heuristic'), perStation: ext.perStation ?? [], toAcquire, unreachable: ext.unreachable ?? [] };
    }
    return planKitsLocal(goalReqs, stations, owned, registry);
  }, [goalReqs, stations, owned, registry, external]);

  const name = (id: string) => registry.find((m) => m.id === id)?.name ?? id;

  return (
    <div className="card stack">
      <h2>Plan for a class</h2>
      <div className="row">
        <label>
          Stations
          <input type="number" min={1} max={40} value={stations} style={{ width: 80 }} onChange={(e) => setStations(Math.max(1, Number(e.target.value) || 1))} />
        </label>
      </div>
      <div className="row">
        {reqs.map((r) => (
          <label key={r.id} className="check small">
            <input type="checkbox" checked={goals.includes(r.id)} onChange={() => setGoals((g) => (g.includes(r.id) ? g.filter((x) => x !== r.id) : [...g, r.id]))} />
            {r.title}
          </label>
        ))}
        {!reqs.length && <span className="small muted">No experiments to choose from yet.</span>}
      </div>
      {plan && (
        <div className="stack small">
          <span className="tag" style={{ alignSelf: 'start' }}>{plan.method === 'exact' ? 'Exact (smallest module set)' : 'Heuristic (greedy, may not be smallest)'}</span>
          {Object.keys(plan.toAcquire).length ? (
            <table>
              <thead><tr><th>Module</th><th>Units</th><th>Price</th></tr></thead>
              <tbody>
                {Object.entries(plan.toAcquire).map(([id, n]) => (
                  <tr key={id}><td>{name(id)}</td><td>{n}</td><td className="muted">price unknown</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p style={{ margin: 0 }}>You already own enough for {stations} station{stations === 1 ? '' : 's'}.</p>
          )}
          {plan.unreachable.length > 0 && (
            <p className="reject" style={{ margin: 0 }}>No described module covers: {plan.unreachable.map((id) => reqs.find((r) => r.id === id)?.title ?? id).join(', ')}.</p>
          )}
        </div>
      )}
    </div>
  );
}
