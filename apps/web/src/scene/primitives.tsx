import { Html, Line } from '@react-three/drei';
import type { ReactNode } from 'react';
import type { EvidenceClass } from '@together/protocol';
import { lineProps } from './evidence';

type V3 = [number, number, number];

/** A line whose style encodes its evidence class (solid / thin / dashed / dotted). */
export function EvidenceLine({ points, evidence, color, opacity = 1, scale = 1, width }: {
  points: V3[];
  evidence: EvidenceClass;
  color: string;
  opacity?: number;
  scale?: number;
  width?: number;
}) {
  const p = lineProps(evidence, scale);
  return (
    <Line
      points={points}
      color={color}
      transparent={opacity < 1}
      opacity={opacity}
      {...p}
      lineWidth={width ?? p.lineWidth}
    />
  );
}

export type LabelVariant = 'accent' | 'ghost' | 'dotted' | 'plain' | 'left' | 'above';

/** In-scene text label. Kept below the HTML panels (zIndexRange) and never catches pointer events. */
export function Label({ position, children, variant }: {
  position: V3;
  children: ReactNode;
  /** One variant or several, e.g. "ghost left". */
  variant?: LabelVariant | `${LabelVariant} ${LabelVariant}` | 'ghost-left';
}) {
  const parts = (variant ?? '').replace('ghost-left', 'ghost left').split(' ').filter(Boolean);
  return (
    <Html position={position} zIndexRange={[1, 0]} style={{ pointerEvents: 'none' }}>
      <div className={['tg-label', ...parts.map((p) => `tg-label--${p}`)].join(' ')}>{children}</div>
    </Html>
  );
}

/** Circle polyline in the XY plane (rotate the parent to place it). */
export function circlePoints(r: number, segments = 48, from = 0, to = Math.PI * 2): V3[] {
  const pts: V3[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = from + ((to - from) * i) / segments;
    pts.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
  }
  return pts;
}

export function fmtMm(m: number): string {
  // One unit per scene: ranges always read in mm, matching the sensor's unit.
  return `${Math.round(m * 1000)} mm`;
}

export function fmtT(t: number | undefined): string {
  return t === undefined || !Number.isFinite(t) ? '—' : `${t.toFixed(2)} s`;
}
