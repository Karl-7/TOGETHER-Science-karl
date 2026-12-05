// Classroom: one pinned experiment version, the stations in the room, pseudonymous groups and where
// each group is. Everything stays on this device. The page always names the teacher's next useful step.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Minus, Plus, Presentation, X } from 'lucide-react';
import { Button, Disclosure, EmptyState, IconButton, Segmented } from '../design';
import { useCatalog, type CatalogItem } from '../library/data/catalog';
import { useRegistry, ownedDescriptors, useInventory } from '../library/data/inventory';
import { assess, type Assessment, type StationKind } from '../library/data/readiness';
import { useConnectedModule } from '../library/data/useReadiness';
import { usePresentation, useStation as useConnection } from '../state';
import { evidenceOf, fitOf, StatusMark, type Tone } from '../library/status';
import { rotation } from './rotation';
import '../library/spaces.css';
import './classroom.css';

const NAMES = ['Comet', 'Fern', 'Quartz', 'Heron', 'Maple', 'Orbit', 'Pebble', 'Lynx', 'Cedar', 'Nova', 'Otter', 'Prism', 'Willow', 'Falcon', 'Basalt', 'Ripple'];

export type Stage = 'predict' | 'measure' | 'compare' | 'done';
const STAGES: { value: Stage; label: string }[] = [
  { value: 'predict', label: 'Predict' },
  { value: 'measure', label: 'Measure' },
  { value: 'compare', label: 'Compare' },
  { value: 'done', label: 'Done' },
];

interface StationDef { id: string; label: string; kind: StationKind }
interface Summary { group: string; text: string; at: string }

interface ClassroomState {
  pinned?: string;
  stations: StationDef[];
  groups: string[];
  summaries: Summary[];
  /** Stage per group index, set by the teacher as groups move on. */
  stages: Record<number, Stage>;
  /** Current rotation round (1-based) when stations are scarcer than groups. */
  round: number;
  set: (p: Partial<Pick<ClassroomState, 'pinned' | 'stations' | 'groups' | 'summaries' | 'stages' | 'round'>>) => void;
}

const useClassroom = create<ClassroomState>()(
  persist((set) => ({ stations: [], groups: [], summaries: [], stages: {}, round: 1, set: (p) => set(p) }), { name: 'together.classroom' }),
);

const USABLE = (a?: Assessment) => Boolean(a && !['missing-module', 'rehearsal-only', 'invalid'].includes(a.readiness));

/** Station readiness in the words a teacher needs before the lesson. */
function stationStatus(a: Assessment, moduleName: (id: string) => string): { tone: Tone; label: string } {
  switch (a.readiness) {
    case 'ready': return { tone: 'ok', label: 'Ready' };
    case 'compatible-alternative': return { tone: 'ok', label: 'Ready, alternative sensor' };
    case 'needs-apparatus': return { tone: 'warn', label: 'Needs apparatus' };
    case 'needs-calibration': return { tone: 'warn', label: 'Needs calibration' };
    default: return fitOf(a, 'kit', moduleName) ?? { tone: 'bad', label: 'Cannot run' };
  }
}

function groupName(i: number) {
  return `Group ${NAMES[i % NAMES.length]}${i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : ''}`;
}

interface Next { text: string; action?: { label: string; run: () => void } }

export default function ClassroomPage() {
  const catalog = useCatalog();
  const registry = useRegistry();
  const owned = useInventory((s) => s.owned);
  const apparatus = useInventory((s) => s.apparatus);
  const { pinned, stations, groups, summaries, stages = {}, round = 1, set } = useClassroom();
  const [projectorOn, setProjector] = useState(false);
  const present = usePresentation((s) => s.present);
  const setPresent = usePresentation((s) => s.setPresent);
  const projector = projectorOn && present;
  const connected = useConnectedModule();
  const stationHash = useConnection((s) => s.profile?.configurationHash);
  const navigate = useNavigate();

  const item = catalog.items.find((i) => i.key === pinned);
  const descriptors = useMemo(() => registry.map((r) => r.descriptor), [registry]);
  const kitModules = useMemo(() => ownedDescriptors(registry, owned), [registry, owned]);
  const names = useMemo(() => new Map(descriptors.map((d) => [d.id, d.name])), [descriptors]);

  const board = useMemo(
    () =>
      stations.map((s) => ({
        station: s,
        a: item ? assess(item.manifest, item.entry.requires, { kind: s.kind, modules: s.kind === 'connected' ? (connected ? [connected] : []) : kitModules, apparatusOnHand: apparatus }, descriptors) : undefined,
      })),
    [stations, item, kitModules, apparatus, descriptors, connected],
  );
  const usable = board.filter((b) => USABLE(b.a)).map((b) => b.station.label);
  const plan = groups.length && usable.length ? rotation(groups, usable) : [];
  const rounds = plan.length;
  const r = Math.min(Math.max(1, round), Math.max(1, rounds));
  const slotOf = (gi: number) => plan[r - 1]?.slots[gi]?.station ?? null;

  const openProjector = () => {
    setProjector(true);
    setPresent(true);
  };
  const addStation = (kind: StationKind) =>
    set({ stations: [...stations, { id: crypto.randomUUID(), kind, label: kind === 'rehearsal' ? `Rehearsal ${stations.length + 1}` : kind === 'connected' && connected ? connected.name : `Station ${stations.length + 1}` }] });
  const setGroupCount = (n: number) => set({ groups: Array.from({ length: Math.max(0, Math.min(32, n)) }, (_, i) => groups[i] ?? groupName(i)) });

  const attention = board.find((b) => b.a && b.a.readiness !== 'ready' && b.a.readiness !== 'compatible-alternative' && b.station.kind !== 'rehearsal');
  const next: Next = !item
    ? { text: 'Choose the experiment version for this lesson.' }
    : !stations.length
      ? { text: 'Add the stations in the room.', action: { label: 'Add kit station', run: () => addStation('kit') } }
      : attention
        ? attention.a!.readiness === 'needs-apparatus'
          ? { text: `${attention.a!.apparatus.length} item${attention.a!.apparatus.length === 1 ? '' : 's'} for this experiment ${attention.a!.apparatus.length === 1 ? 'is' : 'are'} not marked as on hand.`, action: { label: 'Check apparatus', run: () => navigate(`/library?pkg=${encodeURIComponent(item.key)}`) } }
          : { text: `${attention.station.label}: ${attention.a!.why[0] ?? 'needs attention.'}`, action: { label: 'Open in Library', run: () => navigate(`/library?pkg=${encodeURIComponent(item.key)}`) } }
        : !groups.length
          ? { text: 'Add groups. Each gets a made-up name.', action: { label: 'Add 4 groups', run: () => setGroupCount(4) } }
          : !usable.length
            ? { text: 'No station can measure yet, so every group predicts and rehearses with labelled rehearsal data.' }
            : rounds > 1
              ? { text: `Round ${r} of ${rounds}. Groups without a station predict and rehearse.`, action: r < rounds ? { label: 'Next round', run: () => set({ round: r + 1 }) } : { label: 'Start again', run: () => set({ round: 1 }) } }
              : { text: 'Every group has a station. Show the question on the projector to begin.', action: { label: 'Projector view', run: openProjector } };

  if (projector && item) return <Projector item={item} groups={groups} slotOf={slotOf} round={rounds > 1 ? `Round ${r} of ${rounds}` : undefined} onClose={() => { setProjector(false); setPresent(false); }} />;

  const evidence = item ? evidenceOf(item.entry, item.manifest, stationHash) : undefined;
  const done = groups.filter((_, i) => stages[i] === 'done').length;

  return (
    <main className="sp cls">
      <header className="cls-head">
        <div>
          <h1>Classroom</h1>
          <p className="cls-privacy">On this device only. Groups have made-up names; no student data.</p>
        </div>
        {item && <Button icon={<Presentation size={18} />} onClick={openProjector}>Projector view</Button>}
      </header>

      <section className="cls-next" aria-live="polite" aria-label="Next step">
        <p><span className="cls-next__label">Next</span> {next.text}</p>
        {next.action && <Button variant="primary" onClick={next.action.run}>{next.action.label}</Button>}
      </section>

      <section className="cls-section" aria-labelledby="cls-exp">
        <h2 id="cls-exp">Experiment</h2>
        {!catalog.loading && !catalog.items.length ? (
          <EmptyState title="The library is empty">Install an experiment in the Library first.</EmptyState>
        ) : (
          <>
            <label className="cls-field">
              <span>Version used in this lesson</span>
              <select value={pinned ?? ''} onChange={(e) => set({ pinned: e.target.value || undefined, summaries: [], stages: {}, round: 1 })}>
                <option value="">Choose an experiment…</option>
                {catalog.items.map((i) => <option key={i.key} value={i.key}>{i.entry.title} · {i.entry.version}{i.origin === 'installed' ? ' (installed)' : ''}</option>)}
              </select>
            </label>
            {item && (
              <div className="cls-exp">
                <p className="cls-exp__q">{item.entry.question}</p>
                {evidence && <StatusMark tone={evidence.tone}>{evidence.label}</StatusMark>}
              </div>
            )}
          </>
        )}
      </section>

      <section className="cls-section" aria-labelledby="cls-stations">
        <div className="cls-section__head">
          <h2 id="cls-stations">Stations</h2>
          {item && board.length > 0 && <span className="cls-count">{usable.length} of {board.length} can measure</span>}
        </div>
        {board.length > 0 && (
          <ul className="cls-cards">
            {board.map(({ station: s, a }) => {
              const st = a ? stationStatus(a, (id) => names.get(id) ?? id) : undefined;
              return (
                <li key={s.id} className="cls-card">
                  <div className="cls-card__top">
                    <input className="cls-name" value={s.label} aria-label="Station name" onChange={(e) => set({ stations: stations.map((x) => (x.id === s.id ? { ...x, label: e.target.value } : x)) })} />
                    <IconButton label={`Remove ${s.label}`} icon={<X size={18} />} onClick={() => set({ stations: stations.filter((x) => x.id !== s.id) })} />
                  </div>
                  <p className="cls-card__sub">
                    {s.kind === 'kit' ? kitModules.map((m) => m.name).join(', ') || 'No modules in your kit' : s.kind === 'connected' ? (connected ? `${connected.name}, connected` : 'Instrument not connected') : 'Rehearsal data only, never a measurement'}
                  </p>
                  {!a ? (
                    <p className="cls-card__sub">Choose an experiment to check this station.</p>
                  ) : s.kind === 'rehearsal' ? (
                    <StatusMark tone="neutral">Rehearsal only</StatusMark>
                  ) : (
                    <div className="cls-card__status">
                      {st && <StatusMark tone={st.tone}>{st.label}</StatusMark>}
                      {a.readiness !== 'ready' && a.why[0] && <span className="cls-card__why">{a.why[0]}</span>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="cls-add">
          {connected && <Button size="sm" icon={<Plus size={16} />} onClick={() => addStation('connected')}>{connected.name}</Button>}
          <Button size="sm" icon={<Plus size={16} />} onClick={() => addStation('kit')}>Kit station</Button>
          <Button size="sm" icon={<Plus size={16} />} onClick={() => addStation('rehearsal')}>Rehearsal station</Button>
        </div>
      </section>

      <section className="cls-section" aria-labelledby="cls-groups">
        <div className="cls-section__head">
          <h2 id="cls-groups">Groups</h2>
          {groups.length > 0 && <span className="cls-count">{done} of {groups.length} done</span>}
          <div className="cls-stepper" role="group" aria-label="Number of groups">
            <IconButton label="Remove a group" icon={<Minus size={18} />} disabled={!groups.length} onClick={() => setGroupCount(groups.length - 1)} />
            <span className="cls-stepper__n tnum" aria-live="polite">{groups.length}</span>
            <IconButton label="Add a group" icon={<Plus size={18} />} disabled={groups.length >= 32} onClick={() => setGroupCount(groups.length + 1)} />
          </div>
        </div>
        {rounds > 1 && (
          <div className="cls-round">
            <span>Round {r} of {rounds}</span>
            <div className="cls-round__nav">
              <Button size="sm" variant="quiet" disabled={r <= 1} onClick={() => set({ round: r - 1 })}>Previous</Button>
              <Button size="sm" disabled={r >= rounds} onClick={() => set({ round: r + 1 })}>Next round</Button>
            </div>
          </div>
        )}
        {groups.length > 0 && (
          <ul className="cls-cards">
            {groups.map((g, gi) => {
              const at = slotOf(gi);
              return (
                <li key={gi} className="cls-card">
                  <input className="cls-name" value={g} aria-label={`Group ${gi + 1} name`} onChange={(e) => set({ groups: groups.map((x, j) => (j === gi ? e.target.value : x)) })} />
                  <p className="cls-card__sub">{item ? (at ? <>At <strong>{at}</strong></> : 'Predict and rehearse') : 'No experiment chosen'}</p>
                  <Segmented<Stage> label={`${g} progress`} size="sm" className="cls-stage" value={stages[gi] ?? 'predict'} onChange={(v) => set({ stages: { ...stages, [gi]: v } })} options={STAGES} />
                </li>
              );
            })}
          </ul>
        )}
        {rounds > 1 && (
          <Disclosure summary="Full rotation" meta={`${rounds} rounds`}>
            <div className="table-wrap">
              <table>
                <thead><tr><th scope="col">Group</th>{plan.map((p) => <th key={p.round} scope="col">Round {p.round}</th>)}</tr></thead>
                <tbody>
                  {groups.map((g, gi) => (
                    <tr key={gi}>
                      <th scope="row">{g}</th>
                      {plan.map((p) => <td key={p.round} className={p.slots[gi]?.station ? '' : 'muted'}>{p.slots[gi]?.station ?? 'Predict and rehearse'}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Disclosure>
        )}
      </section>

      {item && groups.length > 0 && <Results groups={groups} summaries={summaries} onSave={(s) => set({ summaries: [...summaries.filter((x) => x.group !== s.group), s] })} />}
    </main>
  );
}

function Results({ groups, summaries, onSave }: { groups: string[]; summaries: Summary[]; onSave: (s: Summary) => void }) {
  const [group, setGroup] = useState(groups[0] ?? '');
  const [text, setText] = useState('');
  const [approved, setApproved] = useState(false);
  return (
    <section className="cls-section" aria-labelledby="cls-results">
      <h2 id="cls-results">Shared findings</h2>
      <p className="cls-hint">Only what a group agrees to share is kept.</p>
      <div className="cls-results">
        <label className="cls-field">
          <span>Group</span>
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            {groups.map((g) => <option key={g}>{g}</option>)}
          </select>
        </label>
        <label className="cls-field">
          <span>What they found, and how sure they are</span>
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="cls-results__row">
          <label className="check"><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} /> The group agrees to share this</label>
          <Button
            disabled={!approved || !text.trim()}
            onClick={() => {
              onSave({ group, text: text.trim(), at: new Date().toISOString() });
              setText('');
              setApproved(false);
            }}
          >
            Save
          </Button>
        </div>
      </div>
      {summaries.length > 0 && (
        <ul className="cls-findings">
          {summaries.map((s) => <li key={s.group}><strong>{s.group}</strong> {s.text}</li>)}
        </ul>
      )}
    </section>
  );
}

function Projector({ item, groups, slotOf, round, onClose }: { item: CatalogItem; groups: string[]; slotOf: (gi: number) => string | null; round?: string; onClose: () => void }) {
  const m = item.manifest;
  return (
    <div className="sp" style={{ padding: 0 }}>
      <div className="projector" role="dialog" aria-modal="true" aria-label="Projector view">
        <Button className="close" onClick={onClose} autoFocus>Exit projector</Button>
        <p className="pq">{item.entry.question}</p>
        <div className="proj-cols">
          {m && (
            <div>
              {m.learner.prediction && <p className="proj-predict">Predict first: {m.learner.prediction.prompt}</p>}
              {m.apparatus.objects.length > 0 && <ul className="proj-needs">{m.apparatus.objects.map((o) => <li key={o}>{o}</li>)}</ul>}
              {m.apparatus.setup.length > 0 && <ol className="proj-steps">{m.apparatus.setup.map((s) => <li key={s.id}>{s.text}</li>)}</ol>}
            </div>
          )}
          {groups.length > 0 && (
            <div>
              {round && <p className="proj-round">{round}</p>}
              <ul className="proj-groups">
                {groups.map((g, gi) => <li key={gi}><span>{g}</span><span>{slotOf(gi) ?? 'Predict and rehearse'}</span></li>)}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
