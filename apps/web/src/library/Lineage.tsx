// Parent -> fork chain for one experiment, with who wrote and who published each step, and a
// semantic diff against the direct parent. Parents are looked up in this workspace's library and
// in the shared local catalog.
import { useMemo } from 'react';
import type { ExperimentManifest } from '@together/protocol';
import type { CatalogItem } from './data/catalog';
import { diffManifests } from './data/packages';
import type { PublishedPackage } from './data/shared';
import { DiffList } from './Distribution';

interface Node { manifest: ExperimentManifest; publisher?: string; here: boolean }

function find(id: string, version: string, items: CatalogItem[], published: PublishedPackage[]): Node | undefined {
  const local = items.filter((i) => i.entry.id === id && i.entry.version === version && i.manifest);
  const pick = local.find((i) => i.origin === 'installed') ?? local[0];
  const pub = published.find((p) => p.key === `${id}@${version}`);
  if (pick?.manifest) return { manifest: pick.manifest, publisher: pick.installed?.publisher ?? pub?.publisher.name, here: true };
  if (pub) return { manifest: pub.manifest, publisher: pub.publisher.name, here: false };
  return undefined;
}

export function Lineage({ item, items, published }: { item: CatalogItem; items: CatalogItem[]; published: PublishedPackage[] }) {
  const chain = useMemo(() => {
    const out: (Node | { missing: { id: string; version: string } })[] = [];
    let ref = item.manifest?.provenance.parent;
    for (let depth = 0; ref && depth < 5; depth++) {
      const n = find(ref.id, ref.version, items, published);
      if (!n) {
        out.unshift({ missing: ref });
        break;
      }
      out.unshift(n);
      ref = n.manifest.provenance.parent;
    }
    return out;
  }, [item, items, published]);
  const direct = chain.at(-1);
  const diff = useMemo(
    () => (direct && 'manifest' in direct && item.manifest ? diffManifests(direct.manifest, item.manifest) : undefined),
    [direct, item.manifest],
  );
  const forks = items.filter((i) => i.manifest?.provenance.parent?.id === item.entry.id && i.manifest.provenance.parent.version === item.entry.version);
  if (!chain.length && !forks.length) return null;

  return (
    <section>
      <h3>Lineage</h3>
      <ol className="chain">
        {chain.map((n, i) =>
          'missing' in n ? (
            <li key={i}>
              <span className="mono">{n.missing.id}</span> {n.missing.version} <span className="muted">(not available here)</span>
            </li>
          ) : (
            <li key={i}>
              <strong>{n.manifest.title}</strong> {n.manifest.version}
              <span className="small muted block">
                by {n.manifest.provenance.authors.join(', ')}
                {n.publisher && !n.manifest.provenance.authors.includes(n.publisher) ? ` · published by ${n.publisher}` : ''}
                {!n.here ? ' · in the shared catalog' : ''}
              </span>
            </li>
          ),
        )}
        {chain.length > 0 && item.manifest && (
          <li aria-current="true">
            <strong>{item.entry.title}</strong> {item.entry.version}
            <span className="small muted block">by {item.entry.authors.join(', ')}</span>
          </li>
        )}
      </ol>
      {diff && (
        <div style={{ marginTop: 8 }}>
          <h3>Changes from parent</h3>
          <DiffList diff={diff} />
          {item.manifest?.provenance.changelog.slice(-1).map((c) => <p key={c.version} className="small muted" style={{ margin: '6px 0 0' }}>{c.note}</p>)}
        </div>
      )}
      {forks.length > 0 && (
        <ul className="lineage" style={{ marginTop: 8 }}>
          {forks.map((f) => (
            <li key={f.key}>
              Fork: <strong>{f.entry.title}</strong> {f.entry.version} <span className="muted">by {f.entry.authors.join(', ')}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
