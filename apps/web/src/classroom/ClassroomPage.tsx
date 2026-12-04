import { useMemo, useState } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useCatalog } from '../library/data/catalog';
import { useRegistry, ownedDescriptors, useInventory } from '../library/data/inventory';
import { assess, type Assessment, type StationKind } from '../library/data/readiness';
import { useConnectedModule } from '../library/data/useReadiness';
import { usePresentation } from '../state';
import { Empty, ReadinessPill, Space, ValidationBadge } from '../library/ui';
import { rotation } from './rotation';

const NAMES = ['Comet', 'Fern', 'Quartz', 'Heron', 'Maple', 'Orbit', 'Pebble', 'Lynx', 'Cedar', 'Nova', 'Otter', 'Prism', 'Willow', 'Falcon', 'Basalt', 'Ripple'];

interface StationDef { id: string; label: string; kind: StationKind }
interface Summary { group: string; text: string; at: string }

interface ClassroomState {
  pinned?: string;
  stations: StationDef[];
  groups: string[];
  summaries: Summary[];
  set: (p: Partial<Pick<ClassroomState, 'pinned' | 'stations' | 'groups' | 'summaries'>>) => void;
}

const useClassroom = create<ClassroomState>()(
  persist((set) => ({ stations: [], groups: [], summaries: [], set: (p) => set(p) }), { name: 'together.classroom' }),
);

export default function ClassroomPage() {
  const catalog = useCatalog();
  const registry = useRegistry();
  const owned = useInventory((s) => s.owned);
  const apparatus = useInventory((s) => s.apparatus);
  const { pinned, stations, groups, summaries, set } = useClassroom();
  const [projectorOn, setProjector] = useState(false);
  const present = usePresentation((s) => s.present);
  const setPresent = usePresentation((s) => s.setPresent);
  const projector = projectorOn && present;
  const connected = useConnectedModule();

  const item = catalog.items.find((i) => i.key === pinned);
  const descriptors = registry.map((r) => r.descriptor);
  const kitModules = ownedDescriptors(registry, owned);

  const board = useMemo(
    () =>
      stations.map((s) => ({
        station: s,
        a: item ? assess(item.manifest, item.entry.requires, { kind: s.kind, modules: s.kind === 'connected' ? (connected ? [connected] : []) : kitModules, apparatusOnHand: apparatus }, descriptors) : undefined,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stations, item, kitModules.length, apparatus, registry, connected],
  );
  const usable = board.filter((b) => b.a && b.a.readiness !== 'missing-module' && b.a.readiness !== 'rehearsal-only' && b.a.readiness !== 'invalid').map((b) => b.station.label);
  const plan = groups.length > usable.length ? rotation(groups, usable) : [];

  const addStation = (kind: StationDef['kind']) =>
    set({ stations: [...stations, { id: crypto.randomUUID(), kind, label: kind === 'rehearsal' ? `Rehearsal ${stations.length + 1}` : kind === 'connected' && connected ? connected.name : `Station ${stations.length + 1}` }] });
  const setGroupCount = (n: number) => set({ groups: Array.from({ length: n }, (_, i) => groups[i] ?? `Group ${NAMES[i % NAMES.length]}${i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : ''}`) });

  if (projector && item) return <Projector item={item} onClose={() => { setProjector(false); setPresent(false); }} />;

  return (
    <Space title="Classroom">
      <p className="small muted" style={{ marginTop: -8 }}>Stays on this device. Groups use made-up names; no student accounts or personal data.</p>
      <div className="stack">
        <section className="card stack">
          <h2>Experiment</h2>
          <div className="row">
            <select value={pinned ?? ''} onChange={(e) => set({ pinned: e.target.value || undefined, summaries: [] })} aria-label="Pinned experiment version">
              <option value="">Choose an experiment…</option>
              {catalog.items.map((i) => <option key={i.key} value={i.key}>{i.entry.title} · v{i.entry.version}</option>)}
            </select>
            {item && <ValidationBadge entry={item.entry} manifest={item.manifest} />}
            {item && <button onClick={() => { setProjector(true); setPresent(true); }}>Projector mode</button>}
          </div>
          {item && <p style={{ margin: 0 }}>{item.entry.question}</p>}
          {!catalog.loading && !catalog.items.length && <Empty>The library is empty.</Empty>}
        </section>

        <section className="card stack">
          <h2>Stations</h2>
          {board.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Station</th><th>Instrument</th><th>Readiness</th><th /></tr></thead>
                <tbody>
                  {board.map(({ station: s, a }) => (
                    <tr key={s.id}>
                      <td>
                        <input value={s.label} aria-label="Station name" onChange={(e) => set({ stations: stations.map((x) => (x.id === s.id ? { ...x, label: e.target.value } : x)) })} />
                      </td>
                      <td className="small">{s.kind === 'kit' ? kitModules.map((m) => m.name).join(', ') || 'No described modules' : s.kind === 'connected' ? (connected ? `${connected.name} (connected)` : 'Not connected') : 'Rehearsal data only'}</td>
                      <td><StationReadiness a={a} /></td>
                      <td><button aria-label={`Remove ${s.label}`} onClick={() => set({ stations: stations.filter((x) => x.id !== s.id) })}>Remove</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="row">
            {connected && <button onClick={() => addStation('connected')}>Add {connected.name}</button>}
            <button onClick={() => addStation('kit')}>Add kit station</button>
            <button onClick={() => addStation('rehearsal')}>Add rehearsal station</button>
          </div>
        </section>

        <section className="card stack">
          <h2>Groups</h2>
          <label>
            Number of groups
            <input type="number" min={0} max={32} value={groups.length} style={{ width: 80 }} onChange={(e) => setGroupCount(Math.max(0, Math.min(32, Number(e.target.value) || 0)))} />
          </label>
          <div className="row">
            {groups.map((g, i) => (
              <input key={i} value={g} aria-label={`Group ${i + 1} name`} style={{ width: 140 }} onChange={(e) => set({ groups: groups.map((x, j) => (j === i ? e.target.value : x)) })} />
            ))}
          </div>
          {plan.length > 0 && (
            <div className="stack">
              <h3>Rotation</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Group</th>{plan.map((r) => <th key={r.round}>Round {r.round}</th>)}</tr></thead>
                  <tbody>
                    {groups.map((g, gi) => (
                      <tr key={gi}>
                        <td>{g}</td>
                        {plan.map((r) => <td key={r.round} className={r.slots[gi]?.station ? '' : 'muted'}>{r.slots[gi]?.station ?? 'Predict + rehearse'}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {item && groups.length > 0 && <Results groups={groups} summaries={summaries} onSave={(s) => set({ summaries: [...summaries.filter((x) => x.group !== s.group), s] })} />}
      </div>
    </Space>
  );
}

function StationReadiness({ a }: { a?: Assessment }) {
  if (!a) return <span className="muted small">Choose an experiment</span>;
  return (
    <div>
      <ReadinessPill readiness={a.readiness} />
      {a.readiness !== 'ready' && <div className="small muted" style={{ marginTop: 4 }}>{a.why[0]}</div>}
    </div>
  );
}

function Results({ groups, summaries, onSave }: { groups: string[]; summaries: Summary[]; onSave: (s: Summary) => void }) {
  const [group, setGroup] = useState(groups[0] ?? '');
  const [text, setText] = useState('');
  const [approved, setApproved] = useState(false);
  return (
    <section className="card stack">
      <h2>Results summaries</h2>
      <p className="small muted" style={{ margin: 0 }}>Only summaries a group has agreed to share are kept.</p>
      <div className="row">
        <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group">
          {groups.map((g) => <option key={g}>{g}</option>)}
        </select>
      </div>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="What did you find, and how sure are you?" aria-label="Summary" />
      <div className="row">
        <label className="check small"><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} /> The group approves sharing this</label>
        <button
          disabled={!approved || !text.trim()}
          onClick={() => {
            onSave({ group, text: text.trim(), at: new Date().toISOString() });
            setText('');
            setApproved(false);
          }}
        >
          Save
        </button>
      </div>
      {summaries.length > 0 && (
        <ul className="lineage">
          {summaries.map((s) => <li key={s.group}><strong>{s.group}</strong>: {s.text}</li>)}
        </ul>
      )}
    </section>
  );
}

function Projector({ item, onClose }: { item: NonNullable<ReturnType<typeof useCatalog>['items'][number]>; onClose: () => void }) {
  const m = item.manifest;
  return (
    <div className="sp" style={{ padding: 0 }}>
      <div className="projector">
        <button className="close" onClick={onClose}>Exit projector</button>
        <p className="pq">{item.entry.question}</p>
        {m && (
          <>
            <ul>{m.apparatus.objects.map((o) => <li key={o}>{o}</li>)}</ul>
            {m.apparatus.setup.length > 0 && <ol style={{ fontSize: 'clamp(1rem, 1.6vw, 1.5rem)' }}>{m.apparatus.setup.map((s) => <li key={s.id}>{s.text}</li>)}</ol>}
            {m.learner.prediction && <p style={{ fontSize: 'clamp(1.2rem, 2vw, 1.8rem)' }}>Predict first: {m.learner.prediction.prompt}</p>}
          </>
        )}
      </div>
    </div>
  );
}
