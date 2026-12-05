// Planning a new lab: the conversation with the lab assistant, then how to install the modules on the board (each
// module in its port) and the parts list with counts. Ports come from assignPorts (code), never from the model.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { BOARDS, assignPorts, facesModule, propById, moduleById, partCounts, planBoard, stageTarget, type BoardDef, type BoardId, type Plan, type PortsResult, type Stage } from '@together/labgen/plan';
import { Button, IconButton, Segmented, Select } from '../design';
import { prefersReducedMotion } from '../design/motion';
import { Safe } from '../course/Safe';
import { useT, type TFunction } from '../i18n';
import { handAction, moduleColour, type Pose } from './boardPose';
import { creatorMessages } from './messages';
import { type Showcase, showcaseFor } from './showcase';
import { StageDrawing } from './StageDrawing';
import type { ChatTurn } from './planFlow';
import { SPEECH_LANG } from './useSpeech';

/** A module's name without the part number in brackets. */
const shortName = (id: string) => (moduleById(id)?.name ?? id).split(' (')[0]!;
/** The slot number a port id carries ("port_7" is slot 7). */
const slot = (port: string) => port.replace(/^port_/, '');
/** Ports the board's name counts: module ports plus reserved ones. */
const portCount = (b: BoardDef) => b.ports.length + b.reserved.length;

/** The 3D board: its own chunk, fetched only when a plan is on screen and WebGL is there. */
const Board3D = lazy(() => import('./Board3D'));

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Module names in a port cell: font size, and the width of an average Latin character in ems. */
const LABEL_FONT = 11;
const CHAR_EM = 0.56;

/** Break text at spaces into lines of at most `chars` characters (a longer word keeps its own line). */
export function wrapWords(text: string, chars: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + ' ' + word).length <= chars) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.length ? lines : [''];
}

export interface PlanChatProps {
  turns: ChatTurn[];
  plan: Plan | null;
  /** The assistant is answering. */
  thinking: boolean;
  /** The lab is being built: everything waits. */
  building: boolean;
  muted: boolean;
  /** Offer the mute toggle (the browser can speak). */
  canSpeak: boolean;
  onMute: (muted: boolean) => void;
  /** Voices that can read the replies, best first, and the one in use. */
  voices?: string[];
  voice?: string | null;
  onVoice?: (name: string, sample: string) => void;
  onBoard: (board: BoardId) => void;
  onOpen: () => void;
  onStartOver: () => void;
}

export function PlanChat({ turns, plan, thinking, building, muted, canSpeak, onMute, voices = [], voice, onVoice, onBoard, onOpen, onStartOver }: PlanChatProps) {
  const t = useT(creatorMessages);
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [turns.length, thinking]);
  const waiting = thinking || building;
  // The one lab with a rendered film shows it in place of the drawing (showcase.ts).
  const film = useMemo(
    () => showcaseFor([...turns.filter((x) => x.role === 'teacher').map((x) => x.text), plan?.title, plan?.goal]),
    [turns, plan],
  );
  return (
    <article className="pc" aria-label={t('plan.eyebrow')}>
      <header className="pc-head">
        <div className="pc-head__text">
          <p className="pv-eyebrow">{t('plan.eyebrow')}</p>
          <h2 className="pv-title">{plan?.title ?? t('studio.newLab')}</h2>
          {plan && <p className="pv-goal">{plan.goal}</p>}
        </div>
        <div className="pc-head__actions">
          {canSpeak && (
            <IconButton
              label={muted ? t('plan.unmute') : t('plan.mute')}
              icon={muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              aria-pressed={muted}
              onClick={() => onMute(!muted)}
            />
          )}
          {canSpeak && !muted && onVoice && voices.length > 1 && (
            <Select className="pc-voice" aria-label={t('plan.voice')} value={voice ?? ''} onChange={(e) => onVoice(e.target.value, t('plan.voiceSample'))}>
              {voices.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </Select>
          )}
          <Button variant="secondary" icon={<RotateCcw size={16} />} disabled={building} onClick={onStartOver}>
            {t('plan.startOver')}
          </Button>
          <Button variant="primary" iconEnd={<ArrowUpRight size={16} />} disabled={!plan || waiting} onClick={onOpen}>
            {t('plan.open')}
          </Button>
        </div>
      </header>
      <ol className="pc-chat" aria-label={t('plan.chatLabel')} aria-live="polite">
        {turns.map((turn) => (
          <li key={turn.id} className="pc-line" data-role={turn.role} data-state={turn.state} lang={turn.role === 'assistant' ? SPEECH_LANG : undefined}>
            <span className="visually-hidden">{turn.role === 'teacher' ? t('plan.you') : t('plan.assistant')}: </span>
            {turn.text}
          </li>
        ))}
        {thinking && (
          <li className="pc-line pc-line--typing" data-role="assistant" aria-label={t('plan.thinking')}>
            <span />
            <span />
            <span />
          </li>
        )}
        <li ref={end} className="pc-end" aria-hidden="true" />
      </ol>
      {film ? <ShowcaseView film={film} /> : plan?.stage && <StageView plan={plan} stage={plan.stage} />}
      {plan && <BoardInstall plan={plan} onBoard={onBoard} busy={waiting} />}
    </article>
  );
}

const cm = (n: number) => String(Math.round(n * 10) / 10);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The stage in words: how the board sits, how it moves and what is round it. Shown under the drawing and read as its label. */
export function stageText(stage: Stage, t: TFunction<typeof creatorMessages>): string {
  const prop = (id: string) => t(`stage.prop.${id}` as Parameters<typeof t>[0]);
  const module = stage.module ? shortName(stage.module) : t('stage.board');
  const target = stage.props[stageTarget(stage.props)];
  const motion = t(`stage.motion.${stage.motion}`, { amount: cm(stage.amount), target: target ? prop(target.prop) : '' });
  const things = stage.props.map((p) => {
    const name = facesModule(p.prop) ? t('stage.from', { prop: prop(p.prop), cm: cm(p.distance), module }) : prop(p.prop);
    return propById(p.prop)?.real ? name : `${name} (${t('stage.drawn')})`;
  });
  return [t(`stage.pose.${stage.board}`), capital(motion), things.length ? t('stage.with', { list: things.join(', ') }) : ''].filter(Boolean).join(' ');
}

/** What the experiment looks like in the classroom: a side view with the motion, and the same in words beneath. */
export function StageView({ plan, stage }: { plan: Plan; stage: Stage }) {
  const t = useT(creatorMessages);
  const boardId = planBoard(plan);
  const board = BOARDS.find((b) => b.id === boardId)!;
  const ports = useMemo(() => assignPorts(boardId, plan.parts), [boardId, plan.parts]);
  // The drawing moves by CSS, which stops by itself under reduced motion; the toggle shows once that is known.
  const [canMove, setCanMove] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => setCanMove(!prefersReducedMotion()), []);
  const text = stageText(stage, t);
  const prop = (id: string) => t(`stage.prop.${id}` as Parameters<typeof t>[0]);
  return (
    <section className="pv-card pv-stage" data-stage={stage.board}>
      <div className="pv-card__head">
        <h3 className="pv-h">{t('stage.title')}</h3>
        {canMove && stage.motion !== 'still' && (
          <IconButton size="sm" label={paused ? t('stage.play') : t('stage.pause')} icon={paused ? <Play size={16} /> : <Pause size={16} />} pressed={!paused} onClick={() => setPaused(!paused)} />
        )}
      </div>
      <StageDrawing
        board={board}
        ports={ports}
        stage={stage}
        propName={(id) => capital(prop(id))}
        moduleName={shortName}
        drawn={t('stage.drawn')}
        cm={(v) => t('stage.cm', { n: cm(v) })}
        label={t('stage.label', { text })}
        paused={paused}
      />
      <p className="pv-stage-text">{text}</p>
    </section>
  );
}

/** The rendered film of the experiment, for a lab that has one. It plays by itself, silent and looping, unless motion is reduced. */
export function ShowcaseView({ film }: { film: Showcase }) {
  const t = useT(creatorMessages);
  const [still] = useState(prefersReducedMotion);
  return (
    <section className="pv-card pv-stage pv-showcase">
      <div className="pv-card__head">
        <h3 className="pv-h">{t('stage.title')}</h3>
      </div>
      <video
        className="pv-film"
        src={film.video}
        poster={film.poster}
        aria-label={t('showcase.label')}
        autoPlay={!still}
        controls={still}
        muted
        loop
        playsInline
        preload="metadata"
      />
      <p className="pv-stage-text">{t('showcase.caption')}</p>
    </section>
  );
}

/** Which module goes in which port of the plan's board, what the children do with it, and the parts with counts. */
export function BoardInstall({ plan, onBoard, busy }: { plan: Plan; onBoard: (board: BoardId) => void; busy?: boolean }) {
  const t = useT(creatorMessages);
  const boardId = planBoard(plan);
  const board = BOARDS.find((b) => b.id === boardId)!;
  const ports = useMemo(() => assignPorts(boardId, plan.parts), [boardId, plan.parts]);
  // Server render and first paint show the flat diagram; the 3D board takes over once WebGL is known to work.
  const [gl, setGl] = useState(false);
  const [view, setView] = useState<'3d' | 'flat'>('3d');
  const [playing, setPlaying] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    setGl(hasWebGL());
    setPlaying(!prefersReducedMotion());
  }, []);
  const label = t('plan.boardLabel', { board: board.name });
  const describe = (p: Pose) => ({ ports: p.ports.map(slot).join('+'), name: shortName(p.module), purpose: plan.parts[p.part]?.purpose ?? '' });
  const flat = <BoardDiagram board={board} ports={ports} />;
  const in3d = gl && view === '3d';
  return (
    <div className="pv-body">
      <section className="pv-card">
        <div className="pv-card__head">
          <h3 className="pv-h">{t('plan.board')}</h3>
          <Segmented
            size="sm"
            label={t('plan.boardPick')}
            value={boardId}
            onChange={(v) => onBoard(v)}
            options={[...BOARDS].sort((a, b) => portCount(a) - portCount(b)).map((b) => ({ value: b.id, label: t('plan.boardShort', { n: String(portCount(b)) }), disabled: busy }))}
          />
        </div>
        <div className="pv-card__head">
          <p className="pv-board-name">{board.name}</p>
          {gl && (
            <div className="pv-view">
              {in3d && (
                <IconButton
                  size="sm"
                  label={playing ? t('plan.handsPause') : t('plan.handsPlay')}
                  icon={playing ? <Pause size={16} /> : <Play size={16} />}
                  pressed={playing}
                  onClick={() => setPlaying(!playing)}
                />
              )}
              <Segmented size="sm" label={t('plan.view')} value={view} onChange={setView} options={[{ value: '3d', label: t('plan.view3d') }, { value: 'flat', label: t('plan.viewFlat') }]} />
            </div>
          )}
        </div>
        {!ports.ok && <NoFit ports={ports} onBoard={onBoard} />}
        {in3d ? (
          <Safe fallback={flat}>
            <Suspense fallback={flat}>
              <Board3D board={board} ports={ports} describe={describe} focus={focus} onFocus={setFocus} playing={playing} label={label} />
            </Suspense>
          </Safe>
        ) : (
          flat
        )}
        <HandsList plan={plan} ports={ports} focus={focus} onFocus={setFocus} />
      </section>
      <section className="pv-card">
        <h3 className="pv-h">{t('plan.parts')}</h3>
        <PartsList plan={plan} ports={ports} board={board} focus={focus} onFocus={setFocus} />
      </section>
    </div>
  );
}

/** What the children do with each input module of the plan, one line a module, with its port. */
function HandsList({ plan, ports, focus, onFocus }: { plan: Plan; ports: PortsResult; focus: string | null; onFocus: (m: string | null) => void }) {
  const t = useT(creatorMessages);
  const rows = partCounts(plan.parts).filter((c) => handAction(c.module));
  if (!rows.length) return null;
  const portsOf = (module: string) =>
    ports.ok
      ? ports.placements
          .filter((p) => p.module === module)
          .map((p) => p.ports.map(slot).join('+'))
          .join(', ')
      : '';
  return (
    <div className="pv-hands">
      <h4 className="pv-h">{t('plan.hands')}</h4>
      <ul>
        {rows.map((c) => (
          <li key={c.module} className={focus === c.module ? 'is-focus' : undefined} data-hand={c.module} style={{ borderLeftColor: moduleColour(c.module) }} onMouseEnter={() => onFocus(c.module)} onMouseLeave={() => onFocus(null)}>
            <span className="pv-hands__name">
              {shortName(c.module)}
              {portsOf(c.module) && <span className="pv-hands__port tnum"> · {t('plan.portsAt', { ports: portsOf(c.module) })}</span>}
            </span>
            <span className="pv-hands__do">{t(`use.${c.module}` as Parameters<typeof t>[0])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NoFit({ ports, onBoard }: { ports: Extract<PortsResult, { ok: false }>; onBoard: (b: BoardId) => void }) {
  const t = useT(creatorMessages);
  const fits = ports.fits ? BOARDS.find((b) => b.id === ports.fits) : undefined;
  const why = ports.why.kind === 'ports' ? 'plan.needPorts' : 'plan.needPairs';
  return (
    <div className="pv-nofit" role="alert">
      <p>
        {t(why, { needed: String(ports.why.needed), available: String(ports.why.available) })} {fits ? '' : t('plan.noBoard')}
      </p>
      {fits && (
        <Button size="sm" variant="secondary" onClick={() => onBoard(fits.id)}>
          {t('plan.useBoard', { board: fits.name })}
        </Button>
      )}
    </div>
  );
}

const CELL_W = 96;
const CELL_H = 58;
const GAP = 8;
const PAD = 12;

export function BoardDiagram({ board, ports }: { board: BoardDef; ports: PortsResult }) {
  const t = useT(creatorMessages);
  const cells = new Map<string, { r: number; c: number }>();
  board.layout.forEach((row, r) => row.forEach((cell, c) => cell && cells.set(cell, { r, c })));
  const at = (port: string) => cells.get(slot(port));
  const cols = Math.max(...board.layout.map((r) => r.length));
  const rect = (r: number, c: number) => ({ x: PAD + c * (CELL_W + GAP), y: PAD + r * (CELL_H + GAP), w: CELL_W, h: CELL_H });
  const width = 2 * PAD + cols * CELL_W + (cols - 1) * GAP;
  const height = 2 * PAD + board.layout.length * CELL_H + (board.layout.length - 1) * GAP;
  const placed = ports.ok ? ports.placements : [];
  const occupied = new Set(placed.flatMap((p) => p.ports));

  const modules = placed.flatMap((p, i) => {
    const spots = p.ports.map(at).filter((s): s is { r: number; c: number } => !!s);
    const [a, b] = spots;
    // A pair of neighbouring cells is drawn as one module spanning both; anything else cell by cell.
    const together = a && b && Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
    const boxes = together
      ? [(() => {
          const ra = rect(a.r, a.c);
          const rb = rect(b.r, b.c);
          const x = Math.min(ra.x, rb.x);
          const y = Math.min(ra.y, rb.y);
          return { x, y, w: Math.max(ra.x, rb.x) + CELL_W - x, h: Math.max(ra.y, rb.y) + CELL_H - y };
        })()]
      : spots.map((s) => rect(s.r, s.c));
    const name = shortName(p.module);
    return boxes.map((bx, k) => {
      const lines = wrapWords(name, (bx.w - 10) / (LABEL_FONT * CHAR_EM)).slice(0, 2);
      return (
        <g key={`m${i}-${k}`} className="pv-port pv-port--used" data-module={p.module}>
          <title>{`${p.ports.map(slot).join('+')}: ${moduleById(p.module)?.name ?? p.module}`}</title>
          <rect x={bx.x} y={bx.y} width={bx.w} height={bx.h} rx={8} />
          <text className="pv-port__num" x={bx.x + 7} y={bx.y + 12}>
            {p.ports.map(slot).join('+')}
          </text>
          <text className="pv-port__name" x={bx.x + bx.w / 2} y={bx.y + bx.h / 2 + 6} textAnchor="middle">
            {lines.map((l, j) => (
              <tspan key={j} x={bx.x + bx.w / 2} dy={j === 0 ? (lines.length > 1 ? -6 : 0) : 13}>
                {l}
              </tspan>
            ))}
          </text>
        </g>
      );
    });
  });

  return (
    <svg className="pv-board" viewBox={`0 0 ${width} ${height}`} width={width} role="img" aria-label={t('plan.boardLabel', { board: board.name })}>
      <rect className="pv-board__pcb" x={0} y={0} width={width} height={height} rx={14} />
      {board.layout.flatMap((row, r) =>
        row.map((cell, c) => {
          if (!cell) return null;
          const { x, y, w, h } = rect(r, c);
          const reserved = board.reserved.find((x) => x.label === cell);
          if (reserved)
            return (
              <g key={`${r}-${c}`} className="pv-port pv-port--reserved">
                <title>{t('plan.reserved')}</title>
                <rect x={x} y={y} width={w} height={h} rx={8} />
                <text x={x + w / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="central">
                  {cell}
                </text>
              </g>
            );
          if (occupied.has(`port_${cell}`)) return null;
          return (
            <g key={`${r}-${c}`} className="pv-port pv-port--free">
              <rect x={x} y={y} width={w} height={h} rx={8} />
              <text className="pv-port__num" x={x + 7} y={y + 12}>
                {cell}
              </text>
              <text x={x + w / 2} y={y + h / 2 + 6} textAnchor="middle">
                {t('plan.free')}
              </text>
            </g>
          );
        }),
      )}
      {modules}
    </svg>
  );
}

function PartsList({ plan, ports, board, focus, onFocus }: { plan: Plan; ports: PortsResult; board: BoardDef; focus?: string | null; onFocus?: (m: string | null) => void }) {
  const t = useT(creatorMessages);
  const counts = partCounts(plan.parts);
  const used = plan.parts.reduce((n, p) => n + (moduleById(p.module)?.ports ?? 0), 0);
  const portsOf = (module: string) =>
    ports.ok
      ? ports.placements
          .filter((p) => p.module === module)
          .map((p) => p.ports.map(slot).join('+'))
          .join(', ')
      : '';
  return (
    <>
      {counts.length === 0 && <p className="pv-total">{t('plan.noParts')}</p>}
      <ul className="pv-parts">
        {counts.map((c) => (
          <li key={c.module} className={`pv-part${focus === c.module ? ' is-focus' : ''}`} onMouseEnter={() => onFocus?.(c.module)} onMouseLeave={() => onFocus?.(null)}>
            <span className="pv-part__count tnum">{c.count}×</span>
            <span className="pv-part__text">
              <span className="pv-part__name">
                <i className="pv-dot" style={{ background: moduleColour(c.module) }} aria-hidden="true" />
                {moduleById(c.module)?.name ?? c.module}
              </span>
              <span className="pv-part__purpose">{c.purposes.join('; ')}</span>
            </span>
            {portsOf(c.module) && <span className="pv-part__ports tnum">{t('plan.portsAt', { ports: portsOf(c.module) })}</span>}
          </li>
        ))}
      </ul>
      <p className="pv-total tnum">
        {t('plan.total', { modules: String(plan.parts.length), used: String(used), ports: String(board.ports.length) })}
      </p>
    </>
  );
}
