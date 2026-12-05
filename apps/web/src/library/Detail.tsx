// One package: the scientific question, what it needs, where it came from, how far it has been
// validated, and one action that fits its state. Secondary actions stay quiet; package management
// (fork, publish, withdraw, remove) sits in its own disclosure.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Download, Link2, Printer, Shuffle } from 'lucide-react';
import { Button, ButtonLink, Disclosure } from '../design';
import { removeInstalled, type CatalogItem } from './data/catalog';
import { forkPackage } from './data/packages';
import type { PublishedPackage } from './data/shared';
import { studioDraftUrl } from './data/studio';
import { labHref } from './data/manifests';
import { useCurrentWorkspace } from './data/workspaces';
import { useInventory } from './data/inventory';
import { extraApparatus, type Assessment, type StationKind } from './data/readiness';
import { shareLink } from './ShareInstall';
import { ForkHere, PublishControls, VersionStatus } from './Distribution';
import { Lineage } from './Lineage';
import { durationText, ageText, fitOf, MODE_LABEL, originText, StatusMark, topicLabel, type Evidence } from './status';

interface Props {
  item: CatalogItem;
  items: CatalogItem[];
  published: PublishedPackage[];
  installedKeys: Set<string>;
  assessment?: Assessment;
  evidence: Evidence;
  station: StationKind;
  moduleName: (id: string) => string;
  onSelect: (key: string) => void;
  /** Phones: the detail replaces the list and offers a way back. */
  onBack?: () => void;
}

/** "Open in Lab" opens exactly this package: id, pinned version and where it lives (built in or this workspace). */
export function useOpenInLab(item: CatalogItem): () => void {
  const navigate = useNavigate();
  return () => navigate(labHref(item.ref));
}

export function Detail({ item, items, published, installedKeys, assessment, evidence, station, moduleName, onSelect, onBack }: Props) {
  const ws = useCurrentWorkspace();
  const navigate = useNavigate();
  const openInLab = useOpenInLab(item);
  const onHand = useInventory((s) => s.apparatus);
  const toggle = useInventory((s) => s.toggleApparatus);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'manual'>('idle');
  const [remixError, setRemixError] = useState<string>();
  const e = item.entry;
  const m = item.manifest;
  const extras = new Set(extraApparatus(m?.apparatus.objects ?? []));
  const linkSource = item.installed?.sourceUrl ?? (item.origin === 'project' ? item.packageUrl : undefined);
  const link = linkSource ? shareLink(linkSource) : undefined;
  const withdrawn = e.validation === 'withdrawn' || published.some((p) => p.key === `${e.id}@${e.version}` && p.withdrawn);
  const fit = fitOf(assessment, station, moduleName);
  const why = assessment && assessment.readiness !== 'ready' ? assessment.why : [];

  async function remix() {
    if (!m) return;
    try {
      const f = await forkPackage(m, item.installed?.bytes, ws.name, item.installed?.publisher, {});
      navigate(studioDraftUrl(f.manifest));
    } catch (err) {
      setRemixError((err as Error).message);
    }
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopy('copied');
    } catch {
      setCopy('manual');
    }
  }

  const facts = [topicLabel(e.family), ageText(m), durationText(e, m, true), MODE_LABEL[e.mode]].filter(Boolean);

  return (
    <article className="lib-detail" aria-labelledby="lib-detail-q">
      {onBack && (
        <button type="button" className="lib-back" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" /> Library
        </button>
      )}
      <header className="lib-detail__head">
        <p className="lib-kicker">{facts.join(' · ')}</p>
        <h2 id="lib-detail-q" className="lib-detail__q">{e.question}</h2>
        {e.summary && <p className="lib-detail__summary">{e.summary}</p>}
      </header>

      {item.problem && !m && (
        <p className="lib-notice lib-notice--bad" role="alert">This package cannot be opened: {item.problem.message}</p>
      )}
      <VersionStatus item={item} published={published} installedKeys={installedKeys} />

      <div className="lib-primary">
        {withdrawn ? (
          <Button variant="primary" size="lg" onClick={() => void remix()} disabled={!m} icon={<Shuffle size={18} />}>Remix in Studio</Button>
        ) : (
          <Button variant="primary" size="lg" onClick={openInLab} disabled={!m && item.origin !== 'project'}>Open in Lab</Button>
        )}
      </div>
      <div className="lib-actions">
        <ul className="lib-quiet" aria-label="More actions">
          {withdrawn ? (
            <li><button type="button" className="lib-q" onClick={openInLab}>Open pinned version</button></li>
          ) : (
            m && <li><button type="button" className="lib-q" onClick={() => void remix()}><Shuffle size={16} aria-hidden="true" /> Remix</button></li>
          )}
          <li><ButtonLink variant="quiet" size="sm" to={`/setup/${encodeURIComponent(e.id)}`} icon={<Printer size={16} />}>Setup card</ButtonLink></li>
          {item.packageUrl && (
            <li>
              <a className="ts-btn ts-btn--quiet ts-btn--sm" href={item.packageUrl} download={`${e.id}-${e.version}.tgpkg`}>
                <span className="ts-btn__icon" aria-hidden="true"><Download size={16} /></span>Download
              </a>
            </li>
          )}
          {link && <li><button type="button" className="lib-q" onClick={() => void copyLink()}><Link2 size={16} aria-hidden="true" /> {copy === 'copied' ? 'Link copied' : 'Copy share link'}</button></li>}
        </ul>
        {copy === 'manual' && link && (
          <label className="lib-field lib-sharelink">
            Share link
            <input readOnly value={link} onFocus={(ev) => ev.currentTarget.select()} autoFocus />
          </label>
        )}
        {remixError && <p className="lib-reject" role="alert">{remixError}</p>}
      </div>

      <dl className="lib-facts">
        <div>
          <dt>Validation</dt>
          <dd>
            <StatusMark tone={evidence.tone}>{evidence.label}</StatusMark>
            <span className="lib-facts__more">
              {evidence.detail}
              {evidence.href && <> <a href={evidence.href} target="_blank" rel="noreferrer">Evidence</a></>}
            </span>
          </dd>
        </div>
        {fit && (
          <div>
            <dt>{station === 'connected' ? 'Instrument' : 'Your kit'}</dt>
            <dd>
              <StatusMark tone={fit.tone}>{fit.label}</StatusMark>
              {why.length > 0 && <ul className="lib-why">{why.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            </dd>
          </div>
        )}
        <div>
          <dt>Source</dt>
          <dd>
            {originText(item)}{item.origin === 'installed' ? `, version ${e.version}` : ''}
            <span className="lib-facts__more">{e.authors.join(', ')} · {e.license}</span>
          </dd>
        </div>
      </dl>

      {m && (
        <section className="lib-section" aria-labelledby="lib-needs">
          <h3 id="lib-needs">What you need</h3>
          <ul className="lib-needs">
            {m.apparatus.objects.map((o) =>
              extras.has(o) ? (
                <li key={o}>
                  <label className="lib-check">
                    <input type="checkbox" checked={onHand.includes(o.toLowerCase())} onChange={() => toggle(o)} />
                    <span>{o}</span>
                  </label>
                </li>
              ) : (
                <li key={o} className="lib-needs__inst"><span>{o}</span></li>
              ),
            )}
          </ul>
          {extras.size > 0 && <p className="lib-hint">Tick what you have; readiness updates.</p>}
          {m.apparatus.setup.length > 0 && (
            <Disclosure className="lib-disclosure" summary="Setup steps" meta={m.apparatus.setup.length}>
              <ol className="lib-steps">{m.apparatus.setup.map((s) => <li key={s.id}>{s.text}</li>)}</ol>
            </Disclosure>
          )}
          <Disclosure className="lib-disclosure" summary="Sensor requirements">
            <ul className="lib-reqs">
              {m.apparatus.requires.map((r) => (
                <li key={r.id}>
                  <span className="mono">{r.accepts.join(' or ')}</span>
                  {r.minRateHz ? <span className="tnum"> at {r.minRateHz} Hz or faster</span> : null}
                  {r.why && <span className="lib-facts__more">{r.why}</span>}
                </li>
              ))}
            </ul>
          </Disclosure>
        </section>
      )}

      <Lineage item={item} items={items} published={published} />

      {m && (
        <Disclosure className="lib-disclosure lib-manage" summary="Fork, publish or remove">
          <div className="lib-manage__body">
            <div className="lib-manage__row">
              <ForkHere item={item} onForked={onSelect} />
            </div>
            <PublishControls item={item} published={published} onSelect={onSelect} />
            {item.origin === 'installed' && (
              <div className="lib-danger">
                <Button variant="quiet" size="sm" className="lib-remove" onClick={() => void removeInstalled(item.key.replace(/^installed:/, '')).then(() => onBack?.())}>
                  Remove from {ws.name}
                </Button>
              </div>
            )}
          </div>
        </Disclosure>
      )}
    </article>
  );
}
