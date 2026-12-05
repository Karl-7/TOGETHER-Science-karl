// The experiment as the class sets it up, drawn from the side: the board with its modules, the props round it at the
// places stagePose computes, the motion as a faint copy at its far end with an arrow, and a gentle CSS animation that
// stops under reduced motion. Plain SVG, so the server renders it too. What the children really have is drawn solid;
// what only the app draws is dashed, see-through and tagged.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { BoardDef, PortsResult, PropId, Stage } from '@together/labgen/plan';
import { boardShape, handAction, moduleColour, modulePoses } from './boardPose';
import { motionFrame, stageLayout, turnHalf, type MotionFrame, type PlacedProp, type StageLayout, type Vec3 } from './stagePose';

const PCB_T = 1.6;
/** Modules are drawn as blocks this tall (mm), about what one rises above the board. */
const MODULE_H = 10;
/** A table's legs, as a share of its length: an ordinary classroom table. */
const TABLE_LEGS = 0.6;
/** A pace that reads as a child's hand moving: seconds per back-and-forth. */
const HAND_PERIOD = 3.2;
const G = 9810; // mm/s²
/** Steps of the animation's keyframes over one period. */
const STEPS = 24;
/** Label size in screen pixels, and the width the drawing is assumed to have until it is measured (server render). */
const LABEL_PX = 12.5;
const ASSUMED_PX = 900;
/** Share of the flask's bulb the liquid fills. */
const FILL = 0.45;

export interface StageDrawingProps {
  board: BoardDef;
  ports: PortsResult;
  stage: Stage;
  /** Names for the labels, in the page's language. */
  propName: (id: PropId) => string;
  moduleName: (id: string) => string;
  drawn: string;
  cm: (n: number) => string;
  label: string;
  paused?: boolean;
}

const n = (v: number) => Math.round(v * 100) / 100;
/** World (y up) to the drawing (y down). */
const P = (x: number, y: number) => `${n(x)},${n(-y)}`;

/** The motion at phase s as an SVG matrix, from where things are at rest: the board's, the target prop's, or only the move of one point (a liquid's surface stays level). */
function matrixAt(f: MotionFrame, target = false, point?: Vec3): string {
  if (point) {
    const q = f.apply(point);
    return `matrix(1,0,0,1,${n(q[0] - point[0])},${n(-(q[1] - point[1]))})`;
  }
  const at = (x: number, y: number) => (target ? f.shiftProp([x, y, 0]) : f.apply([x, y, 0]));
  const o = at(0, 0);
  const ex = at(1, 0);
  const ey = at(0, 1);
  const [a, b, c, d] = [ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1]];
  return `matrix(${n(a)},${n(-b)},${n(-c)},${n(d)},${n(o[0])},${n(-o[1])})`;
}

/** Phase over one period, starting at rest: a turn swings out from level, a move goes out from where it starts. */
const phase = (l: StageLayout, t: number) => (l.motion === 'approach' || l.motion === 'bring' ? -Math.cos(2 * Math.PI * t) : Math.sin(2 * Math.PI * t));

export function StageDrawing({ board, ports, stage, propName, moduleName, drawn, cm, label, paused = false }: StageDrawingProps) {
  const id = `st${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const l = stageLayout(stage, board, ports, MODULE_H);
  const span = Math.max(l.max[0] - l.min[0], l.max[1] - l.min[1]);
  // Room round the scene for the labels and arrows, from the scene's own size.
  const m = span * 0.14;
  const vb = {
    x: l.min[0] - m,
    y: -(l.max[1] + m),
    w: l.max[0] - l.min[0] + 2 * m,
    h: l.max[1] - l.min[1] + 2 * m,
  };
  // Labels keep one size on screen: drawing units per pixel, measured once the drawing is on the page.
  const svg = useRef<SVGSVGElement>(null);
  const [unit, setUnit] = useState(vb.w / ASSUMED_PX);
  useEffect(() => {
    const el = svg.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => el.clientWidth && el.clientHeight && setUnit(Math.max(vb.w / el.clientWidth, vb.h / el.clientHeight));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [vb.w, vb.h]);
  const fs = LABEL_PX * unit;
  const moving = l.motion !== 'still';
  const period = l.motion === 'swing' && l.hook ? 2 * Math.PI * Math.sqrt((l.hook[1] - l.board.centre[1]) / G) : HAND_PERIOD;
  // The flask rides on the board; its liquid stays level in the world, so it only moves with the bulb's centre while
  // the glass tips.
  const flask = l.props.find((p) => p.id === 'flask');
  const bulb = flask && boardToWorld(l, flaskCentre(flask));
  const keys = (kind: 'm' | 't' | 'l') =>
    Array.from({ length: STEPS + 1 }, (_, i) => {
      const f = motionFrame(l, phase(l, i / STEPS));
      return `${n((i / STEPS) * 100)}%{transform:${matrixAt(f, kind === 't', kind === 'l' ? bulb : undefined)}}`;
    }).join('');
  const all = `.${id}m,.${id}t,.${id}l`;
  const css = moving
    ? `@keyframes ${id}m{${keys('m')}}@keyframes ${id}t{${keys('t')}}@keyframes ${id}l{${keys('l')}}` +
      `${all}{transform-box:view-box;transform-origin:0 0;animation:${id}m ${n(period)}s linear infinite}.${id}t{animation-name:${id}t}.${id}l{animation-name:${id}l}` +
      `@media (prefers-reduced-motion:reduce){${all}{animation:none}}:root[data-reduced-motion] :is(${all}){animation:none}`
    : '';
  // One faint copy at the far end of the motion; the arrow says it goes both ways.
  const extremes = moving ? [1] : [];
  const table = l.props.find((p) => p.rest === 'support');
  const string = l.props.find((p) => p.rest === 'hang');
  const room = l.props.filter((p) => p.rest !== 'ride' && p.rest !== 'hang' && p.rest !== 'support').sort((a, b) => a.at[2] - b.at[2]);
  const target = l.props[l.target];
  // What stands still in the room; a prop the children bring is drawn with its motion instead.
  const still = room.filter((p) => p !== target || l.motion !== 'bring');
  const tag = (p: PlacedProp) => (p.real ? propName(p.id) : `${propName(p.id)} (${drawn})`);

  const mover = () => (
    <>
      {string && l.hook && (
        <line x1={n(l.hook[0])} y1={n(-l.hook[1])} x2={n(l.board.centre[0])} y2={n(-(l.board.centre[1] + l.board.half[1]))} className="st-string" />
      )}
      <g transform={`translate(${P(l.board.at[0], l.board.at[1])}) rotate(${n((-l.board.rz * 180) / Math.PI)})`}>
        <BoardSide board={board} ports={ports} sensing={stage.module} />
        {l.props
          .filter((p) => p.rest === 'ride')
          .map((p) => (
            <PropIcon key={p.index} p={p} />
          ))}
        {l.holder && <PropIcon p={l.holder} />}
      </g>
    </>
  );

  // The beam from the sensor to what it measures, and the distance on it.
  const beam = stage.module && handAction(stage.module) === 'near' && target ? beamOf(l, target) : null;
  const labelAt = (p: PlacedProp): [number, number] => {
    const h = turnHalf(p.half, p.rz);
    const top = Math.min(p.at[1] + h[1] + fs * 0.6, l.max[1] + m * 0.6);
    return [Math.min(Math.max(p.at[0], vb.x + fs * 4), vb.x + vb.w - fs * 4), top];
  };
  const wallLabel = (p: PlacedProp): [number, number] => [p.at[0] - p.half[0] - fs * 0.4, l.origin[1] + fs * 1.6];
  // A ruler's at its far end from the sensor, clear of the board.
  const alongLabel = (p: PlacedProp): [number, number] => {
    const h = turnHalf(p.half, p.rz);
    return [p.at[0] + l.axis[0] * h[0] - (l.axis[0] ? fs * 2 : 0), p.at[1] + l.axis[1] * h[1] + h[1] * (1 - Math.abs(l.axis[1])) + fs * 0.5];
  };

  return (
    <svg
      ref={svg}
      className="st-svg"
      viewBox={`${n(vb.x)} ${n(vb.y)} ${n(vb.w)} ${n(vb.h)}`}
      role="img"
      aria-label={label}
      data-paused={paused || undefined}
      style={{ fontSize: n(fs) }}
    >
      <defs>
        <marker id={`${id}a`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" className="st-arrowhead" />
        </marker>
      </defs>
      {css && <style>{css}</style>}
      {/* the surface the board rests on, or the floor under a table */}
      {table ? <Table p={table} /> : l.pose !== 'held' && <line x1={n(vb.x)} x2={n(vb.x + vb.w)} y1={0} y2={0} className="st-floor" />}
      {l.hook && <line x1={n(l.hook[0] - fs * 1.5)} x2={n(l.hook[0] + fs * 1.5)} y1={n(-l.hook[1])} y2={n(-l.hook[1])} className="st-hook" />}
      {still.map((p) => (
        <PropIcon key={p.index} p={p} />
      ))}
      {beam && (
        <g className="st-beam">
          {/* The beam leaves the sensor and stops at what it measures, wherever either has moved: a long line that moves
              with the board (or, when the prop is brought, back from the prop), cut where the other one stands. */}
          <clipPath id={`${id}c`}>
            <rect {...beamClip(l, beam, vb, l.motion === 'bring')} />
          </clipPath>
          <g clipPath={`url(#${id}c)`}>
            {l.motion === 'bring' ? (
              <g className={`${id}t`}>
                <line x1={n(beam.to[0])} y1={n(-beam.to[1])} x2={n(beam.to[0] - l.axis[0] * (vb.w + vb.h))} y2={n(-(beam.to[1] - l.axis[1] * (vb.w + vb.h)))} />
              </g>
            ) : (
              <g className={moving ? `${id}m` : undefined}>
                <line
                  x1={n(beam.from[0])}
                  y1={n(-beam.from[1])}
                  x2={n(beam.from[0] + l.axis[0] * (vb.w + vb.h))}
                  y2={n(-(beam.from[1] + l.axis[1] * (vb.w + vb.h)))}
                />
              </g>
            )}
          </g>
          <text x={n((beam.from[0] + beam.to[0]) / 2)} y={n(-(beam.from[1] + beam.to[1]) / 2 - fs * 0.5)} textAnchor="middle">
            {cm(stage.props[l.target]!.distance)}
          </text>
        </g>
      )}
      {extremes.map((s) =>
        l.motion === 'bring' && target ? (
          <g key={s} className="st-ghost" transform={matrixAt(motionFrame(l, s), true)}>
            <PropIcon p={target} />
          </g>
        ) : (
          <g key={s} className="st-ghost" transform={matrixAt(motionFrame(l, s))}>
            {mover()}
          </g>
        ),
      )}
      <g className={moving && l.motion !== 'bring' ? `${id}m` : undefined}>
        {mover()}
        <g className="st-labels">
          {stage.module && (
            // Under the sensor on the side it faces: below the beam for a board that looks sideways, under the surface for one that looks up.
            <text
              x={n(Math.abs(l.axis[0]) > 0 ? l.origin[0] + fs * 0.5 : l.origin[0])}
              y={n(-(Math.abs(l.axis[0]) > 0 ? l.origin[1] - fs * 1.5 : -fs * 1.4))}
              textAnchor={Math.abs(l.axis[0]) > 0 ? 'start' : 'middle'}
              className="st-module"
            >
              {moduleName(stage.module)}
            </text>
          )}
        </g>
      </g>
      {flask && bulb && (
        <>
          {extremes.map((s) => (
            <g key={s} className="st-ghost" transform={matrixAt(motionFrame(l, s), false, bulb)}>
              <Liquid c={bulb} r={flask.half[0]} />
            </g>
          ))}
          <g className={moving ? `${id}l` : undefined}>
            <Liquid c={bulb} r={flask.half[0]} />
          </g>
        </>
      )}
      {l.motion === 'bring' && target && (
        <g className={`${id}t`}>
          <PropIcon p={target} />
          <g className="st-labels">
            <text x={n(labelAt(target)[0])} y={n(-labelAt(target)[1])} textAnchor="middle" className={target.real ? undefined : 'is-drawn'}>
              {tag(target)}
            </text>
          </g>
        </g>
      )}
      {moving && <MotionArrow l={l} marker={`url(#${id}a)`} reach={m} />}
      <g className="st-labels">
        {still.map((p) => {
          const [x, y] = p.id === 'wall' ? wallLabel(p) : p.rest === 'along' ? alongLabel(p) : labelAt(p);
          return (
            <text key={p.index} x={n(x)} y={n(-y)} textAnchor={p.id === 'wall' ? 'end' : 'middle'} className={p.real ? undefined : 'is-drawn'}>
              {tag(p)}
            </text>
          );
        })}
        {l.props
          .filter((p) => p.rest === 'ride' || p.rest === 'hang' || p.rest === 'support')
          .map((p) => {
            const at: Vec3 =
              p.rest === 'ride'
                ? boardToWorld(l, p.at)
                : p.rest === 'hang' && l.hook
                  ? [l.hook[0] + fs * 0.5, (l.hook[1] + l.board.centre[1]) / 2, 0]
                  : [p.at[0] + p.half[0] * 0.5, p.at[1] - fs * 1.2, 0];
            const x = Math.min(Math.max(at[0], vb.x + fs * 4), vb.x + vb.w - fs * 4);
            const y = p.rest === 'ride' ? Math.min(at[1] + p.half[1] + fs * 0.6, l.max[1] + m * 0.6) : at[1];
            return (
              <text key={p.index} x={n(x)} y={n(-y)} textAnchor={p.rest === 'hang' ? 'start' : 'middle'} className={p.real ? undefined : 'is-drawn'}>
                {tag(p)}
              </text>
            );
          })}
      </g>
    </svg>
  );
}

const boardToWorld = (l: StageLayout, p: Vec3): Vec3 => {
  const c = Math.cos(l.board.rz);
  const s = Math.sin(l.board.rz);
  return [p[0] * c - p[1] * s + l.board.at[0], p[0] * s + p[1] * c + l.board.at[1], p[2] + l.board.at[2]];
};

/**
 * Where the beam may show, in the drawing: everything short of the target's face (or, for a prop that is brought,
 * everything past the sensor).
 */
function beamClip(l: StageLayout, b: { from: Vec3; to: Vec3 }, vb: { x: number; y: number; w: number; h: number }, past: boolean) {
  const side = Math.abs(l.axis[0]) > 0;
  const cut = past ? b.from : b.to;
  const sign = (side ? l.axis[0] : l.axis[1]) * (past ? -1 : 1);
  if (side) {
    const x = cut[0];
    return sign > 0 ? { x: vb.x, y: vb.y, width: Math.max(x - vb.x, 0), height: vb.h } : { x, y: vb.y, width: Math.max(vb.x + vb.w - x, 0), height: vb.h };
  }
  const y = -cut[1];
  return sign > 0 ? { x: vb.x, y, width: vb.w, height: Math.max(vb.y + vb.h - y, 0) } : { x: vb.x, y: vb.y, width: vb.w, height: Math.max(y - vb.y, 0) };
}

/** From the sensor along where it looks, to the near face of what it measures. */
function beamOf(l: StageLayout, t: PlacedProp): { from: Vec3; to: Vec3 } {
  const h = turnHalf(t.half, t.rz);
  const along = Math.abs(l.axis[0]) * h[0] + Math.abs(l.axis[1]) * h[1];
  const face = [t.at[0] - l.axis[0] * along, t.at[1] - l.axis[1] * along];
  const reach = (face[0]! - l.origin[0]) * l.axis[0] + (face[1]! - l.origin[1]) * l.axis[1];
  return {
    from: l.origin,
    to: [l.origin[0] + l.axis[0] * reach, l.origin[1] + l.axis[1] * reach, 0],
  };
}

/** The board seen edge on: the PCB, and each module as a block in its role's colour, the sensing one strongest. */
function BoardSide({ board, ports, sensing }: { board: BoardDef; ports: PortsResult; sensing?: string }) {
  const L = boardShape(board).length;
  return (
    <g className="st-board">
      <rect x={n(-L / 2)} y={n(-PCB_T)} width={n(L)} height={PCB_T} className="st-pcb" />
      {modulePoses(board, ports).map((p) => {
        // Its width along the board as seen from the side, whichever way it is turned.
        const w = Math.abs(Math.cos(p.ry)) * p.size[0] + Math.abs(Math.sin(p.ry)) * p.size[1];
        return (
          <rect
            key={p.key}
            x={n(p.x - w / 2)}
            y={n(-(PCB_T + MODULE_H))}
            width={n(w)}
            height={MODULE_H}
            rx={1.5}
            fill={moduleColour(p.module)}
            className={p.module === sensing ? 'st-mod is-sensing' : 'st-mod'}
            data-module={p.module}
          />
        );
      })}
    </g>
  );
}

/** A prop as a simple shape in its own frame (x away from the board, up), at its place. */
function PropIcon({ p }: { p: PlacedProp }) {
  const [hx, hy] = p.half;
  let body: ReactNode;
  switch (p.id) {
    case 'wall':
      body = <rect x={-hx} y={-hy} width={2 * hx} height={2 * hy} fill="#d8d3c8" />;
      break;
    case 'book':
      body = (
        <>
          <rect x={-hx} y={-hy} width={2 * hx} height={2 * hy} rx={hy * 0.3} fill="#a8443b" />
          <rect x={-hx * 0.92} y={-hy * 0.6} width={hx * 1.9} height={hy * 1.2} fill="#f2ede1" />
        </>
      );
      break;
    case 'hand':
      // Seen from the side: a flat hand, fingertips rounded toward +x.
      body = <path d={`M${-hx},${-hy * 0.8} L${hx - hy},${-hy} A${hy},${hy} 0 0 1 ${hx - hy},${hy} L${-hx},${hy * 0.8} Z`} fill="#e2ae8a" />;
      break;
    case 'box':
      body = (
        <>
          <rect x={-hx} y={-hy} width={2 * hx} height={2 * hy} fill="#c19a6b" />
          <line x1={-hx} x2={hx} y1={-hy * 0.6} y2={-hy * 0.6} />
        </>
      );
      break;
    case 'ball':
      body = (
        <>
          <circle r={hx} fill="#e05a3a" />
          <circle cx={-hx * 0.35} cy={-hx * 0.35} r={hx * 0.22} fill="#ffffff" fillOpacity={0.45} stroke="none" />
        </>
      );
      break;
    case 'cup':
      body = (
        <>
          <path
            d={`M${-hx * 0.78},${hy * 0.94} L${-hx * 0.93},${-hy * 0.28} L${hx * 0.93},${-hy * 0.28} L${hx * 0.78},${hy * 0.94} Z`}
            fill="#8fc3e6"
            stroke="none"
          />
          <path d={`M${-hx},${-hy} L${-hx * 0.8},${hy} L${hx * 0.8},${hy} L${hx},${-hy}`} fill="#ffffff" fillOpacity={0.25} />
        </>
      );
      break;
    case 'lamp':
      // A base at the back, a post, an arm toward the board and a shade opening down at it.
      body = (
        <>
          <rect x={hx * 0.25} y={hy * 0.9} width={hx * 0.7} height={hy * 0.1} fill="#3c4048" />
          <line x1={hx * 0.6} x2={hx * 0.6} y1={hy * 0.9} y2={-hy * 0.8} />
          <line x1={hx * 0.6} x2={-hx * 0.45} y1={-hy * 0.8} y2={-hy * 0.8} />
          <path d={`M${-hx * 0.3},${-hy * 0.85} L${-hx},${-hy * 0.4} L${-hx * 0.35},${-hy * 0.2} Z`} fill="#d9a441" />
        </>
      );
      break;
    case 'candle':
      body = (
        <>
          <rect x={-hx} y={-hy * 0.5} width={2 * hx} height={hy * 1.5} fill="#f3ead2" />
          <path d={`M0,${-hy} Q${hx * 0.9},${-hy * 0.65} 0,${-hy * 0.52} Q${-hx * 0.9},${-hy * 0.65} 0,${-hy} Z`} fill="#ffb347" />
        </>
      );
      break;
    case 'flask': {
      // The glass only: its liquid is drawn level in the world, apart from it.
      const r = hx;
      const neck = r * 0.3;
      const ny = hy - r - r * Math.cos(Math.asin(neck / r));
      body = <path d={`M${-neck},${-hy} L${-neck},${ny} A${r},${r} 0 1 0 ${neck},${ny} L${neck},${-hy}`} fill="#d6ecf7" />;
      break;
    }
    case 'ruler':
      body = <Ruler hx={hx} hy={hy} hz={p.half[2]} />;
      break;
    case 'table':
    case 'string':
      body = null; // drawn by Table and with the board
      break;
  }
  return (
    <g
      transform={`translate(${P(p.at[0], p.at[1])}) rotate(${n((-p.rz * 180) / Math.PI)})`}
      className={p.real ? 'st-prop' : 'st-prop is-drawn'}
      data-prop={p.id}
    >
      {body}
    </g>
  );
}

/** A ruler seen from the side, its marks every centimetre (longer every five and ten) at true scale. */
function Ruler({ hx, hy, hz }: { hx: number; hy: number; hz: number }) {
  // Seen from the side the ruler is thin; it is drawn as wide as its face so its marks can be read.
  const w = Math.max(hy, hz * 0.5);
  const ticks = Math.floor((2 * hx) / 10);
  return (
    <>
      <rect x={-hx} y={-w} width={2 * hx} height={2 * w} fill="#e9c46a" />
      {Array.from({ length: ticks - 1 }, (_, i) => i + 1).map((k) => (
        <line key={k} x1={-hx + k * 10} x2={-hx + k * 10} y1={-w} y2={-w + 2 * w * (k % 10 === 0 ? 0.7 : k % 5 === 0 ? 0.5 : 0.3)} className="st-tick" />
      ))}
    </>
  );
}

/** The table under the board: its top at the surface, on legs. */
function Table({ p }: { p: PlacedProp }) {
  const [hx, hy] = p.half;
  const legs = p.size * TABLE_LEGS;
  return (
    <g transform={`translate(${P(p.at[0], p.at[1])})`} className="st-prop" data-prop="table">
      {[-1, 1].map((a) => (
        <rect key={a} x={a * hx * 0.9 - hy} y={hy} width={2 * hy} height={legs} fill="#a27650" />
      ))}
      <rect x={-hx} y={-hy} width={2 * hx} height={2 * hy} fill="#b98a5e" />
    </g>
  );
}

/** The motion as an arrow: along the line for a move, an arc round the pivot for a tip or a swing, round the board for a turn. */
function MotionArrow({ l, marker, reach }: { l: StageLayout; marker: string; reach: number }) {
  const line = (a: [number, number], b: [number, number]) => <path d={`M${P(...a)} L${P(...b)}`} className="st-arrow" markerEnd={marker} />;
  // Beside the line the motion runs along, on the side away from the sensor's beam.
  const side: [number, number] = [l.axis[1], -l.axis[0]];
  switch (l.motion) {
    case 'approach': {
      const o = l.board.centre;
      const off = turnHalf(l.board.half, 0)[Math.abs(l.axis[0]) > 0 ? 1 : 0] + reach * 0.35;
      const a: [number, number] = [o[0] + side[0] * off, o[1] + side[1] * off];
      return line(a, [a[0] + l.axis[0] * l.amount, a[1] + l.axis[1] * l.amount]);
    }
    case 'bring': {
      const t = l.props[l.target]!;
      const h = turnHalf(t.half, t.rz);
      const off = (Math.abs(l.axis[0]) > 0 ? h[1] : h[0]) + reach * 0.25;
      const a: [number, number] = [t.at[0] - side[0] * off, t.at[1] - side[1] * off];
      return line(a, [a[0] - l.axis[0] * l.amount, a[1] - l.axis[1] * l.amount]);
    }
    case 'tilt':
    case 'swing': {
      const f = motionFrame(l, 0);
      const pivot = f.rot.pivot;
      // Round the far end of the board from the pivot.
      const end: Vec3 =
        l.motion === 'swing'
          ? [l.board.centre[0], l.board.centre[1] - l.board.half[1] - reach * 0.2, 0]
          : [l.board.centre[0] + l.board.half[0] + reach * 0.15, l.board.centre[1] + l.board.half[1] + (Math.abs(l.axis[0]) > 0 ? reach * 0.15 : 0), 0];
      const r = Math.hypot(end[0] - pivot[0], end[1] - pivot[1]);
      const base = Math.atan2(end[1] - pivot[1], end[0] - pivot[0]);
      const pt = (t: number): [number, number] => [pivot[0] + r * Math.cos(base + t), pivot[1] + r * Math.sin(base + t)];
      const [a, b] = [pt(-l.amount), pt(l.amount)];
      return (
        <path
          d={`M${P(...a)} A${n(r)},${n(r)} 0 ${2 * l.amount > Math.PI ? 1 : 0} 0 ${P(...b)}`}
          className="st-arrow"
          markerStart={marker}
          markerEnd={marker}
        />
      );
    }
    case 'turn': {
      // An ellipse round the board's upright axis, seen from the side.
      const c = l.board.centre;
      const rx = Math.max(l.board.half[0], l.board.half[2]) + reach * 0.2;
      const ry = rx * 0.25;
      const y = c[1] + l.board.half[1] + reach * 0.2;
      return <path d={`M${P(c[0] - rx, y)} A${n(rx)},${n(ry)} 0 1 0 ${P(c[0] + rx * 0.7, y + ry * 0.7)}`} className="st-arrow" markerEnd={marker} />;
    }
    case 'still':
      return null;
  }
}

/** The centre of a flask's bulb in the board's frame (its box centre, its own up turned by its rz). */
function flaskCentre(p: PlacedProp): Vec3 {
  const d = -p.half[1] + p.half[0];
  return [p.at[0] - Math.sin(p.rz) * d, p.at[1] + Math.cos(p.rz) * d, p.at[2]];
}

/** Liquid in a round bulb of radius r round c: whatever way the glass tips, its surface is level at the same height. */
function Liquid({ c, r }: { c: Vec3; r: number }) {
  const R = r * 0.94;
  const d = R * (2 * FILL - 1);
  const w = Math.sqrt(R * R - d * d);
  return (
    <path
      d={`M${P(c[0] - w, c[1] + d)} A${n(R)},${n(R)} 0 ${d > 0 ? 1 : 0} 0 ${P(c[0] + w, c[1] + d)} Z`}
      fill="#3d8bd4"
      className="st-prop is-drawn st-liquid"
    />
  );
}
