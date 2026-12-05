// Lab colours, read from CSS tokens (kit.css + design tokens) so canvas drawings follow the app theme.
import { useEffect, useState } from 'react';

const VARS = {
  paper: '--sim-paper',
  paper2: '--sim-paper-2',
  grid: '--sim-grid',
  ink: '--sim-ink',
  ink2: '--sim-ink-2',
  ink3: '--sim-ink-3',
  line: '--line',
  surface: '--surface',
  signal: '--sim-signal',
  theory: '--sim-theory',
  warm: '--sim-warm',
  warm2: '--sim-warm-2',
  sun: '--sim-sun',
  green: '--sim-green',
  ghost: '--sim-ghost',
  wood: '--sim-wood',
  wood2: '--sim-wood-2',
  metal: '--sim-metal',
  metal2: '--sim-metal-2',
  brass: '--sim-brass',
  shadow: '--sim-shadow',
  sky: '--sim-sky',
  cloud: '--sim-cloud',
  ruler: '--sim-ruler',
  panel: '--sim-panel',
  font: '--font-sans',
} as const;

export type SimPalette = { [K in keyof typeof VARS]: string } & { dark: boolean };

const FALLBACK: SimPalette = {
  paper: '#fbf8f1', paper2: '#f2ece0', grid: 'rgba(120,96,60,0.09)', ink: '#1d1d1f', ink2: '#48484d',
  ink3: '#6e6e73', line: '#d9d9de', surface: '#ffffff', signal: '#0a5ad4', theory: '#4a4a50', warm: '#e4572e',
  warm2: '#f4a259', sun: '#f2c14e', green: '#23936a', ghost: '#8e8e96', wood: '#dcae74', wood2: '#b07d45',
  metal: '#b3bac2', metal2: '#66707b', brass: '#c9a24b', shadow: 'rgba(70,50,25,0.2)', sky: '#eaf3fb',
  cloud: '#ffffff', ruler: '#f6d77a', panel: '#ffffff', font: 'system-ui, sans-serif', dark: false,
};

/** Read the palette now. Cheap enough to call on theme change, not every frame. */
export function readPalette(): SimPalette {
  if (typeof document === 'undefined') return FALLBACK;
  const cs = getComputedStyle(document.documentElement);
  const out = { ...FALLBACK };
  for (const [key, name] of Object.entries(VARS) as [keyof typeof VARS, string][]) {
    const v = cs.getPropertyValue(name).trim();
    if (v) out[key] = v;
  }
  out.dark = document.documentElement.getAttribute('data-theme') === 'dark';
  return out;
}

let current: SimPalette | null = null;
const listeners = new Set<(p: SimPalette) => void>();
let observer: MutationObserver | null = null;

function ensureObserver() {
  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(() => {
    // Let the new stylesheet values apply before reading.
    requestAnimationFrame(() => {
      current = readPalette();
      listeners.forEach((l) => l(current!));
    });
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
}

/** The live palette; re-renders when the app theme changes. */
export function usePalette(): SimPalette {
  const [pal, setPal] = useState<SimPalette>(() => (current ??= readPalette()));
  useEffect(() => {
    ensureObserver();
    listeners.add(setPal);
    const fresh = readPalette();
    current = fresh;
    setPal(fresh);
    return () => {
      listeners.delete(setPal);
    };
  }, []);
  return pal;
}

/** Parse #rgb, #rrggbb or rgb()/rgba() into [r, g, b, a]. Unknown strings fall back to mid grey. */
export function parseColor(c: string): [number, number, number, number] {
  const s = c.trim();
  if (s.startsWith('#')) {
    let h = s.slice(1);
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const n = parseInt(h.slice(0, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m && m[1]) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [parts[0] ?? 128, parts[1] ?? 128, parts[2] ?? 128, parts[3] ?? 1];
  }
  return [128, 128, 128, 1];
}

/** Lighten (amt > 0) or darken (amt < 0) a colour by mixing with white or black. amt in -1..1. */
export function shade(c: string, amt: number, alpha?: number): string {
  const [r, g, b, a] = parseColor(c);
  const t = amt >= 0 ? 255 : 0;
  const k = Math.abs(amt);
  const mix = (v: number) => Math.round(v + (t - v) * k);
  return `rgba(${mix(r)},${mix(g)},${mix(b)},${alpha ?? a})`;
}

/** Same colour with a new alpha. */
export function withAlpha(c: string, alpha: number): string {
  const [r, g, b] = parseColor(c);
  return `rgba(${r},${g},${b},${alpha})`;
}
