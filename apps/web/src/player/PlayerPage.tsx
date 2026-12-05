import { Fragment, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Hand, Info, Pause, Play, Plug, RotateCcw, X } from 'lucide-react';
import { Button, ButtonLink, prefersReducedMotion } from '../design';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { Safe } from '../course/Safe';
import { courseById, findPlayable } from '../course/catalog';
import { courseMessages } from '../course/messages';
import { SourcePill, useKitStatus } from '../props';
import { usePhoneTap } from '../props/phoneNeeds';
import { KIND_CONFIG } from '../props/config';
import { usePropsStore } from '../props/store';
import type { PropSource } from '../props';
import { ActionPictogram } from './ActionPictogram';
import { phoneLikely } from './phoneLikely';
import { StarButton } from '../creator/StarButton';
import { ShareButton } from '../creator/ShareButton';
import '../design/stagebar.css';
import '../course/course.css';
import './player.css';

type Phase = 'intro' | 'running' | 'paused';

/** How long the start veil takes to clear and unblur the scene. */
const REVEAL_MS = 700;

export default function PlayerPage() {
  const t = useT(shellMessages);
  const tc = useT(courseMessages);
  const { experimentId } = useParams();
  const entry = findPlayable(experimentId);

  if (!entry) {
    return (
      <main className="player player--missing">
        <p className="ts-eyebrow">{tc('eyebrow')}</p>
        <h1 className="start__title">{t('play.missing')}</h1>
        <ButtonLink to="/" variant="secondary" icon={<ArrowLeft size={16} />}>
          {t('play.back')}
        </ButtonLink>
      </main>
    );
  }
  return <Player key={entry.id} entryId={entry.id} />;
}

function Player({ entryId }: { entryId: string }) {
  const t = useT(shellMessages);
  const tc = useT(courseMessages);
  const entry = findPlayable(entryId)!;
  const course = courseById(entry.course);
  const courseName = course ? t(`course.${course.id}` as 'course.forces-fields') : '';
  const back = `/course/${entry.course}`;
  const [phase, setPhase] = useState<Phase>('intro');
  const [revealing, setRevealing] = useState(false);
  const [round, setRound] = useState(0);
  const [why, setWhy] = useState(false);
  const [choice, setChoice] = useState<PropSource>('touch');
  const startRef = useRef<HTMLButtonElement>(null);
  const whyClose = useRef<HTMLButtonElement>(null);
  const resumeRef = useRef<HTMLButtonElement>(null);
  const kit = useKitStatus();
  const Experience = entry.Experience;
  const WhyPicture = entry.why?.Picture;

  useEffect(() => {
    if (phase === 'intro' && window.matchMedia('(pointer: fine)').matches) startRef.current?.focus();
    if (phase === 'paused') resumeRef.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (why) whyClose.current?.focus();
  }, [why]);

  useEffect(() => {
    if (!revealing) return;
    const id = window.setTimeout(() => setRevealing(false), REVEAL_MS);
    return () => window.clearTimeout(id);
  }, [revealing]);

  const restart = () => {
    setWhy(false);
    setRound((r) => r + 1);
    setPhase('running');
  };

  // Escape pauses.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setWhy(false);
        setPhase((p) => (p === 'running' ? 'paused' : p));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pick = (s: PropSource) => {
    setChoice(s);
    const { active, setPref } = usePropsStore.getState();
    for (const k of new Set(active)) setPref(k, s);
  };

  // The phone sensor the mounted props would read (motion or microphone), if any.
  const phoneSensor = usePropsStore((s) => s.active.map((k) => KIND_CONFIG[k].phone).find((p) => p !== null) ?? null);
  const phoneUseful = phoneSensor !== null;
  // The picker only shows when there is a real choice; with Touch alone the run is Touch.
  const sourceCount = (kit.connected ? 1 : 0) + (phoneUseful ? 1 : 0) + 1;
  // The highlighted source is the one the run uses; Touch is selected by default.
  const start = () => {
    pick(sourceCount >= 2 ? choice : 'touch');
    setPhase('running');
    setRevealing(!prefersReducedMotion());
  };

  const running = phase === 'running';

  return (
    <main className="player" data-course={entry.course} data-phase={phase}>
      <header className="lv-bar player__bar">
        <div className="lv-group lv-group--start">
          <Link to={back} className="lv-btn" aria-label={`${t('play.back')}: ${courseName}`}>
            <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          </Link>
          <div className="lv-titles player__heading" aria-hidden={phase === 'intro' || undefined}>
            <span className="lv-title">{entry.title}</span>
            {courseName && <p className="lv-sub">{courseName}</p>}
          </div>
        </div>
        <div className="lv-group player__tools">
          {(phase !== 'intro' || choice === 'phone') && <PhoneTap />}
          <SourcePill className="player__pill" />
          {entry.why && (
            <button type="button" className="lv-btn lv-btn--label player__why" aria-expanded={why} onClick={() => setWhy((w) => !w)}>
              <Info size={18} strokeWidth={1.75} aria-hidden="true" />
              <span className="lv-btn__text">{t('play.why')}</span>
            </button>
          )}
          <StarButton id={`starter:${entry.id}`} title={entry.title} />
          <ShareButton url={() => window.location.href} title={entry.title} />
          {running && (
            <>
              <button type="button" className="lv-btn" aria-label={t('play.pause')} title={t('play.pause')} onClick={() => setPhase('paused')}>
                <Pause size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button type="button" className="lv-btn player__restart" aria-label={t('play.restart')} title={t('play.restart')} onClick={restart}>
                <RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </header>
      <div className="player__stage" role="region" aria-label={entry.title}>
        <div className="player__canvas" key={round}>
          <Safe fallback={<div className="player__broken">{entry.title}</div>}>
            <Suspense fallback={<div className="player__loading skeleton" aria-busy="true" />}>
              <Experience running={running} />
            </Suspense>
          </Safe>
        </div>

        {phase === 'intro' && (
          <div className="player__veil player__veil--start" data-scheme="dark" role="group" aria-labelledby="intro-title">
            <div className="start">
              <p className="ts-eyebrow start__eyebrow">{courseName}</p>
              <h1 id="intro-title" className="start__title">{entry.title}</h1>
              {entry.prompt && <p className="start__line">{entry.prompt}</p>}
              <AlsoTry ids={entry.seeAlso} />
              <ActionPictogram needs={entry.needs} />
              <div className="start__controls">
                {sourceCount >= 2 && (
                  <div className="start__sources">
                    <div className="pseg" role="group" aria-label={t('play.driveBy')}>
                      {kit.connected && <SourceChoice active={choice === 'kit'} onClick={() => pick('kit')} label={t('play.useKit')} />}
                      {phoneUseful && <SourceChoice active={choice === 'phone'} onClick={() => pick('phone')} label={t('play.usePhone')} />}
                      <SourceChoice active={choice === 'touch'} onClick={() => pick('touch')} label={t('play.useTouch')} />
                    </div>
                  </div>
                )}
                {choice === 'phone' && phoneSensor && (
                  <p className="start__note">
                    <Hand size={16} strokeWidth={1.75} aria-hidden="true" />
                    {tc(phoneSensor === 'mic' ? 'note.mic' : 'note.motion')}
                  </p>
                )}
                <div className="start__actions">
                  <Button ref={startRef} variant="primary" size="lg" className="start__go" icon={<Play size={16} fill="currentColor" />} onClick={start}>
                    {t('play.start')}
                  </Button>
                  {!kit.connected && (
                    <Button variant="quiet" size="lg" icon={<Plug size={16} />} onClick={() => (kit.canUsb ? void kit.connectUsb() : kit.connect())}>
                      {t('play.connectKit')}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {revealing && <div className="player__veil player__veil--leaving" data-scheme="dark" aria-hidden="true" />}

        {phase === 'paused' && !why && (
          <div className="player__veil player__veil--center" data-scheme="dark">
            <div className="pause">
              <p className="sr-only" role="status">{tc('paused')}</p>
              <div className="pause__actions">
                <Button ref={resumeRef} variant="primary" size="lg" icon={<Play size={16} fill="currentColor" />} onClick={() => setPhase('running')}>
                  {t('play.resume')}
                </Button>
                <Button variant="secondary" size="lg" icon={<RotateCcw size={16} />} onClick={restart}>
                  {t('play.restart')}
                </Button>
              </div>
            </div>
          </div>
        )}

        {why && entry.why && (
          <div className="player__veil player__veil--center" data-scheme="dark" role="dialog" aria-modal="false" aria-label={t('play.why')}>
            <div className="why">
              {WhyPicture && <div className="why__pic"><WhyPicture /></div>}
              <p className="why__text">{entry.why.sentence}</p>
              <AlsoTry ids={entry.seeAlso} />
              <Button ref={whyClose} variant="secondary" size="lg" icon={<X size={16} />} onClick={() => setWhy(false)}>
                {t('play.close')}
              </Button>
            </div>
          </div>
        )}
      </div>

    </main>
  );
}

/** Links to other experiences that show the same science. */
function AlsoTry({ ids }: { ids?: string[] }) {
  const t = useT(shellMessages);
  const items = (ids ?? []).flatMap((id) => findPlayable(id) ?? []);
  if (!items.length) return null;
  return (
    <p className="player__also">
      {t('play.alsoTry')}:{' '}
      {items.map((e, i) => (
        <Fragment key={e.id}>
          {i > 0 && ', '}
          <Link to={`/play/${e.id}`}>{e.title}</Link>
        </Fragment>
      ))}
    </p>
  );
}

function SourceChoice({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className="pseg__item" aria-pressed={active} onClick={onClick}>
      {label}
    </button>
  );
}

/**
 * The one phone button, in the top bar beside the source pill. Shown while a mounted prop waits for iOS
 * motion or the microphone; one tap asks for every sensor the mounted props need.
 */
function PhoneTap() {
  const t = useT(shellMessages);
  const tap = usePhoneTap();
  if (!tap.visible || !phoneLikely()) return null;
  return (
    <button type="button" className="lv-btn lv-btn--label lv-btn--tap player__phone" onClick={() => void tap.request()}>
      <Hand size={18} strokeWidth={1.75} aria-hidden="true" />
      <span>{t('play.allowPhone')}</span>
    </button>
  );
}
