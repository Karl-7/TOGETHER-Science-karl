// Parent -> fork chain for one experiment, with a compact semantic diff against its parent.
import { useEffect, useState } from 'react';
import type { ExperimentManifest } from '@together/protocol';
import type { CatalogItem } from './data/catalog';
import { diffManifestsLocal } from './data/readiness';
import { tryCall } from './data/optional';

function summarise(change: unknown): string {
  if (typeof change === 'string') return change;
  const c = change as { summary?: string; message?: string; kind?: string; path?: string };
  return c.summary ?? c.message ?? ([c.kind, c.path].filter(Boolean).join(' ') || JSON.stringify(change));
}

function useDiff(parent?: ExperimentManifest, child?: ExperimentManifest): string[] | undefined {
  const [changes, setChanges] = useState<string[]>();
  useEffect(() => {
    if (!parent || !child) return setChanges(undefined);
    let live = true;
    tryCall<unknown>('library', 'diffManifests', parent, child).then((r) => {
      if (!live) return;
      const list = Array.isArray(r) ? r : Array.isArray((r as { changes?: unknown[] })?.changes) ? (r as { changes: unknown[] }).changes : undefined;
      setChanges((list ?? diffManifestsLocal(parent, child)).map(summarise));
    });
    return () => {
      live = false;
    };
  }, [parent, child]);
  return changes;
}

export function Lineage({ item, items }: { item: CatalogItem; items: CatalogItem[] }) {
  const parentRef = item.manifest?.provenance.parent;
  const parent = parentRef && items.find((i) => i.entry.id === parentRef.id && i.entry.version === parentRef.version);
  const forks = items.filter((i) => i.manifest?.provenance.parent?.id === item.entry.id);
  const changes = useDiff(parent ? parent.manifest : undefined, item.manifest);
  if (!parentRef && !forks.length) return null;

  return (
    <section>
      <h3>Lineage</h3>
      <ul className="lineage">
        {parentRef && (
          <li>
            Forked from <strong>{parent?.entry.title ?? parentRef.id}</strong> {parentRef.version}
            {!parent && <span className="muted"> (not in this library)</span>}
            {changes && (
              <ul className="why">
                {changes.length ? changes.slice(0, 8).map((c, i) => <li key={i}>{c}</li>) : <li>No semantic changes.</li>}
              </ul>
            )}
          </li>
        )}
        {forks.map((f) => (
          <li key={f.key}>
            Fork: <strong>{f.entry.title}</strong> {f.entry.version} <span className="muted">by {f.entry.authors.join(', ')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
