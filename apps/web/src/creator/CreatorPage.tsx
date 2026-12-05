// Build a lab by describing it, then shape it by asking for changes. Creators only; others see the pitch.
// A new lab starts as a conversation with the lab assistant (replies read aloud) that settles which modules go in
// which port; "Open the lab" builds it, saves it and opens it in the lab player.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from 'zustand';
import { ArrowUpRight, Check, ExternalLink, Info, Link2, MoreHorizontal, PencilLine, Redo2, Undo2 } from 'lucide-react';
import { Button, IconButton, Sheet, prefersReducedMotion, useCompact } from '../design';
import { LabCanvas, LabPreview } from './engine/LabCanvas';
import { AskBar } from './AskBar';
import { CreatorPitch } from './CreatorPitch';
import { FailureNote } from './FailureNote';
import { Safe } from '../course/Safe';
import { WhyPanel } from './WhyPanel';
import { validateLabSpec, type LabControl, type LabReadout, type LabSpec } from './spec';
import { findLab, useCreatorStore, type LabSource } from './store';
import { FEATURED_LABS } from './featured';
import { useConversation, type Turn } from './useConversation';
import { createLab, requestPlan } from './api';
import { createPlanFlow } from './planFlow';
import { PlanChat } from './PlanChat';
import { useSpeak } from './useSpeak';
import { shareUrl } from './share';
import { cachedLab, canEditLab, CommunityError, publishLab, updateLab } from './community';
import { StageFx, TypedText } from './StageFx';
import { QualityPanel } from './QualityPanel';
import type { QualityReport } from './api';
import { useT } from '../i18n';
import { creatorMessages, useRuntimeText } from './messages';
import './creator.css';
import './hero3d.css';

export const EXAMPLE_PROMPTS = [
  'The magnetic field between two magnets',
  'A louder sound makes a bigger wave',
  'Planets orbit faster closer to the sun',
  'A longer pendulum swings more slowly',
];

/** Labs with a photoreal 3D view, shown where Create starts. */
const HERO_3D = ['pendulum-length-and-period', 'magnetic-field-of-a-bar-magnet', 'pouring-liquids-of-different-density'];

function Hero3D() {
  const t = useT(creatorMessages);
  const labs = HERO_3D.map((id) => findLab(id)?.spec).filter((s): s is LabSpec => !!s);
  if (!labs.length) return null;
  return (
    <section className="cr-3d" aria-labelledby="cr-3d-title">
      <h2 id="cr-3d-title" className="cr-3d__title">
        {t('hero3d.title')}
      </h2>
      <ul className="cr-3d__list">
        {labs.map((l) => (
          <li key={l.id}>
            <Link
              to={`/lab/${encodeURIComponent(l.id)}`}
              className="cr-3d__card"
            >
              <span className="cr-3d__thumb" aria-hidden="true">
                <img src={`/labs3d/${l.id}.jpg`} alt="" loading="lazy" decoding="async" />
              </span>
              <span className="cr-3d__name">{l.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function CreatorPage() {
  const role = useCreatorStore((s) => s.role);
  if (role !== 'creator') {
    return (
      <main className="cr cr--pitch">
        <CreatorPitch />
        <div className="cr-pitch-media" aria-hidden="true">
          <img src="/labs3d/magnetic-field-of-a-bar-magnet.jpg" alt="" decoding="async" />
        </div>
        <Hero3D />
      </main>
    );
  }
  return <Studio />;
}

type DocWithTransition = Document & { startViewTransition?: (cb: () => Promise<void> | void) => unknown };

/** The lab being built: it appears on the stage as it streams in, with one caption and the Lab Standard. */
function BuildStage({ draft, status, quality, first, ready }: { draft: LabSpec | null; status: string; quality: QualityReport | null; first: QualityReport | null; ready: boolean }) {
  const t = useT(creatorMessages);
  const caption = ready ? t('build.ready') : status || t('plan.building');
  return (
    <section className="cr-build" data-ready={ready || undefined} aria-label={t('build.stage')}>
      <div className="cr-build__lab">
        {draft ? (
          // A half-written draft that cannot be drawn must not take the page down; the next one redraws.
          <Safe key="build" fallback={<div className="cr-skeleton" aria-hidden="true" />}>
            <LabCanvas spec={draft} animateNewObjects bare />
          </Safe>
        ) : (
          <div className="cr-skeleton" aria-hidden="true" />
        )}
      </div>
      <div className="cr-build__foot">
        <p className="cr-build__caption" role="status">
          <span className="cr-spinner" aria-hidden="true" />
          {ready ? caption : <TypedText text={caption} />}
        </p>
        <QualityPanel report={quality} first={first} live />
      </div>
    </section>
  );
}

/** Fit the studio between the app's top bar and the phone tab bar, whatever height they end up. */
function useFitToViewport() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return;
    const measure = () => {
      const bar = document.querySelector<HTMLElement>('.topbar');
      const nav = document.querySelector<HTMLElement>('.bottomnav');
      const navH = nav && getComputedStyle(nav).display !== 'none' ? nav.offsetHeight : 0;
      if (bar) el.style.setProperty('--cr-top', `${bar.offsetHeight}px`);
      el.style.setProperty('--cr-bottom', `${navH}px`);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    const bar = document.querySelector('.topbar');
    const nav = document.querySelector('.bottomnav');
    if (ro && bar) ro.observe(bar);
    if (ro && nav) ro.observe(nav);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return ref;
}

export function Studio() {
  const t = useT(creatorMessages);
  const say = useRuntimeText();
  const conv = useConversation();
  const navigate = useNavigate();
  const [flow] = useState(() =>
    createPlanFlow({
      plan: requestPlan,
      // The lab is saved on this device, so the lab player can open it by id.
      build: async (req, h) => {
        const r = await createLab(req, h);
        // The stage settles on the finished lab and its final standard result.
        h.onPartial?.(r.spec);
        if (r.quality) h.onQuality?.(r.quality, 1);
        return useCreatorStore.getState().saveLab(r.spec, r.sources);
      },
    }),
  );
  const pf = useStore(flow);
  const voice = useSpeak();
  const compact = useCompact();
  const ref = useFitToViewport();
  const stage = useRef<HTMLDivElement>(null);
  const [why, setWhy] = useState(false);
  const [details, setDetails] = useState(false);
  // The featured lab this one started from, so publishing credits it.
  const [origin, setOrigin] = useState<string>();
  const detailsGroup = useRef('');
  const shown = conv.shown;
  // Building from the plan, until the finished lab opens.
  const building = pf.building || !!pf.built;
  // Planning: no lab on screen and the conversation about a new one has started.
  const planning = !conv.spec && !conv.busy && (pf.turns.length > 0 || building);
  const empty = !conv.spec && !conv.busy && !shown && !planning;
  // Work that the stage shows progress for: building or changing a lab.
  const busy = conv.busy || pf.building;
  const failure = conv.failure ?? (conv.spec ? null : pf.failure);
  const dismiss = () => {
    conv.dismiss();
    pf.dismiss();
  };
  const ask = (text: string) => {
    voice.stop();
    void (conv.spec ? conv.ask(text) : pf.ask(text));
  };
  const open = async () => {
    voice.stop();
    const id = await pf.build();
    if (!id) return;
    const go = () => navigate(`/lab/${encodeURIComponent(id)}`);
    // A short hold on the finished lab while the last checks tick off, then the stage grows into the lab player.
    const checks = flow.getState().quality?.checks.length ?? 0;
    await new Promise((r) => window.setTimeout(r, prefersReducedMotion() ? 600 : Math.max(700, checks * 70 + 400)));
    const doc = document as DocWithTransition;
    if (prefersReducedMotion() || !doc.startViewTransition) {
      go();
      return;
    }
    doc.startViewTransition(async () => {
      flushSync(go);
      // The player loads lazily: hold the old frame until its stage is in the page.
      for (let i = 0; i < 40 && !document.querySelector('.lv-stage, .lv-skeleton'); i++) await new Promise((r) => window.setTimeout(r, 15));
    });
  };
  const retry = pf.failure && pf.plan && !conv.spec && !conv.failure;

  // Each new reply from the assistant is read aloud (unless muted).
  const spoken = useRef(0);
  const lastReply = [...pf.turns].reverse().find((x) => x.role === 'assistant');
  useEffect(() => {
    if (!lastReply || lastReply.id <= spoken.current) return;
    spoken.current = lastReply.id;
    voice.speak(lastReply.text);
  }, [lastReply, voice]);
  const pick = (s: LabSpec) => {
    flow.getState().reset();
    setOrigin(s.id);
    conv.setSpec(s, [], { undoable: false });
  };
  // Details edits made in one sitting undo as one step.
  const editDetails = (s: LabSpec) => conv.setSpec(s, undefined, { group: detailsGroup.current });
  const rename = (id: string) => conv.setSpec({ ...conv.spec!, id }, undefined, { undoable: false });
  const openDetails = () => {
    detailsGroup.current = `details:${Date.now()}`;
    setDetails(true);
  };

  // A finished build settles into place.
  const [settle, setSettle] = useState(0);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !conv.busy && conv.spec && !conv.failure) setSettle((n) => n + 1);
    wasBusy.current = conv.busy;
  }, [conv.busy, conv.spec, conv.failure]);
  useEffect(() => {
    if (!settle) return;
    const t = window.setTimeout(() => setSettle(0), 1100);
    return () => window.clearTimeout(t);
  }, [settle]);

  // A request that failed goes back into the composer, ready to rephrase.
  const [refill, setRefill] = useState<{ text: string; n: number }>();
  const lastTurn = planning ? [...pf.turns].reverse().find((x) => x.role === 'teacher') : conv.turns[conv.turns.length - 1];
  useEffect(() => {
    if (failure && lastTurn?.state === 'failed') setRefill((r) => ({ text: lastTurn.text, n: (r?.n ?? 0) + 1 }));
  }, [failure, lastTurn]);

  // A slow first draft gets a word of reassurance.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!conv.busy || shown) return;
    const t = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(t);
  }, [conv.busy, shown]);

  return (
    <main ref={ref} className="cr cr--studio" data-empty={empty || undefined} data-planning={planning || undefined}>
      {!empty && !planning && (
        <StudioBar
          spec={conv.spec}
          draftTitle={conv.draft?.title}
          sources={conv.sources}
          remixOf={origin}
          busy={conv.busy}
          canUndo={conv.canUndo}
          canRedo={conv.canRedo}
          onUndo={conv.undo}
          onRedo={conv.redo}
          onWhy={conv.spec && (conv.spec.why || conv.spec.facts.length > 0) ? () => setWhy(true) : undefined}
          onDetails={openDetails}
          onIdChange={rename}
        />
      )}
      <div
        ref={stage}
        className="cr-stage"
        data-building={(busy && !building) || undefined}
        data-drawing={(conv.busy && !!shown) || undefined}
        data-settle={settle ? settle % 2 : undefined}
        data-idle={empty || undefined}
      >
        {shown ? (
          // A half-written draft that cannot be drawn must not take the page down; the finished lab redraws.
          <Safe key={conv.busy ? 'draft' : `lab:${conv.spec?.id ?? ''}`} fallback={<div className="cr-skeleton" aria-hidden="true" />}>
            <LabCanvas spec={shown} animateNewObjects />
          </Safe>
        ) : building ? (
          <BuildStage draft={pf.draft} status={pf.status ? say(pf.status) : ''} quality={pf.quality} first={pf.firstQuality} ready={!!pf.built} />
        ) : planning ? (
          <div className="cr-plan">
            <PlanChat
              turns={pf.turns}
              plan={pf.plan}
              thinking={pf.busy}
              building={pf.building}
              muted={voice.muted}
              canSpeak={voice.supported}
              onMute={voice.setMuted}
              voices={voice.voices}
              voice={voice.voice}
              onVoice={voice.setVoice}
              onBoard={pf.setBoard}
              onOpen={() => void open()}
              onStartOver={() => {
                voice.stop();
                pf.reset();
              }}
            />
          </div>
        ) : busy ? (
          <div className="cr-skeleton" aria-hidden="true" />
        ) : (
          <div className="cr-idle">
            <div className="cr-idle__content">
              <h1 className="cr-idle__title">{t('studio.prompt')}</h1>
              <ul className="cr-examples" aria-label={t('studio.examples')}>
                {EXAMPLE_PROMPTS.map((_, i) => t(`studio.example${i}` as 'studio.example0')).map((p, i) => (
                  <li key={p} style={{ animationDelay: `${120 + i * 60}ms` }}>
                    <button type="button" className="cr-example" onClick={() => ask(p)}>
                      <span>{p}</span>
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <Hero3D />
            </div>
          </div>
        )}
        {busy && !building && (
          <>
            {conv.busy && <StageFx objects={conv.draft?.scene?.objects} host={stage} />}
            <span className="cr-stage__sweep" aria-hidden="true" />
            <div className="cr-status" data-centered={(!shown && !planning) || undefined}>
              <p className="cr-status__line" role="status">
                <span className="cr-spinner" aria-hidden="true" />
                {conv.busy ? (
                  <TypedText text={conv.status ? say(conv.status) : t('studio.building')} />
                ) : (
                  <TypedText text={pf.status ? say(pf.status) : t('plan.building')} />
                )}
              </p>
              {slow && !shown && <p className="cr-status__hint">{t('studio.slow')}</p>}
            </div>
          </>
        )}
      </div>

      <div className="cr-dock">
        {failure && (
          <FailureNote failure={failure} onDismiss={dismiss}>
            {retry && (
              <Button size="sm" variant="secondary" onClick={() => void open()}>
                {t('build.retry')}
              </Button>
            )}
            {failure.kind === 'unavailable' && !conv.spec && <ExamplePicker onPick={pick} />}
          </FailureNote>
        )}
        {!planning && conv.turns.length > 1 && <TurnLog turns={conv.turns} />}
        <AskBar
          size={empty ? 'hero' : 'dock'}
          onAsk={ask}
          onListen={voice.stop}
          busy={conv.busy || pf.busy || building}
          showStatus={false}
          onCancel={conv.busy ? conv.cancel : pf.cancel}
          refill={refill}
          placeholder={conv.spec ? t('studio.askChange') : planning ? t('plan.feedback') : t('studio.describe')}
          autoFocus={!conv.spec && !compact}
        />
      </div>
      {conv.spec && (
        <>
          <WhyPanel open={why} onClose={() => setWhy(false)} spec={conv.spec} sources={conv.sources} />
          <Sheet open={details} onClose={() => setDetails(false)} title={t('action.details')}>
            <Details
              spec={conv.spec}
              sources={conv.spec.why || conv.spec.facts.length > 0 ? [] : conv.sources}
              onChange={editDetails}
            />
          </Sheet>
        </>
      )}
    </main>
  );
}

/** The latest request, with earlier ones folded away. Shown once there is a history to fold. */
function TurnLog({ turns }: { turns: Turn[] }) {
  const tr = useT(creatorMessages);
  const [open, setOpen] = useState(false);
  const last = turns[turns.length - 1];
  if (!last) return null;
  const earlier = turns.slice(0, -1);
  return (
    <div className="cr-log">
      {open && earlier.length > 0 && (
        <ol className="cr-log__earlier" aria-label={tr('studio.earlierList')}>
          {earlier.map((t) => (
            <li key={t.id} className="cr-log__turn" data-state={t.state}>
              <TurnIcon state={t.state} />
              <span className="cr-log__text">{t.text}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="cr-log__turn cr-log__turn--last" data-state={last.state}>
        <TurnIcon state={last.state} />
        <span className="cr-log__text">{last.text}</span>
        {earlier.length > 0 && (
          <button type="button" className="cr-log__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? tr('studio.hide') : tr('studio.earlier', { n: String(earlier.length) })}
          </button>
        )}
      </div>
    </div>
  );
}

function TurnIcon({ state }: { state: Turn['state'] }) {
  const t = useT(creatorMessages);
  if (state === 'working') return <span className="cr-log__dot" aria-label={t('studio.working')} role="img" />;
  if (state === 'failed') return <span className="cr-log__mark visually-hidden">{t('studio.notApplied')}</span>;
  return <Check size={14} className="cr-log__icon" aria-label={t('studio.done')} role="img" />;
}

function StudioBar({
  spec, draftTitle, sources, remixOf, busy, canUndo, canRedo, onUndo, onRedo, onWhy, onDetails, onIdChange,
}: {
  spec: LabSpec | null;
  draftTitle?: string;
  sources: LabSource[];
  remixOf?: string;
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onWhy?: () => void;
  onDetails: () => void;
  onIdChange: (id: string) => void;
}) {
  const t = useT(creatorMessages);
  const title = (busy && draftTitle) || spec?.title || draftTitle;
  return (
    <header className="cr-head">
      <p className="cr-head__title" data-placeholder={!title || undefined}>
        {title || t('studio.newLab')}
      </p>
      {spec && (
        <LabActions
          spec={spec}
          sources={sources}
          remixOf={remixOf}
          busy={busy}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
          onWhy={onWhy}
          onDetails={onDetails}
          onIdChange={onIdChange}
        />
      )}
    </header>
  );
}

type PublishResult = { ok: true; id: string } | { ok: false; message: string };

/** Publish a saved lab to the community, or update the copy this device published before. */
async function publishToCommunity(localId: string): Promise<PublishResult> {
  const st = useCreatorStore.getState();
  const lab = st.mine.find((l) => l.spec.id === localId);
  if (!lab) return { ok: false, message: 'Save the lab first.' };
  const sharedId = st.remote[localId];
  try {
    if (sharedId && canEditLab(sharedId)) {
      await updateLab(sharedId, lab.spec);
      st.publish(localId);
      const fresh = cachedLab(sharedId);
      useCreatorStore.setState((s) => ({
        server: s.server.map((l) => (l.id === sharedId ? (fresh ?? { ...l, spec: { ...lab.spec, id: sharedId } }) : l)),
      }));
      return { ok: true, id: sharedId };
    }
    if (!lab.remixOf) return await st.publishShared(localId);
    st.publish(localId);
    const id = await publishLab(lab.spec, undefined, lab.remixOf);
    const shared = cachedLab(id);
    useCreatorStore.setState((s) => ({
      remote: { ...s.remote, [localId]: id },
      server: shared ? [shared, ...s.server.filter((l) => l.id !== id)] : s.server,
    }));
    return { ok: true, id };
  } catch (e) {
    const why = e instanceof CommunityError && e.message ? e.message : 'The community cannot be reached right now.';
    return { ok: false, message: `${why} Your lab is still saved on this device.` };
  }
}

function LabActions({
  spec, sources, remixOf, busy, canUndo, canRedo, onUndo, onRedo, onWhy, onDetails, onIdChange,
}: {
  spec: LabSpec;
  sources: LabSource[];
  remixOf?: string;
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onWhy?: () => void;
  onDetails: () => void;
  onIdChange: (id: string) => void;
}) {
  const t = useT(creatorMessages);
  const say = useRuntimeText();
  const mine = useCreatorStore((s) => s.mine);
  const published = useCreatorStore((s) => s.published);
  const saved = mine.find((l) => l.spec.id === spec.id);
  const isSaved = useMemo(() => !!saved && JSON.stringify(saved.spec) === JSON.stringify(spec), [saved, spec]);
  const sharedId = useCreatorStore((s) => s.remote[spec.id]);
  // Published means on the shared community; a failed attempt leaves the button ready to try again.
  const isPublished = !!sharedId && published.some((p) => p.spec.id === spec.id);
  const [publishing, setPublishing] = useState(false);
  const [note, setNote] = useState<{ text: string; alert?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const check = useMemo(() => validateLabSpec(spec), [spec]);
  const timer = useRef<number>();
  const copyTimer = useRef<number>();
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const flash = (text: string, alert = false) => {
    setNote({ text, alert });
    window.clearTimeout(timer.current);
    if (!alert) timer.current = window.setTimeout(() => setNote(null), 2400);
  };

  const save = (): string | null => {
    if (!check.ok) return null;
    const id = useCreatorStore.getState().saveLab(check.spec, sources, remixOf);
    if (id !== spec.id) onIdChange(id);
    return id;
  };
  const publish = async () => {
    const id = save();
    if (!id) return;
    setPublishing(true);
    setNote(null);
    const r = await publishToCommunity(id);
    setPublishing(false);
    if (!r.ok) flash(r.message, true);
    else flash(isPublished ? t('action.updated') : t('action.published'));
  };
  const share = async () => {
    if (!check.ok) return;
    // Once published, the link opens the community copy; before that it carries the lab itself.
    const url = sharedId ? `${location.origin}/lab/${encodeURIComponent(sharedId)}` : await shareUrl(check.spec);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2400);
      flash(t('action.linkCopied'));
    } catch {
      try {
        if (!navigator.share) throw new Error('no share');
        await navigator.share({ title: spec.title, url });
      } catch {
        flash(t('action.copyFailed'), true);
      }
    }
  };

  const saveLabel = isSaved ? t('action.saved') : t('action.save');
  const publishLabel = publishing ? t('action.publishing') : isPublished ? (isSaved ? t('action.published') : t('action.update')) : t('action.publish');
  const invalid = !check.ok || undefined;
  const shareLabel = copied ? t('action.linkCopied') : t('action.copyLink');

  return (
    <div className="cr-actions" data-busy={busy || undefined}>
      <IconButton label={t('action.undo')} icon={<Undo2 size={18} />} disabled={!canUndo} onClick={onUndo} />
      <IconButton className="cr-wide" label={t('action.redo')} icon={<Redo2 size={18} />} disabled={!canRedo} onClick={onRedo} />
      <span className="cr-actions__sep cr-wide" aria-hidden="true" />
      {onWhy && <IconButton className="cr-wide" label={t('action.why')} icon={<Info size={18} />} disabled={busy} onClick={onWhy} />}
      <IconButton className="cr-wide" label={t('action.details')} icon={<PencilLine size={18} />} disabled={busy} onClick={onDetails} aria-invalid={invalid} />
      <IconButton
        className="cr-wide"
        label={shareLabel}
        icon={copied ? <Check size={18} /> : <Link2 size={18} />}
        disabled={busy || !check.ok}
        onClick={() => void share()}
      />
      <MoreMenu disabled={busy}>
        <MenuItem icon={<Redo2 size={16} />} onSelect={onRedo} disabled={!canRedo}>
          {t('action.redo')}
        </MenuItem>
        <MenuItem icon={copied ? <Check size={16} /> : <Link2 size={16} />} onSelect={() => void share()} disabled={!check.ok}>
          {shareLabel}
        </MenuItem>
        {onWhy && (
          <MenuItem icon={<Info size={16} />} onSelect={onWhy}>
            {t('action.why')}
          </MenuItem>
        )}
        <MenuItem icon={<PencilLine size={16} />} onSelect={onDetails}>
          {t('action.details')}{invalid && <span className="cr-menu__flag">{t('action.needsFix')}</span>}
        </MenuItem>
        <MenuItem icon={<Check size={16} />} onSelect={() => save()} disabled={!check.ok || isSaved}>
          {saveLabel}
        </MenuItem>
      </MoreMenu>
      <span className="cr-actions__sep cr-wide" aria-hidden="true" />
      <Button className="cr-wide" variant="secondary" disabled={busy || !check.ok || isSaved} onClick={() => save()}>
        {saveLabel}
      </Button>
      <Button variant="primary" disabled={busy || publishing || !check.ok || (isPublished && isSaved)} onClick={() => void publish()}>
        {publishLabel}
      </Button>
      {note && (
        <p
          className={note.alert ? 'cr-actions__note' : 'visually-hidden'}
          data-alert={note.alert || undefined}
          role={note.alert ? 'alert' : 'status'}
        >
          {say(note.text)}
        </p>
      )}
    </div>
  );
}

/** Overflow for the actions that do not fit on a phone. Hidden on wider screens, where they show inline. */
function MoreMenu({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  const t = useT(creatorMessages);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')?.focus();
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(wrap.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <div className="cr-more" ref={wrap}>
      <IconButton
        ref={btn}
        label={t('action.more')}
        icon={<MoreHorizontal size={18} />}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      />
      {open && (
        <div className="cr-menu" role="menu" aria-label={t('action.more')} onKeyDown={onMenuKey} onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon, onSelect, disabled, children }: { icon: ReactNode; onSelect: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" className="cr-menu__item" disabled={disabled} onClick={onSelect}>
      <span aria-hidden="true" className="cr-menu__icon">{icon}</span>
      <span className="cr-menu__label">{children}</span>
    </button>
  );
}

function ExamplePicker({ onPick }: { onPick: (s: LabSpec) => void }) {
  const t = useT(creatorMessages);
  return (
    <div className="cr-picks">
      <p className="cr-picks__label">{t('studio.readyMade')}</p>
      <ul className="cr-picks__list">
        {FEATURED_LABS.map((l) => (
          <li key={l.id}>
            <button type="button" className="cr-pick" onClick={() => onPick(l)}>
              <span className="cr-pick__art">
                <LabPreview spec={l} />
              </span>
              <span className="cr-pick__title">{l.title}</span>
              <ArrowUpRight size={16} aria-hidden="true" className="cr-pick__go" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Details({ spec, sources, onChange }: { spec: LabSpec; sources: { title: string; url: string }[]; onChange: (s: LabSpec) => void }) {
  const t = useT(creatorMessages);
  const saved = useCreatorStore((s) => s.mine.find((l) => l.spec.id === spec.id));
  const check = useMemo(() => validateLabSpec(spec), [spec]);

  const setControl = (i: number, patch: Partial<LabControl>) =>
    onChange({ ...spec, controls: spec.controls.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setReadout = (i: number, patch: Partial<LabReadout>) =>
    onChange({ ...spec, readouts: spec.readouts.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  return (
    <div className="cr-details">
      <label className="cr-field">
        <span>{t('details.title')}</span>
        <input value={spec.title} maxLength={80} onChange={(e) => onChange({ ...spec, title: e.target.value })} />
      </label>
      <label className="cr-field">
        <span>{t('details.summary')}</span>
        <textarea rows={3} value={spec.summary} maxLength={220} onChange={(e) => onChange({ ...spec, summary: e.target.value })} />
      </label>

      {spec.controls.length > 0 && (
        <fieldset className="cr-group">
          <legend>{t('details.controls')}</legend>
          {spec.controls.map((c, i) => (
            <div key={c.id} className="cr-row">
              <input className="cr-row__label" aria-label={t('details.controlName')} value={c.label} onChange={(e) => setControl(i, { label: e.target.value })} />
              <NumberBox label={t('details.min')} value={c.min} onChange={(v) => setControl(i, { min: v })} />
              <NumberBox label={t('details.max')} value={c.max} onChange={(v) => setControl(i, { max: v })} />
              <NumberBox label={t('details.start')} value={c.value} onChange={(v) => setControl(i, { value: v })} />
            </div>
          ))}
        </fieldset>
      )}

      {spec.readouts.length > 0 && (
        <fieldset className="cr-group">
          <legend>{t('details.readouts')}</legend>
          {spec.readouts.map((r, i) => (
            <div key={i} className="cr-row">
              <input className="cr-row__label" aria-label={t('details.readoutName')} value={r.label} onChange={(e) => setReadout(i, { label: e.target.value })} />
              <label className="cr-num">
                <span>{t('details.unit')}</span>
                <input value={r.unit ?? ''} maxLength={12} onChange={(e) => setReadout(i, { unit: e.target.value })} />
              </label>
              <NumberBox label={t('details.digits')} value={r.digits ?? 1} onChange={(v) => setReadout(i, { digits: Math.max(0, Math.min(6, Math.round(v))) })} />
            </div>
          ))}
        </fieldset>
      )}

      {!check.ok && (
        <div className="cr-invalid" role="alert">
          <strong>{t('details.fix')}</strong>
          <ul>
            {check.errors.slice(0, 4).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {sources.length > 0 && (
        <div className="cr-sources">
          <h3>{t('details.sources')}</h3>
          <ul>
            {sources.map((s) => (
              <li key={s.url || s.title}>
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.title}
                  </a>
                ) : (
                  s.title
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {saved && (
        <Link className="cr-open" to={`/lab/${encodeURIComponent(spec.id)}`}>
          {t('details.open')}
          <ExternalLink size={16} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function NumberBox({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(String(value));
  }
  return (
    <label className="cr-num">
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(v)) {
            setLast(v);
            onChange(v);
          }
        }}
      />
    </label>
  );
}

