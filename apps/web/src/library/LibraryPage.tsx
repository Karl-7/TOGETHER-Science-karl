import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ValidationStatus, type Readiness } from '@together/protocol';
import { useCatalog, removeInstalled, type CatalogItem, type InstallSource } from './data/catalog';
import { forkPackage } from './data/packages';
import { newerThan, useShared, type PublishedPackage } from './data/shared';
import { studioDraftUrl } from './data/studio';
import { useCurrentWorkspace } from './data/workspaces';
import { useInventory, useRegistry } from './data/inventory';
import { useConnectedModule, useMyStation, useReadiness } from './data/useReadiness';
import { extraApparatus, READINESS_LABEL, type Assessment, type StationKind } from './data/readiness';
import { Empty, ReadinessPill, Space, ValidationBadge } from './ui';
import { ImportPackage } from './ImportPackage';
import { Lineage } from './Lineage';
import { WorkspaceBar } from './Workspaces';
import { ShareInstall, shareLink } from './ShareInstall';
import { ForkHere, PublishControls, SharedCatalogList, VersionStatus } from './Distribution';

const DURATIONS = [15, 30, 45, 60];

export default function LibraryPage() {
  const catalog = useCatalog();
  const registry = useRegistry();
  const station = useMyStation();
  const connected = useConnectedModule();
  const setStation = useInventory((s) => s.setStation);
  const readiness = useReadiness(catalog.items, station);
  const shared = useShared();
  const ws = useCurrentWorkspace();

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
  const installed = catalog.items.filter((i) => i.origin === 'installed');
  const installedKeys = useMemo(() => new Set(installed.map((i) => `${i.entry.id}@${i.entry.version}`)), [installed]);
  const installedIds = useMemo(() => new Map(installed.map((i) => [i.entry.id, i.entry.version])), [installed]);

  return (
    <Space title="Library" wide>
      <WorkspaceBar />
      <ShareInstall installedKeys={installedKeys} onInstalled={setSelected} />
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
            <EntryCard key={item.key} item={item} published={shared.packages} installedKeys={installedKeys} assessment={readiness.get(item.key)} selected={item.key === selected} onSelect={() => setSelected(item.key)} />
          ))}
        </div>
        <aside className="pane-side stack">
          {current ? (
            <Preview key={current.key} item={current} items={catalog.items} published={shared.packages} installedKeys={installedKeys} assessment={readiness.get(current.key)} onSelect={setSelected} />
          ) : (
            <div className="card muted small">Select an experiment to preview it.</div>
          )}
          <div className="card stack">
            <h2>Shared catalog</h2>
            <SharedCatalogList published={shared.packages} installedKeys={installedKeys} installedIds={installedIds} onSelect={setSelected} />
          </div>
          <div className="card stack">
            <h2>Add to {ws.name}</h2>
            <ImportPackage installedKeys={installedKeys} onInstalled={setSelected} />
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

const ORIGIN_TEXT: Record<InstallSource, string> = {
  file: 'From file',
  catalog: 'From catalog',
  link: 'From link',
  fork: 'Fork',
  version: 'New version',
  studio: 'From Studio',
};

function OriginTag({ item }: { item: CatalogItem }) {
  return <span className="tag">{item.origin === 'project' ? 'Project example' : ORIGIN_TEXT[item.installed?.source ?? 'file']}</span>;
}

/** Update and withdrawal flags for an installed package. */
function DistributionTags({ item, published, installedKeys }: { item: CatalogItem; published: PublishedPackage[]; installedKeys: Set<string> }) {
  if (item.origin !== 'installed') return null;
  const e = item.entry;
  const latest = newerThan(published, e.id, e.version);
  const newer = latest && !installedKeys.has(latest.key) ? latest : undefined;
  const withdrawn = published.find((p) => p.key === `${e.id}@${e.version}`)?.withdrawn;
  return (
    <>
      {withdrawn && <span className="pill flag-bad"><span aria-hidden="true">!</span> Withdrawn</span>}
      {newer && <span className="pill flag-update"><span aria-hidden="true">↑</span> Update available: {newer.manifest.version}</span>}
    </>
  );
}

function EntryCard({ item, published, installedKeys, assessment, selected, onSelect }: { item: CatalogItem; published: PublishedPackage[]; installedKeys: Set<string>; assessment?: Assessment; selected: boolean; onSelect: () => void }) {
  const e = item.entry;
  return (
    <button className="card entry" aria-pressed={selected} onClick={onSelect}>
      <span className="muted small">{e.family}{e.durationMin ? ` · ${e.durationMin} min` : ''}</span>
      <p className="q">{e.question}</p>
      <span className="meta">
        {assessment && <ReadinessPill readiness={assessment.readiness} />}
        <ValidationBadge entry={e} manifest={item.manifest} />
        <OriginTag item={item} />
        {item.origin === 'installed' && <span className="tag">v{e.version}</span>}
        <DistributionTags item={item} published={published} installedKeys={installedKeys} />
      </span>
      {assessment && assessment.readiness !== 'ready' && <ul className="why">{assessment.why.slice(0, 2).map((w, i) => <li key={i}>{w}</li>)}</ul>}
    </button>
  );
}

function Preview({ item, items, published, installedKeys, assessment, onSelect }: { item: CatalogItem; items: CatalogItem[]; published: PublishedPackage[]; installedKeys: Set<string>; assessment?: Assessment; onSelect: (key: string) => void }) {
  const ws = useCurrentWorkspace();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const linkSource = item.installed?.sourceUrl ?? (item.origin === 'project' ? item.packageUrl : undefined);
  const link = linkSource ? shareLink(linkSource) : undefined;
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
        {item.origin === 'project' ? (
          <Link className="btn btn-primary" to={`/lab/${encodeURIComponent(e.id)}`}>Open in Lab</Link>
        ) : (
          m && <button className="btn-primary" type="button" onClick={() => { studioDraftUrl(m); navigate(`/lab/${encodeURIComponent(e.id)}?draft=1`); }}>Open in Lab</button>
        )}
        {m && (
          <button
            type="button"
            onClick={async () => {
              const f = await forkPackage(m, item.installed?.bytes, ws.name, item.installed?.publisher, {});
              navigate(studioDraftUrl(f.manifest));
            }}
          >
            Fork in Studio
          </button>
        )}
        <ForkHere item={item} onForked={onSelect} />
        <Link className="btn" to={`/setup/${encodeURIComponent(e.id)}`}>Print setup card</Link>
        {item.packageUrl && <a className="btn" href={item.packageUrl} download={fileName}>Download</a>}
        {item.origin === 'installed' && <button type="button" onClick={() => void removeInstalled(item.key.replace(/^installed:/, ''))}>Remove</button>}
      </div>
      {link && (
        <div className="share-link">
          <label className="grow">
            Share link
            <input readOnly value={link} onFocus={(ev) => ev.currentTarget.select()} />
          </label>
          <button type="button" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
      )}
      <VersionStatus item={item} published={published} installedKeys={installedKeys} />
      <p className="small muted" style={{ margin: 0 }}>{e.authors.join(', ')} · {e.license}</p>
      <PublishControls item={item} published={published} onSelect={onSelect} />
      <Lineage item={item} items={items} published={published} />
    </div>
  );
}
