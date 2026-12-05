import { useMemo } from 'react';
import { useT } from '../../i18n';
import './hero.css';
import { CAMERA_FOV, CENTER_Y, FieldTracer, LINE_COUNT, MAGNET, MAGNET_A, MAGNET_B, MAX_POINTS, START_ANGLE_B, heroView } from './field';
import { heroMessages } from './messages';

/**
 * A still drawing of the hero scene: the same magnets and the same traced field, projected through the
 * same camera as the first 3D frame, drawn as SVG. Shown while the 3D scene loads (so it can cross-fade
 * into it) and wherever WebGL is unavailable. No three.js here, so it is safe to import eagerly.
 */

interface Art {
  viewBox: string;
  shadows: string[];
  faces: Array<{ points: string; tone: string }>;
  lines: Array<{ d: string; mix: number; warm: boolean; alpha: number }>;
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const pt = (p: [number, number, number]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

/** The scene as in the first 3D frame, framed for one viewport shape. */
function buildArt(aspect: number): Art {
  const view = heroView(aspect);
  const t = view.target;
  const { azimuth: az, elevation: el, distance: d } = view;
  const eye: V3 = [t[0] + Math.sin(az) * Math.cos(el) * d, t[1] + Math.sin(el) * d, t[2] + Math.cos(az) * Math.cos(el) * d];
  const f = norm(sub(t, eye));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  /** Screen position (1000 units = one focal length, y down) and depth. */
  const P = (x: number, y: number, z: number): [number, number, number] => {
    const v = sub([x, y, z], eye);
    const dz = dot(v, f);
    return [(dot(v, r) / dz) * 1000, (-dot(v, u) / dz) * 1000, dz];
  };

  const tracer = new FieldTracer();
  tracer.setAngles(0, START_ANGLE_B);
  tracer.trace();
  const pts = tracer.out;
  const ch = tracer.charges;
  const field = (x: number, y: number, z: number) => {
    let p = 0;
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (let k = 0; k < 16; k += 4) {
      const dx = x - ch[k]!;
      const dy = y - ch[k + 1]!;
      const dz = z - ch[k + 2]!;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz + 1e-3);
      const q = ch[k + 3]!;
      p += q * inv;
      bx += q * dx * inv ** 3;
      by += q * dy * inv ** 3;
      bz += q * dz * inv ** 3;
    }
    return { potential: p, strength: Math.hypot(bx, by, bz) };
  };

  const magnets = [
    { ...MAGNET_A, c: 1, s: 0 },
    { ...MAGNET_B, c: Math.cos(START_ANGLE_B), s: Math.sin(START_ANGLE_B) },
  ];
  const hw = MAGNET.width / 2;
  // local (magnet) to world, three.js rotation.y convention
  const toWorld = (m: (typeof magnets)[number], lx: number, lz: number): [number, number] => [m.x + lx * m.c + lz * m.s, m.z - lx * m.s + lz * m.c];
  const insideMagnet = (x: number, y: number, z: number) =>
    y < MAGNET.height + 0.01 &&
    magnets.some((m) => {
      const dx = x - m.x;
      const dz = z - m.z;
      return Math.abs(dx * m.c - dz * m.s) < MAGNET.length / 2 + 0.01 && Math.abs(dx * m.s + dz * m.c) < hw + 0.01;
    });

  // magnets as shaded boxes, the far one first
  const faces: Art['faces'] = [];
  const shadows: string[] = [];
  const order = [...magnets].sort((a, b) => P(b.x, CENTER_Y, b.z)[2] - P(a.x, CENTER_Y, a.z)[2]);
  for (const m of order) {
    const W = (lx: number, ly: number, lz: number) => {
      const [x, z] = toWorld(m, lx, lz);
      return P(x, ly, z);
    };
    shadows.push([W(-0.86, 0, -hw - 0.05), W(0.86, 0, -hw - 0.05), W(0.86, 0, hw + 0.05), W(-0.86, 0, hw + 0.05)].map(pt).join(' '));
    const H = MAGNET.height;
    const parts: Array<[number, number, string]> = [
      [-MAGNET.length / 2, -0.05, 's'],
      [-0.05, 0.05, 'steel'],
      [0.05, MAGNET.length / 2, 'n'],
    ];
    const boxFaces: Array<{ points: string; tone: string; depth: number }> = [];
    for (const [x0, x1, tone] of parts) {
      const corner = (i: number) => W(i & 1 ? x1 : x0, i & 2 ? H : 0, i & 4 ? hw : -hw);
      const quads: Array<[number[], string, V3, V3]> = [
        [[2, 3, 7, 6], 'top', [0, 1, 0], [(x0 + x1) / 2, H, 0]],
        [[4, 5, 7, 6], 'front', [0, 0, 1], [(x0 + x1) / 2, H / 2, hw]],
        [[0, 1, 3, 2], 'front', [0, 0, -1], [(x0 + x1) / 2, H / 2, -hw]],
        [[1, 5, 7, 3], 'end', [1, 0, 0], [x1, H / 2, 0]],
        [[0, 4, 6, 2], 'end', [-1, 0, 0], [x0, H / 2, 0]],
      ];
      for (const [ids, side, n, c] of quads) {
        if (side === 'end' && Math.abs(c[0]) < MAGNET.length / 2 - 0.01) continue; // inner joints
        const [cx, cz] = toWorld(m, c[0], c[2]);
        const wn: V3 = [n[0] * m.c + n[2] * m.s, n[1], -n[0] * m.s + n[2] * m.c];
        if (dot(sub(eye, [cx, c[1], cz]), wn) <= 0) continue;
        const pp = ids.map(corner);
        boxFaces.push({ points: pp.map(pt).join(' '), tone: `${tone} ${side}`, depth: pp.reduce((a, p) => a + p[2], 0) / 4 });
      }
    }
    boxFaces.sort((a, b) => b.depth - a.depth);
    faces.push(...boxFaces);
  }

  // field lines in short runs, each coloured by the potential and faded with the field like the 3D ribbons
  const lines: Art['lines'] = [];
  const SEG = 6;
  for (let l = 0; l < LINE_COUNT; l++) {
    let run: Array<[number, number, number]> = [];
    const flush = () => {
      if (run.length > 1) {
        const mid = run[Math.floor(run.length / 2)]!;
        const fl = field(mid[0], mid[1], mid[2]);
        const tt = Math.tanh(fl.potential * 1.1);
        const fade = (1 - smoothstep(2.0, 3.7, Math.hypot(mid[0], mid[2]))) * (1 - smoothstep(1.05, 2.2, mid[1])) * (0.1 + 0.9 * smoothstep(0.06, 0.9, fl.strength));
        if (fade > 0.03) {
          const d = run.map((p, i) => {
            const s = P(p[0], p[1], p[2]);
            return `${i ? 'L' : 'M'}${s[0].toFixed(1)} ${s[1].toFixed(1)}`;
          });
          lines.push({ d: d.join(''), mix: Math.round(Math.abs(tt) * 100), warm: tt > 0, alpha: Math.min(1, fade) });
        }
      }
      run = run.length ? [run[run.length - 1]!] : [];
    };
    for (let i = 0; i < MAX_POINTS; i++) {
      const o = (l * MAX_POINTS + i) * 4;
      if (pts[o + 3]! < 0) break;
      const p: [number, number, number] = [pts[o]!, pts[o + 1]!, pts[o + 2]!];
      if (insideMagnet(p[0], p[1], p[2])) {
        flush();
        run = [];
        continue;
      }
      run.push(p);
      if (run.length >= SEG) flush();
    }
    flush();
  }

  // frame exactly what the 3D camera frames
  const halfH = Math.tan(((CAMERA_FOV / 2) * Math.PI) / 180) * 1000;
  const halfW = halfH * aspect;
  return { viewBox: `${(-halfW).toFixed(1)} ${(-halfH).toFixed(1)} ${(2 * halfW).toFixed(1)} ${(2 * halfH).toFixed(1)}`, shadows, faces, lines };
}

/** Reference shapes: the desktop hero (beside the headline) and a phone hero (full width, 60% of the height). */
const WIDE = 1.13;
const TALL = 0.77;
let cached: { wide: Art; tall: Art } | null = null;
const getArt = () => (cached ??= { wide: buildArt(WIDE), tall: buildArt(TALL) });

function Still({ art, variant }: { art: Art; variant: 'wide' | 'tall' }) {
  const blur = `hero-fallback-blur-${variant}`;
  return (
    <svg className={`hero-fallback__${variant}`} viewBox={art.viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <defs>
        <filter id={blur} x="-30%" y="-80%" width="160%" height="260%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>
      <g className="hero-fallback__shadow" filter={`url(#${blur})`}>
        {art.shadows.map((p, i) => (
          <polygon key={i} points={p} />
        ))}
      </g>
      <g className="hero-fallback__magnets">
        {art.faces.map((f, i) => (
          <polygon key={i} points={f.points} className={f.tone} />
        ))}
      </g>
      <g className="hero-fallback__lines" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {art.lines.map((l, i) => (
          <path
            key={i}
            d={l.d}
            style={{ stroke: `color-mix(in oklab, var(${l.warm ? '--hero-n' : '--hero-s'}) ${l.mix}%, var(--hero-mid))`, opacity: l.alpha }}
          />
        ))}
      </g>
    </svg>
  );
}

export function HeroFallback({ className, decorative = false }: { className?: string; decorative?: boolean }) {
  const art = useMemo(getArt, []);
  const t = useT(heroMessages);
  return (
    <div
      className={`hero-fallback${className ? ` ${className}` : ''}`}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : t('hero.labelStill')}
      aria-hidden={decorative || undefined}
    >
      <Still art={art.wide} variant="wide" />
      <Still art={art.tall} variant="tall" />
    </div>
  );
}

export default HeroFallback;
