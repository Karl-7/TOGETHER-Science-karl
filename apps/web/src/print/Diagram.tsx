// Setup diagrams drawn from manifest data only: the scene template picks the layout; variable labels,
// units and trial values label the dimensions; setup step ids number the parts. Nothing here carries
// measured geometry, so every diagram is marked "not to scale".
import { useId, type CSSProperties, type ReactNode } from 'react';
import { prettyUnit } from '@together/units';
import type { ExperimentManifest, Variable } from '@together/protocol';
import type { Strings } from './strings';
import { channelLabel } from './source';

const PART_STEPS: Record<string, string[]> = {
  pivot: ['pivot', 'clamp', 'stand'],
  length: ['length'],
  sensor: ['sensor', 'mount', 'board'],
  backstop: ['backstop', 'background'],
  wall: ['wall'],
  target: ['target', 'card'],
  release: ['amplitude', 'release'],
  track: ['track'],
};

/** 1-based setup step number for a diagram part, if the manifest has a matching step id. */
export function stepFor(m: ExperimentManifest, part: string): number | undefined {
  const ids = PART_STEPS[part] ?? [part];
  const i = m.apparatus.setup.findIndex((s) => ids.includes(s.id));
  return i >= 0 ? i + 1 : undefined;
}

/** Values a variable takes across trials, from the acquisition conditions. */
export function conditionValues(m: ExperimentManifest, variableId: string): number[] {
  return m.acquisition.trials.conditions.find((c) => c.variable === variableId)?.values ?? [];
}

/** A value to the reading's resolution (0.001 m -> 0.400), else as written. */
export function formatValue(v: Variable, x: number): string {
  const res = v.source.kind === 'manual' ? v.source.resolution : undefined;
  const dp = res !== undefined && res < 1 ? Math.min(6, Math.round(-Math.log10(res))) : undefined;
  return dp !== undefined ? x.toFixed(dp) : String(x);
}

/** "L = 0.40, 0.60, 0.80 m" style dimension text for a manual variable. */
export function dimensionText(m: ExperimentManifest, v: Variable, symbol?: string): string {
  const vals = conditionValues(m, v.id);
  const unit = prettyUnit(v.unit);
  const fmt = (x: number) => formatValue(v, x);
  const head = symbol ?? v.label;
  return vals.length ? `${head} = ${vals.map(fmt).join(', ')} ${unit}` : `${head} (${unit})`;
}

const manualLengths = (m: ExperimentManifest) =>
  m.variables.filter((v) => v.quantity === 'length' && (v.source.kind === 'manual' || v.source.kind === 'condition'));

function Markers({ id }: { id: string }) {
  return (
    <defs>
      <marker id={`${id}-a`} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 1 L10 5 L0 9 z" fill="currentColor" />
      </marker>
      <pattern id={`${id}-h`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="1" />
      </pattern>
    </defs>
  );
}

/** A dimension line with arrowheads at both ends and extension ticks. */
function Dim({ x1, y1, x2, y2, id, children, side = 'right' }: { x1: number; y1: number; x2: number; y2: number; id: string; children: ReactNode; side?: 'right' | 'left' | 'above' | 'below' }) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const vertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
  const tick = 5;
  const anchor = side === 'left' ? 'end' : side === 'right' ? 'start' : 'middle';
  const tx = side === 'left' ? mx - 6 : side === 'right' ? mx + 6 : mx;
  const ty = side === 'above' ? my - 6 : side === 'below' ? my + 13 : my + 4;
  return (
    <g className="pc-dim">
      {vertical ? (
        <>
          <line x1={x1 - tick} y1={y1} x2={x1 + tick} y2={y1} />
          <line x1={x2 - tick} y1={y2} x2={x2 + tick} y2={y2} />
        </>
      ) : (
        <>
          <line x1={x1} y1={y1 - tick} x2={x1} y2={y1 + tick} />
          <line x1={x2} y1={y2 - tick} x2={x2} y2={y2 + tick} />
        </>
      )}
      <line x1={x1} y1={y1} x2={x2} y2={y2} markerStart={`url(#${id}-a)`} markerEnd={`url(#${id}-a)`} />
      <text x={tx} y={ty} textAnchor={anchor} className="pc-dim__text">
        {children}
      </text>
    </g>
  );
}

/** Numbered callout linking a part to its setup step. */
function Step({ x, y, n }: { x: number; y: number; n?: number }) {
  if (!n) return null;
  return (
    <g className="pc-step">
      <circle cx={x} cy={y} r={8.5} />
      <text x={x} y={y + 3.8} textAnchor="middle">
        {n}
      </text>
    </g>
  );
}

function SensorGlyph({ x, y, facing, label }: { x: number; y: number; facing: 'left' | 'right'; label: string }) {
  const w = 22;
  const h = 16;
  const bx = facing === 'left' ? x : x - w;
  const lens = facing === 'left' ? x : x;
  return (
    <g>
      <rect x={bx} y={y - h / 2} width={w} height={h} rx={2.5} className="pc-solid" />
      <rect x={lens - 2} y={y - 3} width={4} height={6} className="pc-ink" />
      <text x={bx + w / 2} y={y - h / 2 - 6} textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

function Cone({ x, y, toX, spread }: { x: number; y: number; toX: number; spread: number }) {
  return <path d={`M${x} ${y} L${toX} ${y - spread} M${x} ${y} L${toX} ${y + spread}`} className="pc-fov" />;
}

function Frame({ title, note, children, viewBox, label }: { title: string; note: string; children: ReactNode; viewBox: string; label: string }) {
  return (
    <figure className="pc-figure" style={{ '--vbw': viewBox.split(' ')[2] } as CSSProperties}>
      <svg viewBox={viewBox} role="img" aria-label={label} className="pc-svg">
        {children}
      </svg>
      <figcaption>
        <span>{title}</span>
        <span className="pc-figure__note">{note}</span>
      </figcaption>
    </figure>
  );
}

function PendulumDiagram({ m, t }: { m: ExperimentManifest; t: Strings }) {
  const id = useId().replace(/:/g, '');
  const lengths = manualLengths(m);
  const L = lengths.find((v) => v.role === 'independent') ?? lengths.find((v) => /length|\bL\b/i.test(v.label)) ?? lengths[0];
  const release = lengths.find((v) => v !== L && v.role === 'controlled');
  const cap = m.apparatus.requires[0]?.accepts[0];
  const sensorName = cap ? channelLabel(cap) ?? cap : t.sensor;
  const hasBackstop = stepFor(m, 'backstop') !== undefined;
  const aria = `${t.frontView}: ${t.pivot}, ${L ? dimensionText(m, L, 'L') : ''}. ${t.sideView}: ${t.sensor} ${t.lowest}${hasBackstop ? `, ${t.backstop}` : ''}.`;
  // Front view geometry.
  const px = 120;
  const py = 34;
  const by = 196;
  const ang = 0.24;
  const sl = by - py;
  const dx = px + Math.sin(ang) * sl;
  const dy = py + Math.cos(ang) * sl;
  return (
    <div className="pc-diagram">
      <Frame title={t.frontView} note="" viewBox="0 0 300 270" label={aria}>
        <Markers id={id} />
        <rect x={60} y={py - 12} width={120} height={12} fill={`url(#${id}-h)`} className="pc-thin" />
        <line x1={60} y1={py} x2={180} y2={py} className="pc-thick" />
        <circle cx={px} cy={py} r={3} className="pc-ink" />
        <text x={px + 8} y={py - 16}>{t.pivot}</text>
        <Step x={px - 24} y={py - 20} n={stepFor(m, 'pivot')} />
        <line x1={px} y1={py} x2={px} y2={by} className="pc-line" />
        <circle cx={px} cy={by} r={11} className="pc-solid" />
        <circle cx={px} cy={by} r={1.6} className="pc-ink" />
        <line x1={px} y1={py} x2={dx} y2={dy} className="pc-ghost" />
        <circle cx={dx} cy={dy} r={11} className="pc-ghost" />
        <text x={px - 16} y={by - 8} textAnchor="end">{t.bob}</text>
        <text x={px} y={by + 24} textAnchor="middle" className="pc-small">{t.lowest}</text>
        {L && (
          <>
            <Dim x1={px - 40} y1={py} x2={px - 40} y2={by} id={id} side="left">
              L
            </Dim>
            <text x={px + 20} y={(py + by) / 2} className="pc-dim__text">
              {dimensionText(m, L, 'L')}
            </text>
            <line x1={px - 46} y1={by} x2={px - 12} y2={by} className="pc-thin pc-dash" />
            <Step x={px - 52} y={py + 30} n={stepFor(m, 'length')} />
          </>
        )}
        {release && (
          <>
            <Dim x1={px} y1={by + 40} x2={dx} y2={by + 40} id={id} side="below">
              {''}
            </Dim>
            <text x={150} y={by + 64} textAnchor="middle" className="pc-small">
              {`${release.label} (${prettyUnit(release.unit)})`}
            </text>
            <line x1={dx} y1={dy + 12} x2={dx} y2={by + 46} className="pc-thin pc-dash" />
            <Step x={dx + 18} y={by + 40} n={stepFor(m, 'release')} />
          </>
        )}
      </Frame>
      <Frame title={t.sideView} note={t.notToScale} viewBox="0 0 300 270" label={aria}>
        <Markers id={`${id}s`} />
        <line x1={10} y1={226} x2={290} y2={226} className="pc-thick" />
        <text x={14} y={242} className="pc-small">{t.table}</text>
        <rect x={30} y={196} width={34} height={30} className="pc-thin" fill={`url(#${id}s-h)`} />
        <SensorGlyph x={64} y={186} facing="right" label={sensorName} />
        <Step x={16} y={211} n={stepFor(m, 'sensor')} />
        <Cone x={64} y={186} toX={hasBackstop ? 246 : 230} spread={34} />
        <text x={196} y={148} textAnchor="middle" className="pc-small">{t.fieldOfView}</text>
        <line x1={140} y1={20} x2={140} y2={175} className="pc-line" />
        <circle cx={140} cy={186} r={11} className="pc-solid" />
        <text x={140} y={16} textAnchor="middle" className="pc-small">{t.pivot}</text>
        <line x1={64} y1={186} x2={129} y2={186} className="pc-thin pc-dash" />
        {hasBackstop && (
          <>
            <rect x={246} y={92} width={10} height={134} className="pc-solid" />
            <text x={251} y={84} textAnchor="middle">{t.backstop}</text>
            <Step x={274} y={110} n={stepFor(m, 'backstop')} />
          </>
        )}
      </Frame>
    </div>
  );
}

/** Sensor looking along a bench at a target or wall; manual length variables become stacked dimensions. */
function BenchDiagram({ m, t, scene }: { m: ExperimentManifest; t: Strings; scene: string }) {
  const id = useId().replace(/:/g, '');
  const cap = m.apparatus.requires[0]?.accepts[0] ?? '';
  const isRange = cap.startsWith('tof.');
  const sensorName = channelLabel(cap) ?? t.sensor;
  if (!isRange) return <GenericDiagram m={m} t={t} />;
  const dims = manualLengths(m).slice(0, 3);
  const lattice = scene === 'tof-lattice';
  const track = scene === 'linear-track';
  const farX = 270;
  const sy = 96;
  const aria = `${sensorName}; ${dims.map((d) => dimensionText(m, d)).join('; ')}`;
  return (
    <div className="pc-diagram pc-diagram--wide">
      <Frame title={t.sideView} note={t.notToScale} viewBox="0 0 600 250" label={aria}>
        <Markers id={id} />
        <line x1={10} y1={150} x2={590} y2={150} className="pc-thick" />
        <text x={14} y={166} className="pc-small">{track ? t.track : t.table}</text>
        <SensorGlyph x={60} y={sy} facing="right" label={sensorName} />
        <Step x={30} y={92} n={stepFor(m, 'sensor')} />
        <Cone x={60} y={sy} toX={lattice ? 470 : 330} spread={lattice ? 50 : 40} />
        <text x={200} y={sy - 26} textAnchor="middle" className="pc-small">{t.fieldOfView}</text>
        {lattice ? (
          <>
            <rect x={470} y={40} width={10} height={110} className="pc-solid" />
            <text x={475} y={32} textAnchor="middle">{t.wall}</text>
            <Step x={500} y={56} n={stepFor(m, 'wall')} />
            <g className="pc-grid">
              {Array.from({ length: 9 }, (_, i) => (
                <g key={i}>
                  <line x1={510 + i * 9} y1={70} x2={510 + i * 9} y2={142} />
                  <line x1={510} y1={70 + i * 9} x2={582} y2={70 + i * 9} />
                </g>
              ))}
            </g>
            <text x={546} y={62} textAnchor="middle" className="pc-small">8 × 8</text>
          </>
        ) : (
          <>
            <rect x={farX} y={sy - 30} width={6} height={60} className="pc-solid" />
            <text x={farX + 3} y={sy - 38} textAnchor="middle">{t.target}</text>
            <Step x={farX + 24} y={sy - 30} n={stepFor(m, 'target')} />
            {track && (
              <line x1={farX + 14} y1={sy} x2={farX + 80} y2={sy} className="pc-line" markerEnd={`url(#${id}-a)`} />
            )}
            {track && <text x={farX + 47} y={sy - 6} textAnchor="middle" className="pc-small">{t.motion}</text>}
          </>
        )}
        {dims.map((d, i) => {
          const x2 = lattice ? (d.label.toLowerCase().includes('wall') ? 470 : 360) : farX;
          const y = 186 + i * 26;
          return (
            <Dim key={d.id} x1={60} y1={y} x2={x2} y2={y} id={id} side="right">
              {''}
            </Dim>
          );
        })}
        {dims.map((d, i) => (
          <text key={`${d.id}-t`} x={66} y={180 + i * 26} className="pc-dim__text">
            {dimensionText(m, d)}
          </text>
        ))}
        {lattice && dims.some((d) => !d.label.toLowerCase().includes('wall')) && (
          <rect x={360} y={96} width={40} height={54} className="pc-ghost" />
        )}
      </Frame>
    </div>
  );
}

/** Any other instrument: the board and module, with the measured channel and the manual readings. */
function GenericDiagram({ m, t }: { m: ExperimentManifest; t: Strings }) {
  const id = useId().replace(/:/g, '');
  const caps = m.apparatus.requires.map((r) => r.accepts[0]!);
  const manual = m.variables.filter((v) => v.source.kind === 'manual').slice(0, 4);
  return (
    <div className="pc-diagram pc-diagram--wide">
      <Frame title="" note={t.notToScale} viewBox="0 0 600 170" label={caps.map((c) => channelLabel(c) ?? c).join(', ')}>
        <Markers id={id} />
        <rect x={30} y={40} width={140} height={90} rx={8} className="pc-solid" />
        <text x={100} y={150} textAnchor="middle">Atech board</text>
        {caps.map((c, i) => (
          <g key={c}>
            <rect x={50 + i * 50} y={60} width={40} height={30} rx={3} className="pc-ink-outline" />
            <line x1={70 + i * 50} y1={60} x2={70 + i * 50} y2={28} className="pc-thin pc-dash" />
            <text x={200} y={58 + i * 18}>{channelLabel(c) ?? c}</text>
          </g>
        ))}
        <Step x={18} y={30} n={stepFor(m, 'sensor')} />
        {manual.map((v, i) => (
          <text key={v.id} x={200} y={100 + i * 16} className="pc-small">
            {dimensionText(m, v)}
          </text>
        ))}
      </Frame>
    </div>
  );
}

export function SetupDiagram({ m, t }: { m: ExperimentManifest; t: Strings }) {
  const scene = m.visualization.scene;
  if (scene === 'pendulum') return <PendulumDiagram m={m} t={t} />;
  if (scene === 'sensor-bench' || scene === 'linear-track' || scene === 'tof-lattice') return <BenchDiagram m={m} t={t} scene={scene} />;
  return <GenericDiagram m={m} t={t} />;
}
