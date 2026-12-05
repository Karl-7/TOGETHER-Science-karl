// Play one lab full screen. Labs come from this device, the examples, the shared community, or a share link
// that carries the lab.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Copy, Hand, Info, Link2, Star } from 'lucide-react';
import { usePhoneTap } from '../props/phoneNeeds';
import { phoneLikely } from '../player/phoneLikely';
import { Button, ButtonLink, Sheet } from '../design';
import { LabCanvas, writeView3d } from './engine/LabCanvas';
import { approve3d, isApproved3d, waitsForApproval } from './approve3d';
import { GENERIC_3D, LAB_3D, hasLab3D } from './three/registry';
import { QualityPanel, labQuality } from './QualityPanel';
import { AskBar } from './AskBar';
import { CreatorPitch } from './CreatorPitch';
import { WhyPanel } from './WhyPanel';
import { decodeLab, labFromHash, shareUrl } from './share';
import { validateLabSpec, type LabSpec } from './spec';
import { findLab, useCreatorStore, type LabSource } from './store';
import { fetchLab } from './community';
import { useConversation } from './useConversation';
import { FailureNote } from './FailureNote';
import { FirmwareInstall } from '../firmware/FirmwareInstall';
import { Count, LabMenu, useRemixTitle, type MenuExtra } from './LabGallery';
import { useT } from '../i18n';
import { creatorMessages } from './messages';
import './creator.css';
import './gallery.css';

type Loaded = { spec: LabSpec; sources: LabSource[] } | 'loading' | 'missing';

export default function LabPlayerPage() {
  const t = useT(creatorMessages);
  const { labId } = useParams();
  const { hash } = useLocation();
  const mine = useCreatorStore((s) => s.mine);
  const published = useCreatorStore((s) => s.published);
  // A lab already on this device opens on the first frame, so the transition from the list lands on it.
  const [first] = useState(() => (labFromHash(hash) ? null : findLab(labId, { mine, published })));
  const [loaded, setLoaded] = useState<Loaded>(first ? { spec: first.spec, sources: first.sources } : 'loading');
  const [key, setKey] = useState(first ? `id:${labId}` : '');
  /** Ids this page navigated to itself (after a remix), so the open lab is not reloaded. */
  const own = useRef(new Set<string>());
  const opened = useRef(first ? labId : undefined);

  useEffect(() => {
    if (labId && own.current.has(labId)) return;
    if (opened.current !== undefined && opened.current === labId && !labFromHash(hash)) {
      opened.current = undefined;
      return;
    }
    opened.current = undefined;
    let alive = true;
    const packed = labFromHash(hash);
    if (packed) {
      void decodeLab(packed).then((raw) => {
        if (!alive) return;
        const r = raw ? validateLabSpec(raw) : null;
        if (r?.ok) {
          setLoaded({ spec: r.spec, sources: [] });
          setKey(`hash:${packed.slice(0, 24)}`);
        } else setLoaded('missing');
      });
    } else {
      const lab = findLab(labId, { mine, published });
      setKey(`id:${labId}`);
      if (lab) setLoaded({ spec: lab.spec, sources: lab.sources });
      else if (!labId) setLoaded('missing');
      else {
        // Not on this device: ask the shared community.
        setLoaded('loading');
        fetchLab(labId).then(
          (shared) => alive && setLoaded(shared ? { spec: shared.spec, sources: [] } : 'missing'),
          () => alive && setLoaded('missing'),
        );
      }
    }
    return () => {
      alive = false;
    };
    // The store is read once per lab; edits made here are already on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labId, hash]);

  if (loaded === 'loading') {
    return (
      <main className="lv lv--loading" aria-busy="true">
        <span className="visually-hidden">{t('player.opening')}</span>
        <div className="lv-skeleton" aria-hidden="true">
          <span className="lv-skeleton__bar" />
          <span className="lv-skeleton__dock" />
        </div>
      </main>
    );
  }
  if (loaded === 'missing') {
    return (
      <main className="lv lv--empty">
        <div className="lv-missing">
          <h1 className="lv-missing__title">{t('player.missing')}</h1>
          <ButtonLink to="/community" variant="primary">
            {t('player.browse')}
          </ButtonLink>
        </div>
      </main>
    );
  }
  return <Player key={key} initial={loaded} onOwnNavigate={(id) => own.current.add(id)} />;
}

function Player({ initial, onOwnNavigate }: { initial: { spec: LabSpec; sources: LabSource[] }; onOwnNavigate: (id: string) => void }) {
  const t = useT(creatorMessages);
  const navigate = useNavigate();
  const { labId } = useParams();
  const { hash } = useLocation();
  const role = useCreatorStore((s) => s.role);
  const isMine = useCreatorStore((s) => s.mine.some((l) => l.spec.id === initial.spec.id));
  const conv = useConversation(initial);
  const [why, setWhy] = useState(false);
  const [pitch, setPitch] = useState(false);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const ownId = useRef<string | null>(isMine ? initial.spec.id : null);
  const spec = conv.shown ?? initial.spec;

  // Stars: a lab opened by id can be starred; shared labs keep the shared count.
  const starId = labFromHash(hash) ? undefined : labId;
  const voted = useCreatorStore((s) => !!(starId && s.votes[starId]));
  const shared = useCreatorStore((s) => (starId ? s.server.find((l) => l.id === starId)?.stars : undefined));
  const stars = shared ?? (voted ? 1 : 0);
  const star = useCreatorStore((s) => s.star);
  const [pop, setPop] = useState(0);
  const onServer = useCreatorStore((s) => !!starId && s.server.some((l) => l.id === starId));
  const remixOf = useCreatorStore((s) =>
    starId ? (s.server.find((l) => l.id === starId)?.remixOf ?? s.mine.find((l) => l.spec.id === starId)?.remixOf) : undefined,
  );
  const remixed = useRemixTitle(remixOf);
  const remix = useCreatorStore((s) => s.remix);
  useEffect(() => {
    const s = useCreatorStore.getState();
    if (s.serverStatus === 'idle') void s.loadServer();
  }, []);

  // Every finished change is kept: on my own lab it updates the lab, on any other lab it becomes my remix.
  const lastSaved = useRef(conv.spec);
  useEffect(() => {
    const s = conv.spec;
    if (!s || s === lastSaved.current) return;
    lastSaved.current = s;
    const store = useCreatorStore.getState();
    if (ownId.current) {
      store.saveLab({ ...s, id: ownId.current }, conv.sources);
      return;
    }
    const id = store.remix(s, conv.sources);
    ownId.current = id;
    onOwnNavigate(id);
    navigate(`/lab/${encodeURIComponent(id)}`, { replace: true });
  }, [conv.spec, conv.sources, navigate, onOwnNavigate]);

  const ask = (text: string) => {
    if (role !== 'creator') {
      setPitch(true);
      return;
    }
    void conv.ask(text);
  };

  const share = async () => {
    const url = await shareUrl(conv.spec ?? initial.spec);
    try {
      await navigator.clipboard.writeText(url);
      setCopied('copied');
    } catch {
      try {
        await navigator.share?.({ title: spec.title, url });
        setCopied('idle');
        return;
      } catch {
        setCopied('failed');
      }
    }
    window.setTimeout(() => setCopied('idle'), 2200);
  };

  const title = spec.title || t('player.untitled');
  // The Lab Standard, worked out here so every lab shows it the same way, wherever it came from.
  const quality = useMemo(() => labQuality(conv.spec ?? initial.spec), [conv.spec, initial.spec]);
  // A 3D view for every lab: a hand-built scene where one exists, otherwise the lab's own objects in the 3D studio.
  // The teacher's own lab stays in 2D until they say the demo is good.
  const [approved, setApproved] = useState(() => isApproved3d(spec.id));
  const [later, setLater] = useState(false);
  const asking = waitsForApproval(!!ownId.current, approved);
  const view3d = asking ? undefined : hasLab3D(spec.id) ? LAB_3D[spec.id] : GENERIC_3D;
  const yes = () => {
    approve3d(spec.id);
    writeView3d(true);
    setApproved(true);
  };
  const notYet = () => {
    setLater(true);
    document.querySelector<HTMLTextAreaElement>('.lv-dock textarea')?.focus();
  };
  const hasWhy = !!spec.why || spec.facts.length > 0;
  const canRemix = role === 'creator' && !ownId.current;
  const doRemix = () => {
    const id = remix(conv.spec ?? initial.spec, conv.sources);
    navigate(`/lab/${encodeURIComponent(id)}`);
  };
  // On phones Why and Remix move into the More menu so the title keeps its room.
  const extras: MenuExtra[] = [
    ...(hasWhy ? [{ label: t('action.why'), icon: <Info size={16} strokeWidth={1.75} aria-hidden="true" />, onSelect: () => setWhy(true) }] : []),
    ...(canRemix ? [{ label: t('player.remix'), icon: <Copy size={16} strokeWidth={1.75} aria-hidden="true" />, onSelect: doRemix }] : []),
  ];

  return (
    <main className="lv">
      <div className="lv-stage" data-building={conv.busy || undefined}>
        <LabCanvas spec={spec} className="lv-lab" board view3d={view3d} />
        <header className="lv-bar">
          <div className="lv-group lv-group--start">
            <Link to="/community" className="lv-btn" aria-label={t('player.back')}>
              <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <div className="lv-titles">
              <h1 className="lv-title" title={title}>
                {title}
              </h1>
              {remixed && <p className="lv-sub">{t('player.remixOf', { title: remixed })}</p>}
              {quality && <QualityPanel report={quality} className="qp--bar" />}
            </div>
          </div>
          <div className="lv-group">
            <PhoneTap />
            <FirmwareInstall className="lv-btn" iconOnly />
            {hasWhy && (
              <button type="button" className="lv-btn lv-wide" aria-label={t('action.why')} title={t('action.why')} onClick={() => setWhy(true)}>
                <Info size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
            {starId && (
              <button
                type="button"
                className="lv-btn lv-btn--count lv-star lb-star"
                aria-pressed={voted}
                aria-label={t(voted ? 'gallery.unstar' : 'gallery.star', { title })}
                data-pop={pop > 0 || undefined}
                onClick={() => {
                  if (!voted) setPop((n) => n + 1);
                  void star(starId);
                }}
              >
                <span key={pop} className="lb-star__icon" aria-hidden="true">
                  <Star size={18} strokeWidth={1.75} fill={voted ? 'currentColor' : 'none'} />
                </span>
                {stars > 0 && (
                  <span aria-hidden="true">
                    <Count value={stars} />
                  </span>
                )}
              </button>
            )}
            {canRemix && (
              <button type="button" className="lv-btn lv-wide" aria-label={t('player.remix')} title={t('player.remix')} onClick={doRemix}>
                <Copy size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
            {(onServer || extras.length > 0) && (
              <span className={onServer ? undefined : 'lv-narrow'}>
                <LabMenu id={onServer ? starId : undefined} title={title} className="lv-btn" extra={extras} onDeleted={() => navigate('/community')} />
              </span>
            )}
            <button type="button" className="lv-btn lv-btn--label" onClick={() => void share()}>
              {copied === 'copied' ? <Check size={18} strokeWidth={1.75} aria-hidden="true" /> : <Link2 size={18} strokeWidth={1.75} aria-hidden="true" />}
              <span className="lv-btn__text" aria-live="polite">
                {copied === 'copied' ? t('player.copied') : copied === 'failed' ? t('action.copyFailed') : t('player.share')}
              </span>
            </button>
          </div>
        </header>
      </div>

      <div className="lv-dock">
        {conv.failure && <FailureNote failure={conv.failure} onDismiss={conv.dismiss} />}
        {quality && <QualityPanel report={quality} className="qp--dock" />}
        {asking && !later && !conv.busy && (
          <div className="lv-approve" role="group" aria-label={t('approve.question')}>
            <p className="lv-approve__q">{t('approve.question')}</p>
            <Button size="sm" variant="primary" onClick={yes}>
              {t('approve.yes')}
            </Button>
            <Button size="sm" variant="secondary" onClick={notYet}>
              {t('approve.notYet')}
            </Button>
          </div>
        )}
        <AskBar
          onAsk={ask}
          busy={conv.busy}
          status={conv.status}
          onCancel={conv.cancel}
          onUndo={role === 'creator' ? conv.undo : undefined}
          canUndo={conv.canUndo}
          placeholder={t('studio.askChange')}
        />
      </div>

      <WhyPanel open={why} onClose={() => setWhy(false)} spec={conv.spec ?? initial.spec} sources={conv.sources} />
      <Sheet open={pitch} onClose={() => setPitch(false)} title={t('pitch.title')} desktop="dialog" size="sm">
        <CreatorPitch compact onDone={() => setPitch(false)} />
      </Sheet>
    </main>
  );
}

/** Shown while the phone needs a tap to share its motion sensor or microphone. */
function PhoneTap() {
  const t = useT(creatorMessages);
  const tap = usePhoneTap();
  if (!tap.visible || !phoneLikely()) return null;
  return (
    <button type="button" className="lv-btn lv-btn--label lv-btn--tap" onClick={() => void tap.request()}>
      <Hand size={18} strokeWidth={1.75} aria-hidden="true" />
      <span>{t('player.usePhone')}</span>
    </button>
  );
}
