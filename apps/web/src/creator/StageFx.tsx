// The build moment on the stage: a soft bloom of light where each new object arrives, and status text that types in.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SCENE_H, SCENE_W, type SceneObject } from './spec';
import { useReducedMotion } from '../design';

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Where an object sits in scene units, as far as its literal numbers tell. */
function anchor(o: SceneObject, i: number): { x: number; y: number } {
  const r = o as unknown as Record<string, unknown>;
  const fallback = { x: SCENE_W * (0.3 + ((i * 0.37) % 0.4)), y: SCENE_H * 0.5 };
  if (o.type === 'line') {
    const x1 = num(r.x1), y1 = num(r.y1), x2 = num(r.x2), y2 = num(r.y2);
    if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    return fallback;
  }
  if (o.type === 'wave') return { x: SCENE_W / 2, y: num(r.y) ?? fallback.y };
  const x = num(r.x), y = num(r.y);
  return { x: x ?? fallback.x, y: y ?? fallback.y };
}

interface Bloom {
  key: number;
  x: number;
  y: number;
  size: number;
  delay: number;
  wide: boolean;
}

let bloomKey = 0;

/**
 * Light that blooms where each newly streamed object appears. Sits over the lab's drawing area and maps scene
 * units the same way the stage does (contain-fit, centred).
 */
export function StageFx({ objects, host }: { objects: readonly SceneObject[] | undefined; host: React.RefObject<HTMLElement> }) {
  const reduced = useReducedMotion();
  const seen = useRef(0);
  const [blooms, setBlooms] = useState<Bloom[]>([]);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const list = objects ?? [];
    if (list.length < seen.current) seen.current = 0;
    const fresh = list.slice(seen.current).map((o, j) => ({ o, i: seen.current + j }));
    seen.current = list.length;
    if (!fresh.length || reduced) return;
    const root = host.current;
    const area = root?.querySelector<HTMLElement>('.lc-stage') ?? root;
    if (!root || !area) return;
    const rr = root.getBoundingClientRect();
    const ar = area.getBoundingClientRect();
    const w = ar.width, h = ar.height;
    setBox({ left: ar.left - rr.left, top: ar.top - rr.top, width: w, height: h });
    const u = Math.min(w / SCENE_W, h / SCENE_H);
    const ox = (w - SCENE_W * u) / 2;
    const oy = (h - SCENE_H * u) / 2;
    const add: Bloom[] = fresh.map(({ o, i }, j) => {
      const p = anchor(o, i);
      const wide = o.type === 'wave' || o.type === 'field' || o.type === 'particles' || o.type === 'liquid';
      return { key: ++bloomKey, x: ox + p.x * u, y: oy + p.y * u, size: wide ? Math.max(36, u * 7) : Math.max(72, u * 13), delay: j * 90, wide };
    });
    setBlooms((b) => [...b.slice(-12), ...add]);
    const ids = new Set(add.map((a) => a.key));
    const t = window.setTimeout(() => setBlooms((b) => b.filter((x) => !ids.has(x.key))), 1500 + add.length * 90);
    return () => window.clearTimeout(t);
  }, [objects, host, reduced]);

  if (!box || !blooms.length) return null;
  return (
    <div className="cr-fx" aria-hidden="true" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
      {blooms.map((b) => (
        <span
          key={b.key}
          className="cr-fx__bloom"
          data-wide={b.wide || undefined}
          style={{ left: b.wide ? box.width / 2 : b.x, top: b.y, width: b.wide ? box.width * 0.96 : b.size, height: b.size, animationDelay: `${b.delay}ms` }}
        />
      ))}
    </div>
  );
}

/** Text that types itself in, a character at a time. The full text is always there for screen readers. */
export function TypedText({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const [n, setN] = useState(reduced ? text.length : 0);
  useEffect(() => {
    if (reduced) {
      setN(text.length);
      return;
    }
    setN(0);
    const id = window.setInterval(() => {
      setN((v) => {
        if (v >= text.length) {
          window.clearInterval(id);
          return v;
        }
        return v + 1;
      });
    }, 24);
    return () => window.clearInterval(id);
  }, [text, reduced]);
  return (
    <>
      <span className="visually-hidden">{text}</span>
      <span className="cr-typed" aria-hidden="true">
        {text.slice(0, n)}
        <span className="cr-typed__caret" data-done={n >= text.length || undefined} />
      </span>
    </>
  );
}
