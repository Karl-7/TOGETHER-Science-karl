import { Suspense, useCallback, useMemo, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Hand, Pause, Play, Plug, RotateCcw, Sparkles, Target } from 'lucide-react';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { Safe } from '../course/Safe';
import { courseById, findPlanned, findPlayable, nextPlayable } from '../course/catalog';
import { SourcePill, useKitStatus, useProp, type PropKind } from '../props';
import { KIND_CONFIG } from '../props/config';
import { usePropsStore } from '../props/store';
import type { PropSource } from '../props';
import { Confetti } from './Confetti';
import { ActionPictogram } from './ActionPictogram';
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
  const [choice, setChoice] = useState<PropSource | undefined>();
  const goalOnce = useRef(false);
  const startRef = useRef<HTMLButtonElement>(null);
  const kit = useKitStatus();
  const Experience = entry.Experience;
  const WhyPicture = entry.why?.Picture;

  useEffect(() => {
    if (phase === 'intro' && window.matchMedia('(pointer: fine)').matches) startRef.current?.focus();
  }, [phase]);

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
  const start = () => setPhase('running');
  const activeAll = usePropsStore((s) => s.active);
  const activeKinds = useMemo(() => [...new Set(activeAll)], [activeAll]);

  const running = phase === 'running';

  return (
    <main className="player" data-course={entry.course} data-phase={phase}>
      <header className="player__bar">
        <Link to={back} className="roundback player__back" aria-label={`${t('play.back')}: ${course ? t(`course.${course.id}` as 'course.forces-fields') : ''}`}>
          <ArrowLeft size={30} aria-hidden="true" />
        </Link>
        <div className="player__goal" title={entry.goal}>
          <Target size={20} aria-hidden="true" />
          <span className="visually-hidden">{t('play.goal')}: </span>
          <span>{entry.goal}</span>
        </div>
        <div className="player__tools">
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

      <div className="player__stage" aria-label={entry.title}>
        <div className="player__canvas" key={round}>
          <Safe fallback={<div className="player__broken">{entry.title}</div>}>
            <Suspense fallback={<div className="player__loading" aria-busy="true" />}>
              <Experience running={running} onGoal={reachedGoal} />
            </Suspense>
          </Safe>
        </div>

        {phase !== 'intro' && phase !== 'won' && (
          <div className="player__tapdock">
            {activeKinds[0] && <PhoneTap kind={activeKinds[0]} />}
          </div>
        )}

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
                {kit.connected && (
                  <SourceChoice active={choice === 'kit'} onClick={() => pick('kit')} label={t('play.useKit')} />
                )}
                {phoneUseful && <SourceChoice active={choice === 'phone'} onClick={() => pick('phone')} label={t('play.usePhone')} />}
                <SourceChoice active={choice === 'touch'} onClick={() => pick('touch')} label={t('play.useTouch')} />
                {!kit.connected && (
                  <button type="button" className="srcbtn srcbtn--quiet" onClick={() => (kit.canUsb ? void kit.connectUsb() : kit.connect())}>
                    <Plug size={20} aria-hidden="true" />
                    {t('play.connectKit')}
                  </button>
                )}
              </div>
              {activeKinds[0] && <PhoneTap kind={activeKinds[0]} />}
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
                  <button type="button" className="bigbtn bigbtn--soft" onClick={() => setWhy(true)}>
                    {t('play.why')}
                  </button>
                )}
                <button type="button" className="bigbtn bigbtn--soft" onClick={restart}>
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

/** iOS motion and the microphone need a tap: a big friendly target until the phone sensor is allowed. */
function PhoneTap({ kind }: { kind: PropKind }) {
  const t = useT(shellMessages);
  const p = useProp(kind);
  if (!p.phoneNeedsTap || p.source === 'kit' || p.preferred === 'touch') return null;
  return (
    <button type="button" className="bigbtn bigbtn--tap" onClick={() => void p.requestPhone()}>
      <Hand size={26} aria-hidden="true" />
      {t('play.allowPhone')}
    </button>
  );
}
