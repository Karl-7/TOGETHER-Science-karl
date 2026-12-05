import { useEffect, useRef, useState } from 'react';
import './hero.css';
import { REDUCED_MOTION_QUERY, prefersReducedMotion } from '../../design';
import { useT } from '../../i18n';
import { HeroFallback } from './HeroFallback';
import { HeroEngine, canUseWebGL, type HeroTheme } from './engine';
import { heroMessages } from './messages';

export { HeroFallback };

function readTheme(): HeroTheme {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' || t === 'contrast' ? t : 'light';
}

type OrientationPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * The home hero: two bar magnets and their live magnetic field in real-time 3D. Drag sideways to turn
 * the right-hand magnet (it keeps spinning with inertia); hover with a mouse or tilt a phone to look around.
 * Sizes itself to its container. Falls back to a still drawing without WebGL and holds still for
 * reduced motion. Pauses whenever it is off screen or the tab is hidden.
 */
export default function HeroScene({ className }: { className?: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [fallbackGone, setFallbackGone] = useState(false);
  const t = useT(heroMessages);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (!canUseWebGL()) {
      setFailed(true);
      return;
    }
    // A fresh canvas per mount: a disposed renderer loses its context for good, and that canvas with it.
    const canvas = document.createElement('canvas');
    canvas.className = 'hero-scene__canvas';
    canvas.setAttribute('aria-hidden', 'true');
    wrap.appendChild(canvas);
    const motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);
    let engine: HeroEngine;
    try {
      engine = new HeroEngine({
        canvas,
        input: wrap,
        theme: readTheme(),
        reducedMotion: prefersReducedMotion(),
        onReady: () => setReady(true),
        onLost: () => {
          canvas.remove();
          setFailed(true);
        },
      });
    } catch {
      canvas.remove();
      setFailed(true);
      return;
    }

    const rect = wrap.getBoundingClientRect();
    engine.setSize(rect.width, rect.height);
    const resize = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) engine.setSize(box.width, box.height);
    });
    resize.observe(wrap);

    let onScreen = true;
    const update = () => engine.setVisible(onScreen && document.visibilityState === 'visible');
    const io = new IntersectionObserver((entries) => {
      onScreen = entries.some((e) => e.isIntersecting);
      update();
    });
    io.observe(wrap);
    document.addEventListener('visibilitychange', update);
    update();

    const themeObserver = new MutationObserver(() => engine.setTheme(readTheme()));
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

    const onMotion = () => engine.setReducedMotion(prefersReducedMotion());
    motionQuery.addEventListener('change', onMotion);

    // Tilt to look around on phones. iOS only grants motion access from a tap, so ask on the first one.
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta != null && e.gamma != null) engine.setTilt(e.beta, e.gamma);
    };
    let listening = false;
    const listen = () => {
      if (listening) return;
      listening = true;
      window.addEventListener('deviceorientation', onOrientation);
    };
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const DOE = (typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent : undefined) as (OrientationPermission & typeof DeviceOrientationEvent) | undefined;
    const needsPermission = !!DOE && typeof DOE.requestPermission === 'function';
    const askOnTap = () => {
      wrap.removeEventListener('pointerup', askOnTap);
      DOE?.requestPermission?.()
        .then((state) => {
          if (state === 'granted') listen();
        })
        .catch(() => {
          /* motion stays off; dragging still works */
        });
    };
    if (coarse && DOE) {
      if (needsPermission) wrap.addEventListener('pointerup', askOnTap);
      else listen();
    }

    return () => {
      resize.disconnect();
      io.disconnect();
      themeObserver.disconnect();
      document.removeEventListener('visibilitychange', update);
      motionQuery.removeEventListener('change', onMotion);
      wrap.removeEventListener('pointerup', askOnTap);
      if (listening) window.removeEventListener('deviceorientation', onOrientation);
      engine.dispose();
      canvas.remove();
    };
  }, []);

  // Keep the still drawing under the canvas until the canvas has faded in over it.
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => setFallbackGone(true), 1000);
    return () => window.clearTimeout(t);
  }, [ready]);

  return (
    <div
      ref={wrapRef}
      className={`hero-scene${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={t(failed ? 'hero.labelStill' : 'hero.label')}
      data-ready={ready && !failed ? 'true' : 'false'}
      data-still={failed || undefined}
    >
      {failed || !fallbackGone ? <HeroFallback decorative /> : null}
    </div>
  );
}
