import { Fragment, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Hand, Info, Pause, Play, Plug, RotateCcw, X } from 'lucide-react';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { Safe } from '../course/Safe';
import { courseById, findPlanned, findPlayable } from '../course/catalog';
import { SourcePill, useKitStatus } from '../props';
import { usePhoneTap } from '../props/phoneNeeds';
import { KIND_CONFIG } from '../props/config';
import { usePropsStore } from '../props/store';
import type { PropSource } from '../props';
import { ActionPictogram } from './ActionPictogram';
import { phoneLikely } from './phoneLikely';
import '../course/course.css';
import './player.css';

type Phase = 'intro' | 'running' | 'paused';

export default function PlayerPage() {
  const t = useT(shellMessages);
  const { experimentId } = useParams();
  const entry = findPlayable(experimentId);
  const planned = findPlanned(experimentId);

  if (!entry) {
    const course = courseById(planned?.course);
    return (
      <main className="player player--missing" data-course={course?.id}>
        <h1 className="page__title">{planned ? planned.title : t('play.missing')}</h1>
        <p className="player__soon">{planned ? t('play.soonTitle') : t('play.missingBody')}</p>
        <Link className="bigbtn" to={course ? `/course/${course.id}` : '/'}>
          <ArrowLeft size={26} aria-hidden="true" />
          {t('play.back')}
        </Link>
      </main>
    );
  }
  return <Player key={entry.id} entryId={entry.id} />;
}

function Player({ entryId }: { entryId: string }) {
  const t = useT(shellMessages);
  const entry = findPlayable(entryId)!;
  const course = courseById(entry.course);
  const back = `/course/${entry.course}`;
  const [phase, setPhase] = useState<Phase>('intro');
  const [round, setRound] = useState(0);
  const [why, setWhy] = useState(false);
  const [choice, setChoice] = useState<PropSource>('touch');
  const startRef = useRef<HTMLButtonElement>(null);
  const whyClose = useRef<HTMLButtonElement>(null);
  const kit = useKitStatus();
  const Experience = entry.Experience;
  const WhyPicture = entry.why?.Picture;

  useEffect(() => {
    if (phase === 'intro' && window.matchMedia('(pointer: fine)').matches) startRef.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (why) whyClose.current?.focus();
  }, [why]);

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

  const phoneUseful = usePropsStore((s) => s.active.some((k) => KIND_CONFIG[k].phone !== null));
  // The picker only shows when there is a real choice; with Touch alone the run is Touch.
  const sourceCount = (kit.connected ? 1 : 0) + (phoneUseful ? 1 : 0) + 1;
  // The highlighted source is the one the run uses; Touch is selected by default.
  const start = () => {
    pick(sourceCount >= 2 ? choice : 'touch');
    setPhase('running');
  };

  const running = phase === 'running';

  return (
    <main className="player" data-course={entry.course} data-phase={phase}>
      <header className="player__bar">
        <Link to={back} className="roundback player__back" aria-label={`${t('play.back')}: ${course ? t(`course.${course.id}` as 'course.forces-fields') : ''}`}>
          <ArrowLeft size={30} aria-hidden="true" />
        </Link>
        <div className="player__tools">
          <PhoneTap />
          <SourcePill className="player__pill" />
          {entry.why && (
            <button type="button" className="srcbtn player__why" aria-expanded={why} onClick={() => setWhy((w) => !w)}>
              <Info size={20} aria-hidden="true" />
              {t('play.why')}
            </button>
          )}
          {(phase === 'running' || phase === 'paused') && (
            <>
              <button type="button" className="roundbtn" aria-label={running ? t('play.pause') : t('play.resume')} onClick={() => setPhase(running ? 'paused' : 'running')}>
                {running ? <Pause size={26} aria-hidden="true" fill="currentColor" /> : <Play size={26} aria-hidden="true" fill="currentColor" />}
              </button>
              <button type="button" className="roundbtn" aria-label={t('play.restart')} onClick={restart}>
                <RotateCcw size={26} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </header>

      <div className="player__stage" role="region" aria-label={entry.title}>
        <div className="player__canvas" key={round}>
          <Safe fallback={<div className="player__broken">{entry.title}</div>}>
            <Suspense fallback={<div className="player__loading" aria-busy="true" />}>
              <Experience running={running} />
            </Suspense>
          </Safe>
        </div>

        {phase === 'paused' && (
          <div className="player__veil player__veil--light">
            <button type="button" className="bigbtn" onClick={() => setPhase('running')}>
              <Play size={26} aria-hidden="true" fill="currentColor" />
              {t('play.resume')}
            </button>
          </div>
        )}

        {phase === 'intro' && (
          <div className="player__veil" role="group" aria-labelledby="intro-title">
            <div className="intro">
              <ActionPictogram needs={entry.needs} />
              <h1 id="intro-title" className="intro__title">{entry.title}</h1>
              {entry.prompt && <p className="intro__goal">{entry.prompt}</p>}
              <AlsoTry ids={entry.seeAlso} />
              <div className="intro__sources" role="group" aria-label={t('play.driveBy')}>
                {sourceCount >= 2 && kit.connected && (
                  <SourceChoice active={choice === 'kit'} onClick={() => pick('kit')} label={t('play.useKit')} />
                )}
                {sourceCount >= 2 && phoneUseful && <SourceChoice active={choice === 'phone'} onClick={() => pick('phone')} label={t('play.usePhone')} />}
                {sourceCount >= 2 && <SourceChoice active={choice === 'touch'} onClick={() => pick('touch')} label={t('play.useTouch')} />}
                {!kit.connected && (
                  <button type="button" className="srcbtn srcbtn--quiet" onClick={() => (kit.canUsb ? void kit.connectUsb() : kit.connect())}>
                    <Plug size={20} aria-hidden="true" />
                    {t('play.connectKit')}
                  </button>
                )}
              </div>
              <button ref={startRef} type="button" className="bigbtn bigbtn--go" onClick={start}>
                {t('play.start')}
              </button>
            </div>
          </div>
        )}

        {why && entry.why && (
          <div className="player__veil player__veil--light" role="dialog" aria-modal="false" aria-label={t('play.why')}>
            <div className="why">
              {WhyPicture && <div className="why__pic"><WhyPicture /></div>}
              <p className="why__text">{entry.why.sentence}</p>
              <AlsoTry ids={entry.seeAlso} />
              <button ref={whyClose} type="button" className="bigbtn bigbtn--soft" onClick={() => setWhy(false)}>
                <X size={24} aria-hidden="true" />
                {t('play.close')}
              </button>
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
    <button type="button" className="srcbtn" aria-pressed={active} onClick={onClick}>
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
    <button type="button" className="srcbtn player__phone" onClick={() => void tap.request()}>
      <Hand size={20} aria-hidden="true" />
      {t('play.allowPhone')}
    </button>
  );
}
