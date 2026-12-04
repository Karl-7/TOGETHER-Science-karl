import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ValidationStatus, type Readiness } from '@together/protocol';
import { useCatalog, removeInstalled, type CatalogItem } from './data/catalog';
import { useInventory, useRegistry } from './data/inventory';
import { useConnectedModule, useMyStation, useReadiness } from './data/useReadiness';
import { extraApparatus, READINESS_LABEL, type Assessment, type StationKind } from './data/readiness';
import { Empty, ReadinessPill, Space, ValidationBadge } from './ui';
import { ImportPackage } from './ImportPackage';
import { Lineage } from './Lineage';

const DURATIONS = [15, 30, 45, 60];

export default function LibraryPage() {
  const catalog = useCatalog();
  const registry = useRegistry();
  const station = useMyStation();
  const connected = useConnectedModule();
  const setStation = useInventory((s) => s.setStation);
  const readiness = useReadiness(catalog.items, station);

  const [q, setQ] = useState('');
  const [family, setFamily] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [mode, setMode] = useState('');
  const [maxMin, setMaxMin] = useState(0);
  const [validation, setValidation] = useState('');
  const [ready, setReady] = useState('');
  const [selected, setSelected] = useState<string>();

  const families = useMemo(() => [...new Set(catalog.items.map((i) => i.entry.family))].sort(), [catalog.items]);
  const modes = useMemo(() => [...new Set(catalog.items.map((i) => i.entry.mode))].sort(), [catalog.items]);
  const described = registry.filter((m) => m.described);

  const visible = catalog.items.filter((i) => {
    const e = i.entry;
    const text = `${e.title} ${e.question} ${e.summary}`.toLowerCase();
    if (q && !text.includes(q.toLowerCase())) return false;
    if (family && e.family !== family) return false;
    if (mode && e.mode !== mode) return false;
    if (maxMin && (e.durationMin === undefined || e.durationMin > maxMin)) return false;
    if (validation && e.validation !== validation) return false;
    if (ready && readiness.get(i.key)?.readiness !== ready) return false;
    if (moduleId) {
      const caps = new Set(registry.find((m) => m.descriptor.id === moduleId)?.descriptor.channels.map((c) => c.id));
      const reqs = i.manifest?.apparatus.requires.flatMap((r) => r.accepts) ?? e.requires;
      if (!reqs.some((c) => caps.has(c))) return false;
    }
    return true;
  });
  const current = catalog.items.find((i) => i.key === selected);

  return (
    <Space title="Library" wide>
      <div className="filters">
        <label className="grow">
          Search questions
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. how fast" />
        </label>
        <Select label="Topic" value={family} onChange={setFamily} options={families} />
        <Select label="Module" value={moduleId} onChange={setModuleId} options={described.map((m) => m.descriptor.id)} names={Object.fromEntries(described.map((m) => [m.descriptor.id, m.descriptor.name]))} />
        <Select label="Mode" value={mode} onChange={setMode} options={modes} />
        <label>
          Duration
          <select value={maxMin} onChange={(e) => setMaxMin(Number(e.target.value))}>
            <option value={0}>Any</option>
            {DURATIONS.map((d) => <option key={d} value={d}>≤ {d} min</option>)}
          </select>
        </label>
        <Select label="Validation" value={validation} onChange={setValidation} options={ValidationStatus.options} />
        <Select label="Readiness" value={ready} onChange={setReady} options={Object.keys(READINESS_LABEL)} names={READINESS_LABEL} />
        <label>
          Station
          <select value={station.kind} onChange={(e) => setStation(e.target.value as StationKind)}>
            <option value="kit">My kit</option>
            {connected && <option value="connected">Connected: {connected.name}</option>}
            <option value="rehearsal">Rehearsal station</option>
          </select>
        </label>
      </div>

      <div className="split">
        <div className="stack">
          {catalog.loading && <Empty>Loading library…</Empty>}
          {!catalog.loading && !catalog.items.length && (
            <Empty>No experiments yet. Import a package.</Empty>
          )}
          {!catalog.loading && catalog.items.length > 0 && !visible.length && <Empty>No experiment matches these filters.</Empty>}
          {visible.map((item) => (
            <EntryCard key={item.key} item={item} assessment={readiness.get(item.key)} selected={item.key === selected} onSelect={() => setSelected(item.key)} />
          ))}
        </div>
        <aside className="pane-side stack">
          {current ? (
            <Preview item={current} items={catalog.items} assessment={readiness.get(current.key)} />
          ) : (
            <div className="card muted small">Select an experiment to preview it.</div>
          )}
          <div className="card stack">
            <h2>Import a package</h2>
            <ImportPackage />
          </div>
        </aside>
      </div>
    </Space>
  );
}

function Select({ label, value, onChange, options, names }: { label: string; value: string; onChange: (v: string) => void; options: readonly string[]; names?: Record<string, string> }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map((o) => <option key={o} value={o}>{names?.[o] ?? o}</option>)}
      </select>
    </label>
  );
}

function OriginTag({ item }: { item: CatalogItem }) {
  return <span className="tag">{item.origin === 'project' ? 'Project example' : 'Installed from file'}</span>;
}

function EntryCard({ item, assessment, selected, onSelect }: { item: CatalogItem; assessment?: Assessment; selected: boolean; onSelect: () => void }) {
  const e = item.entry;
  return (
    <button className="card entry" aria-pressed={selected} onClick={onSelect}>
      <span className="muted small">{e.family}{e.durationMin ? ` · ${e.durationMin} min` : ''}</span>
      <p className="q">{e.question}</p>
      <span className="meta">
        {assessment && <ReadinessPill readiness={assessment.readiness} />}
        <ValidationBadge entry={e} manifest={item.manifest} />
        <OriginTag item={item} />
      </span>
      {assessment && assessment.readiness !== 'ready' && <ul className="why">{assessment.why.slice(0, 2).map((w, i) => <li key={i}>{w}</li>)}</ul>}
    </button>
  );
}

function Preview({ item, items, assessment }: { item: CatalogItem; items: CatalogItem[]; assessment?: Assessment }) {
  const e = item.entry;
  const m = item.manifest;
  const onHand = useInventory((s) => s.apparatus);
  const toggle = useInventory((s) => s.toggleApparatus);
  const extras = extraApparatus(m?.apparatus.objects ?? []);
  const fileName = `${e.id}-${e.version}.tgpkg`;

  return (
    <div className="card stack">
      <div>
        <span className="muted small">v{e.version}</span>
        <h2 style={{ marginTop: 4 }}>{e.question}</h2>
        <p className="small muted" style={{ margin: 0 }}>{e.summary}</p>
      </div>
      <div className="row">
        <ValidationBadge entry={e} manifest={m} />
        <OriginTag item={item} />
      </div>
      {assessment && (
        <div>
          <ReadinessPill readiness={assessment.readiness as Readiness} />
          <ul className="why">{assessment.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}
      {m && (
        <section>
          <h3>Needs</h3>
          <ul className="why" style={{ color: 'var(--sp-text)' }}>
            {m.apparatus.requires.map((r) => (
              <li key={r.id}>
                <span className="mono">{r.accepts.join(' | ')}</span>
                {r.minRateHz ? ` ≥ ${r.minRateHz} Hz` : ''} <span className="muted">· {r.why}</span>
              </li>
            ))}
          </ul>
          {extras.length > 0 && (
            <div className="row" style={{ marginTop: 8 }}>
              {extras.map((o) => (
                <label key={o} className="check small">
                  <input type="checkbox" checked={onHand.includes(o.toLowerCase())} onChange={() => toggle(o)} /> {o}
                </label>
              ))}
            </div>
          )}
        </section>
      )}
      <div className="row">
        <Link className="btn btn-primary" to={`/lab/${encodeURIComponent(e.id)}`}>Open in Lab</Link>
        <Link className="btn" to={`/studio/${encodeURIComponent(e.id)}?fork=${encodeURIComponent(e.version)}`}>Fork in Studio</Link>
        {item.packageUrl && <a className="btn" href={item.packageUrl} download={fileName}>Download</a>}
        {item.origin === 'installed' && <button onClick={() => void removeInstalled(item.key.replace(/^installed:/, ''))}>Remove</button>}
      </div>
      <p className="small muted" style={{ margin: 0 }}>{e.authors.join(', ')} · {e.license}</p>
      <Lineage item={item} items={items} />
    </div>
  );
}
