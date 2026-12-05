// Canvas + animation loop hooks for the labs.
// - Sharp on every screen (devicePixelRatio, capped at 2 so cheap phones stay fast).
// - Resizes with its box (ResizeObserver).
// - Stops drawing when scrolled offscreen or when the tab is hidden; resumes without a time jump.
// - Reports `reduced` when the user asked for reduced motion, so a lab can calm its motion down.
import { useCallback, useEffect, useRef } from 'react';
import { useReducedMotion } from '../../design/media';

export interface CanvasFrame {
  ctx: CanvasRenderingContext2D;
  /** Size in CSS pixels. Draw in CSS pixels; the DPR transform is already applied. */
  width: number;
  height: number;
  dpr: number;
  /** Seconds since the previous frame (0 on a still repaint, capped at 0.05). */
  dt: number;
  /** Seconds of running time (pauses while offscreen or hidden). */
  time: number;
  reduced: boolean;
}

export interface UseCanvas2DOptions {
  /** Run the animation loop. When false the canvas only repaints on resize or `invalidate()`. */
  running?: boolean;
  /** Upper bound for devicePixelRatio. */
  maxDpr?: number;
}

export function useCanvas2D(draw: (f: CanvasFrame) => void, { running = true, maxDpr = 2 }: UseCanvas2DOptions = {}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const runningRef = useRef(running);
  runningRef.current = running;
  const kickRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let still = 0;
    let last = 0;
    let time = 0;
    let onScreen = true;
    let pageVisible = typeof document === 'undefined' ? true : !document.hidden;
    let alive = true;

    const paint = (dt: number) => {
      if (w <= 0 || h <= 0) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawRef.current({ ctx, width: w, height: h, dpr, dt, time, reduced: reducedRef.current });
    };
    const canRun = () => alive && runningRef.current && onScreen && pageVisible && w > 0;
    const loop = (now: number) => {
      raf = 0;
      if (!canRun()) {
        last = 0;
        return;
      }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      time += dt;
      paint(dt);
      raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (!alive) return;
      if (canRun()) {
        if (!raf) raf = requestAnimationFrame(loop);
      } else if (!still) {
        still = requestAnimationFrame(() => {
          still = 0;
          paint(0);
        });
      }
    };
    kickRef.current = kick;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const nd = Math.min(maxDpr, window.devicePixelRatio || 1);
      if (r.width === w && r.height === h && nd === dpr) return;
      w = r.width;
      h = r.height;
      dpr = nd;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      paint(0);
      kick();
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);
    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            onScreen = entries.some((e) => e.isIntersecting);
            kick();
          })
        : null;
    io?.observe(canvas);
    const onVis = () => {
      pageVisible = !document.hidden;
      kick();
    };
    document.addEventListener('visibilitychange', onVis);
    kick();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(still);
      ro?.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [maxDpr]);

  useEffect(() => {
    kickRef.current();
  }, [running, reduced]);

  /** Repaint once (or resume the loop if it should be running). */
  const invalidate = useCallback(() => kickRef.current(), []);
  return { ref, invalidate };
}

/** A plain requestAnimationFrame loop (seconds), paused while the tab is hidden. */
export function useAnimationFrame(callback: (dt: number, time: number) => void, running = true) {
  const cb = useRef(callback);
  cb.current = callback;
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = 0;
    let time = 0;
    const loop = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      time += dt;
      cb.current(dt, time);
      raf = requestAnimationFrame(loop);
    };
    const onVis = () => {
      cancelAnimationFrame(raf);
      last = 0;
      if (!document.hidden) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [running]);
}

export interface DragHandlers {
  /** Return true to start a drag at (x, y) CSS px inside the element. */
  onDown(x: number, y: number): boolean;
  onMove?(x: number, y: number): void;
  onUp?(x: number, y: number): void;
}

/** Pointer drag on an element (mouse, touch, pen) with capture, in element-local CSS pixels. */
export function usePointerDrag(ref: React.RefObject<HTMLElement | null>, handlers: DragHandlers) {
  const h = useRef(handlers);
  h.current = handlers;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let active = -1;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const down = (e: PointerEvent) => {
      const [x, y] = local(e);
      if (h.current.onDown(x, y)) {
        active = e.pointerId;
        el.setPointerCapture?.(e.pointerId);
        e.preventDefault();
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      const [x, y] = local(e);
      h.current.onMove?.(x, y);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      active = -1;
      const [x, y] = local(e);
      h.current.onUp?.(x, y);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, [ref]);
}
