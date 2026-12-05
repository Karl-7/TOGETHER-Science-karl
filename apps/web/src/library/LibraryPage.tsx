import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ValidationStatus } from '@together/protocol';
import { EmptyState, Button } from '../design';
import { useCompact } from '../design/media';
import { useStation as useConnection } from '../state';
import { useCatalog, type CatalogItem } from './data/catalog';
import { useShared, newerThan, type PublishedPackage } from './data/shared';
import { useCurrentWorkspace } from './data/workspaces';
import { useInventory, useRegistry } from './data/inventory';
import { useConnectedModule, useMyStation, useReadiness } from './data/useReadiness';
import type { Assessment, StationKind } from './data/readiness';
import { WorkspaceBar } from './Workspaces';
import { ShareInstall } from './ShareInstall';
import { SharedCatalogList } from './Distribution';
import { ImportButton, ImportNotice, useImporter, useStudioSaved } from './ImportPackage';
import { Filters, NO_FILTERS, type FilterState } from './Filters';
import { Detail } from './Detail';
import { evidenceOf, fitOf, inheritsHardwareClaim, metaLine, originText, StatusMark, topicLabel, type Evidence } from './status';
import './spaces.css';
import './library.css';

const BLOCKED = new Set(['missing-module', 'invalid', 'rehearsal-only']);

export default function LibraryPage() {
  const catalog = useCatalog();
  const registry = useRegistry();
  const station = useMyStation();
  const connected = useConnectedModule();
  const setStation = useInventory((s) => s.setStation);
  const readiness = useReadiness(catalog.items, station);
  const shared = useShared();
  const ws = useCurrentWorkspace();
  const stationHash = useConnection((s) => s.profile?.configurationHash);
  const compact = useCompact();
  const [params, setParams] = useSearchParams();
  const [f, setF] = useState<FilterState>(NO_FILTERS);
  const [dragging, setDragging] = useState(false);
  const pushed = useRef(false);
  const listScroll = useRef(0);

  const selectedKey = params.get('pkg') ?? undefined;
  const select = (key: string | undefined, push = compact) => {
    if (key && compact) listScroll.current = window.scrollY;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (key) next.set('pkg', key);
        else next.delete('pkg');
        return next;
      },
      { replace: !push },
    );
    pushed.current = Boolean(key && push);
  };
  const importer = useImporter((key) => select(key, false));
  const installedKeys = useMemo(() => new Set(catalog.items.filter((i) => i.origin === 'installed').map((i) => `${i.entry.id}@${i.entry.version}`)), [catalog.items]);
  const installedIds = useMemo(() => new Map(catalog.items.filter((i) => i.origin === 'installed').map((i) => [i.entry.id, i.entry.version])), [catalog.items]);
  const studioSaved = useStudioSaved(installedKeys);

  const names = useMemo(() => new Map(registry.map((m) => [m.descriptor.id, m.descriptor.name])), [registry]);
  const moduleName = (id: string) => names.get(id) ?? id;
  const families = useMemo(() => [...new Set(catalog.items.map((i) => i.entry.family))].sort((a, b) => topicLabel(a).localeCompare(topicLabel(b))), [catalog.items]);
  const modes = useMemo(() => [...new Set(catalog.items.map((i) => i.entry.mode))].sort(), [catalog.items]);
  const modules = useMemo(() => registry.filter((m) => m.described).map((m) => ({ id: m.descriptor.id, name: m.descriptor.name })), [registry]);

  const evidence = useMemo(() => {
    const out = new Map<string, Evidence>();
    for (const i of catalog.items) out.set(i.key, evidenceOf(i.entry, i.manifest, stationHash, inheritsHardwareClaim(i, catalog.items, shared.packages)));
    return out;
  }, [catalog.items, shared.packages, stationHash]);

  const visible = catalog.items.filter((i) => {
    const e = i.entry;
    const q = f.q.trim().toLowerCase();
    if (q && !`${e.title} ${e.question} ${e.summary} ${topicLabel(e.family)}`.toLowerCase().includes(q)) return false;
    if (f.family && e.family !== f.family) return false;
    if (f.mode && e.mode !== f.mode) return false;
    if (f.maxMin && (e.durationMin === undefined || e.durationMin > f.maxMin)) return false;
    if (f.validation && e.validation !== f.validation) return false;
    const r = readiness.get(i.key)?.readiness;
    if (f.fit === 'fits' && (!r || BLOCKED.has(r))) return false;
    if (f.fit && f.fit !== 'fits' && r !== f.fit) return false;
    if (f.moduleId) {
      const caps = new Set(registry.find((m) => m.descriptor.id === f.moduleId)?.descriptor.channels.map((c) => c.id));
      const reqs = i.manifest?.apparatus.requires.flatMap((x) => x.accepts) ?? e.requires;
      if (!reqs.some((c) => caps.has(c))) return false;
    }
    return true;
  });

  // Wide screens always show a package beside the list; phones show the list until one is chosen.
  const chosen = catalog.items.find((i) => i.key === selectedKey);
  const current = chosen ?? (compact ? undefined : visible[0]);

  // Back on a phone returns to where the list was.
  const showingDetail = compact && Boolean(chosen);
  useEffect(() => {
    if (compact && !showingDetail) window.scrollTo(0, listScroll.current);
    if (showingDetail) window.scrollTo(0, 0);
  }, [compact, showingDetail]);

  const back = () => {
    if (pushed.current && window.history.length > 1) {
      pushed.current = false;
      window.history.back();
    } else select(undefined, false);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void importer.importFile(file);
  };

  const detail = current && (
    <Detail
      key={current.key}
      item={current}
      items={catalog.items}
      published={shared.packages}
      installedKeys={installedKeys}
      assessment={readiness.get(current.key)}
      evidence={evidence.get(current.key)!}
      station={station.kind}
      moduleName={moduleName}
      onSelect={(k) => select(k, false)}
      onBack={compact ? back : undefined}
    />
  );

  return (
    <main
      className={`sp sp-wide lib${dragging ? ' lib--drop' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={onDrop}
    >
      {!showingDetail && (
        <div className="lib-head">
          <h1>Library</h1>
          <div className="lib-head__tools">
            <WorkspaceBar />
            <ImportButton onFile={(file) => void importer.importFile(file)} />
          </div>
        </div>
      )}

      <ImportNotice result={importer.result} onDismiss={importer.clear} />
      <ShareInstall installedKeys={installedKeys} onInstalled={(k) => select(k, false)} />

      {showingDetail ? (
        detail
      ) : (
        <div className="lib-layout">
          <div className="lib-main">
            <Filters
              value={f}
              onChange={setF}
              count={visible.length}
              total={catalog.items.length}
              families={families}
              modes={modes}
              modules={modules}
              validations={ValidationStatus.options}
              station={station.kind}
              onStation={(s: StationKind) => setStation(s)}
              connectedName={connected?.name}
              compact={compact}
            />

            {catalog.loading ? (
              <p className="lib-loading" role="status">Loading the library…</p>
            ) : !catalog.items.length ? (
              <EmptyState title="No experiments yet">Import a package, or open one from a share link.</EmptyState>
            ) : !visible.length ? (
              <EmptyState
                title={f.q.trim() ? `Nothing matches “${f.q.trim()}”` : 'No experiment matches these filters'}
                action={<Button onClick={() => setF(NO_FILTERS)}>Clear search and filters</Button>}
              >
                Try fewer filters or a shorter search.
              </EmptyState>
            ) : (
              <ul className="lib-list">
                {visible.map((item) => (
                  <li key={item.key}>
                    <Row
                      item={item}
                      published={shared.packages}
                      installedKeys={installedKeys}
                      assessment={readiness.get(item.key)}
                      evidence={evidence.get(item.key)!}
                      station={station.kind}
                      moduleName={moduleName}
                      selected={!compact && item.key === current?.key}
                      onSelect={() => select(item.key)}
                    />
                  </li>
                ))}
              </ul>
            )}

            <section className="lib-shared" aria-labelledby="lib-shared-h">
              <h2 id="lib-shared-h">Shared in this browser</h2>
              <p className="lib-hint">Packages published by workspaces on this device. Install one to pin it in {ws.name}.</p>
              <SharedCatalogList published={shared.packages} installedKeys={installedKeys} installedIds={installedIds} onSelect={(k) => select(k)} />
              {studioSaved.length > 0 && (
                <>
                  <h3>Saved in Studio</h3>
                  <ul className="plain catalog-list">
                    {studioSaved.map((m) => (
                      <li key={`${m.id}@${m.version}`} className="row">
                        <span className="grow"><strong>{m.title}</strong> <span className="muted">{m.version}</span></span>
                        <Button size="sm" onClick={() => void importer.importStudio(m)}>Install</Button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>
          {!compact && <aside className="lib-side" aria-label="Selected experiment">{detail}</aside>}
        </div>
      )}
      {dragging && <div className="lib-dropzone" aria-hidden="true">Drop a .tgpkg package to import it</div>}
    </main>
  );
}

function Row({ item, published, installedKeys, assessment, evidence, station, moduleName, selected, onSelect }: {
  item: CatalogItem;
  published: PublishedPackage[];
  installedKeys: Set<string>;
  assessment?: Assessment;
  evidence: Evidence;
  station: StationKind;
  moduleName: (id: string) => string;
  selected: boolean;
  onSelect: () => void;
}) {
  const e = item.entry;
  const fit = fitOf(assessment, station, moduleName);
  const latest = item.origin === 'installed' ? newerThan(published, e.id, e.version) : undefined;
  const update = latest && !installedKeys.has(latest.key) ? latest.manifest.version : undefined;
  const withdrawn = item.origin === 'installed' && published.some((p) => p.key === `${e.id}@${e.version}` && p.withdrawn);
  return (
    <button type="button" className="lib-row entry" data-entry aria-current={selected ? 'true' : undefined} onClick={onSelect}>
      <span className="lib-row__q">{e.question}</span>
      <span className="lib-row__meta">{metaLine(item)}</span>
      <span className="lib-row__status">
        {fit && <StatusMark tone={fit.tone}>{fit.label}</StatusMark>}
        <StatusMark tone={evidence.tone}>{evidence.label}</StatusMark>
        {item.origin === 'installed' && <span className="lib-row__origin">{originText(item)} · {e.version}</span>}
        {withdrawn && <StatusMark tone="bad">Withdrawn</StatusMark>}
        {update && <StatusMark tone="warn">Update {update}</StatusMark>}
      </span>
    </button>
  );
}
