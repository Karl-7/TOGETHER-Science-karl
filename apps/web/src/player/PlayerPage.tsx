import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Hand, Pause, Play, Plug, RotateCcw, Sparkles, Target } from 'lucide-react';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { Safe } from '../course/Safe';
import { courseById, findPlanned, findPlayable, nextPlayable } from '../course/catalog';
import { SourcePill, useKitStatus } from '../props';
import { usePhoneTap } from '../props/phoneNeeds';
import { KIND_CONFIG } from '../props/config';
import { usePropsStore } from '../props/store';
import type { PropSource } from '../props';
import { Confetti } from './Confetti';
import { ActionPictogram } from './ActionPictogram';
import { phoneLikely } from './phoneLikely';
import '../course/course.css';
import './player.css';

type Phase = 'intro' | 'running' | 'paused' | 'won';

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
  const navigate = useNavigate();
  const entry = findPlayable(entryId)!;
  const course = courseById(entry.course);
  const next = nextPlayable(entry.id);
  const back = `/course/${entry.course}`;
  const [phase, setPhase] = useState<Phase>('intro');
  const [round, setRound] = useState(0);
  const [why, setWhy] = useState(false);
  const [choice, setChoice] = useState<PropSource>('touch');
  const goalOnce = useRef(false);
  const startRef = useRef<HTMLButtonElement>(null);
  const firstWinAction = useRef<HTMLButtonElement>(null);
  const kit = useKitStatus();
  const Experience = entry.Experience;
  const WhyPicture = entry.why?.Picture;

  useEffect(() => {
    if (phase === 'intro' && window.matchMedia('(pointer: fine)').matches) startRef.current?.focus();
  }, [phase]);

  // The celebration dialog takes focus on its first action, so keyboard and screen reader users hear it at once.
  useEffect(() => {
    if (phase === 'won') firstWinAction.current?.focus();
  }, [phase, why]);

  const reachedGoal = useCallback(() => {
    if (goalOnce.current) return;
    goalOnce.current = true;
    setPhase('won');
    setWhy(false);
  }, []);

  const restart = () => {
    goalOnce.current = false;
    setWhy(false);
    setRound((r) => r + 1);
    setPhase('running');
  };

  // Escape pauses.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhase((p) => (p === 'running' ? 'paused' : p));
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
        {/* The intro card shows the goal, so it appears here only once the run has started. */}
        {phase !== 'intro' && (
          <div className="player__goal" title={entry.goal}>
            <Target size={20} aria-hidden="true" />
            <span className="visually-hidden">{t('play.goal')}: </span>
            <span>{entry.goal}</span>
          </div>
        )}
        <div className="player__tools">
          <PhoneTap />
          <SourcePill className="player__pill" />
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
              <Experience running={running} onGoal={reachedGoal} />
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
              <p className="intro__goal">
                <Target size={24} aria-hidden="true" />
                <span className="visually-hidden">{t('play.goal')}: </span>
                {entry.goal}
              </p>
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
                <Play size={30} aria-hidden="true" fill="currentColor" />
                {t('play.start')}
              </button>
            </div>
          </div>
        )}

        {phase === 'won' && (
          <div className="player__veil player__veil--win" role="dialog" aria-modal="false" aria-labelledby="win-title">
            <Confetti />
            <div className="win">
              <span className="win__glow" aria-hidden="true" />
              <Sparkles size={44} aria-hidden="true" className="win__star" />
              <h2 id="win-title" className="win__title">{t('play.done')}</h2>
              {why && entry.why && (
                <div className="why">
                  {WhyPicture && <div className="why__pic"><WhyPicture /></div>}
                  <p className="why__text">{entry.why.sentence}</p>
                </div>
              )}
              <div className="win__actions">
                {entry.why && !why && (
                  <button ref={firstWinAction} type="button" className="bigbtn bigbtn--soft" onClick={() => setWhy(true)}>
                    {t('play.why')}
                  </button>
                )}
                <button ref={entry.why && !why ? undefined : firstWinAction} type="button" className="bigbtn bigbtn--soft" onClick={restart}>
                  <RotateCcw size={24} aria-hidden="true" />
                  {t('play.again')}
                </button>
                <button type="button" className="bigbtn bigbtn--go" onClick={() => navigate(next ? `/play/${next.id}` : back)}>
                  {next ? t('play.next') : t('play.lastOne')}
                  <ArrowRight size={26} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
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
