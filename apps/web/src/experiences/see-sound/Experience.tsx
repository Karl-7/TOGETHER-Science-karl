// "See your voice": sound travels from a speaker as a glowing water wave. Louder = taller, higher = closer.
import { useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useInput } from '../_sound/inputs';
import {
  BASE_Y,
  MAX_RISE,
  WAVE_SPEED,
  WaveHistory,
  allLit,
  amplitudeFor,
  clamp01,
  cueDone,
  cueLabel,
  frequencyFor,
  isClap,
  lerp,
  makeStars,
  stepStar,
} from './model';
import './see-sound.css';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}
interface Ring {
  r: number;
  a: number;
}

// Phones: a slightly lower pixel density keeps the water smooth on cheap GPUs.
const PHONE = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600;
const STARS = makeStars(5);
// Cached background gradient (static), rebuilt only when the stage size or DPR changes.
let skyCache: { key: string; canvas: HTMLCanvasElement } | null = null;
const SKY = Array.from({ length: 70 }, (_, i) => {
  const s = Math.sin(i * 12.9898) * 43758.5453;
  const t = Math.sin(i * 78.233) * 12345.678;
  return { x: s - Math.floor(s), y: (t - Math.floor(t)) * 0.62, r: 0.6 + ((i * 7) % 5) * 0.28, p: i * 1.7 };
});

function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, spin: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? R * 0.46 : R;
    const a = spin - Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}

export default function Experience({ running, onGoal }: ExperienceProps) {
  const sound = useInput('sound');
  const pitchProp = useInput('pitch');
  const [cueShown, setCueShown] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);

  const live = useRef({ loud: 0, pitch: 0.4, touch: false, tLoud: 0, tPitch: 0.4 });
  const soundRead = sound.read;
  const pitchRead = pitchProp.read;

  const sim = useRef({
    hist: new WaveHistory(4),
    sl: 0,
    amp: 0,
    sp: 0.4,
    prevLoud: 0,
    sinceClap: 9,
    burst: 0,
    burstPitch: 0.45,
    charge: STARS.map(() => 0),
    env: STARS.map(() => 0),
    sparks: [] as Spark[],
    rings: [] as Ring[],
    ringT: 0,
    claps: [] as number[],
    done: false,
    cueDone: false,
    slow: 0,
    lite: 0,
  });
  const goalRef = useRef(onGoal);
  goalRef.current = onGoal;

  const clap = (pitch: number) => {
    const s = sim.current;
    s.burst = 1;
    s.burstPitch = pitch;
    s.claps.push(0);
    for (let i = 0; i < 46; i++) {
      const a = (Math.random() - 0.5) * 1.9;
      const v = 140 + Math.random() * 300;
      s.sparks.push({ x: 0, y: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.7 + Math.random() * 0.6 });
    }
  };

  const draw = (f: CanvasFrame) => {
    const { ctx, width: w, height: h, time } = f;
    const dt = f.reduced ? Math.min(f.dt, 0.02) : f.dt;
    const s = sim.current;
    const L = live.current;
    const loudIn = L.touch ? L.tLoud : soundRead().normalized;
    const pitchIn = L.touch ? L.tPitch : pitchRead().normalized;

    // smoothing: quick attack, gentle release
    s.sl += (loudIn - s.sl) * (1 - Math.exp(-dt * (loudIn > s.sl ? 28 : 5)));
    s.sp += (pitchIn - s.sp) * (1 - Math.exp(-dt * 8));
    s.sinceClap += dt;
    if (isClap(s.prevLoud, loudIn, s.sinceClap)) {
      s.sinceClap = 0;
      clap(s.sp);
    }
    s.prevLoud = loudIn;
    s.burst = Math.max(0, s.burst - dt / 1.1);
    const burstAmp = s.burst > 0.55 ? 1 : s.burst / 0.55;
    const ampTarget = Math.max(amplitudeFor(s.sl), burstAmp * 0.98);
    s.amp += (ampTarget - s.amp) * (1 - Math.exp(-dt * (ampTarget > s.amp ? 8 : 5)));
    const amp = s.amp;
    const pitch = s.burst > 0.4 ? lerp(s.sp, s.burstPitch, 0.5) : s.sp;
    const freq = frequencyFor(pitch);
    s.hist.push(dt, amp, freq);

    // the on-stage touch cue goes for good once the child touches the stage or makes a sound
    if (!s.cueDone && cueDone(false, L.touch, loudIn)) {
      s.cueDone = true;
      setCueShown(false);
    }

    // adaptive quality: a frame time above 24 ms for 1 s drops a level (glow, then the back layer, and coarser waves)
    if (dt > 0.024 && dt < 0.5) s.slow += dt;
    else s.slow = Math.max(0, s.slow - dt);
    if (s.slow > 1 && s.lite < 2) {
      s.lite++;
      s.slow = 0;
    }
    const lite = s.lite;

    const sx = w * 0.1;
    const base = h * BASE_Y;
    const rise = h * MAX_RISE;
    const speed = w * WAVE_SPEED;
    const hue = lerp(190, 262, pitch);
    const col = (l: number, a: number) => `hsla(${hue}, 95%, ${l}%, ${a})`;

    // night sky + deep water: the gradient never changes, so it is painted once per size into a cache
    const skyKey = `${w}x${h}@${f.dpr}`;
    if (!skyCache || skyCache.key !== skyKey) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * f.dpr));
      c.height = Math.max(1, Math.round(h * f.dpr));
      const cc = c.getContext('2d')!;
      cc.scale(f.dpr, f.dpr);
      const sky = cc.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#030918');
      sky.addColorStop(0.55, '#0a2158');
      sky.addColorStop(1, '#06143a');
      cc.fillStyle = sky;
      cc.fillRect(0, 0, w, h);
      skyCache = { key: skyKey, canvas: c };
    }
    ctx.drawImage(skyCache.canvas, 0, 0, w, h);
    if (lite) {
      // one batched path with a single twinkle for all of them
      ctx.fillStyle = `rgba(200,225,255,${0.35 + 0.3 * Math.sin(time * 1.6)})`;
      ctx.beginPath();
      for (let i = 0; i < SKY.length; i += 2) {
        const d = SKY[i]!;
        ctx.rect(d.x * w, d.y * h, d.r * 1.6, d.r * 1.6);
      }
      ctx.fill();
    } else {
      for (const d of SKY) {
        const tw = 0.35 + 0.35 * Math.sin(time * 1.6 + d.p);
        ctx.fillStyle = `rgba(200,225,255,${tw})`;
        ctx.beginPath();
        ctx.arc(d.x * w, d.y * h, d.r, 0, 7);
        ctx.fill();
      }
    }

    // stars: charge up while the wave reaches them
    const surf = (x: number, delayShift = 0) => {
      const d = Math.max(0, (x - sx) / speed) + delayShift;
      return s.hist.height(d);
    };
    STARS.forEach((st, i) => {
      const x = st.x * w;
      const e = s.hist.envelope(Math.max(0, (x - sx) / speed));
      s.env[i] = e;
      s.charge[i] = stepStar(s.charge[i]!, e, st.need, dt);
    });
    ctx.globalCompositeOperation = 'lighter';
    STARS.forEach((st, i) => {
      const cx = st.x * w;
      const cy = st.y * h;
      const c = s.charge[i]!;
      const R = Math.min(w, h) * (0.03 + 0.012 * c) + 3;
      const near = clamp01((s.env[i]! - st.need + 0.18) / 0.18);
      if (c > 0.01 || near > 0) {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 4.2);
        g.addColorStop(0, `rgba(255,226,140,${0.65 * c + 0.1 * near})`);
        g.addColorStop(1, 'rgba(255,200,90,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 4.2, 0, 7);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      starPath(ctx, cx, cy, R, time * 0.25 * c + i);
      ctx.fillStyle = c > 0.99 ? '#fff4c2' : `rgb(${Math.round(70 + 185 * c)},${Math.round(98 + 128 * c)},${Math.round(150 + 20 * c - 40 * c)})`;
      ctx.fill();
      ctx.lineJoin = 'round';
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = c > 0.5 ? 'rgba(255,240,190,0.9)' : 'rgba(150,185,255,0.45)';
      ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
    });
    ctx.globalCompositeOperation = 'source-over';

    // water layers, back to front
    const step = Math.max(3, Math.round(w / (lite ? 90 : 220)));
    const layers = [
      { dy: h * 0.07, k: 0.5, shift: 0.1, a: 0.22 },
      { dy: h * 0.035, k: 0.75, shift: 0.05, a: 0.4 },
      { dy: 0, k: 1, shift: 0, a: 1 },
    ];
    for (const ly of layers) {
      if ((lite > 0 && ly.k < 0.6) || (lite > 1 && ly.k < 0.9)) continue;
      const ambient = 0.012 + 0.006 * Math.sin(time * 0.8 + ly.k * 4);
      const yAt = (x: number) => {
        const hv = surf(x, ly.shift);
        return base + ly.dy - ((hv > 0 ? hv : hv * 0.45) * ly.k * rise + Math.sin(x * 0.02 + time * 1.3 + ly.k * 3) * ambient * rise * 0.5);
      };
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + step; x += step) ctx.lineTo(x, yAt(x));
      ctx.lineTo(w + step, h);
      ctx.closePath();
      const fg = ctx.createLinearGradient(0, base - rise * 0.6, 0, h);
      fg.addColorStop(0, col(55, 0.42 * ly.a));
      fg.addColorStop(0.35, `hsla(${lerp(212, 232, pitch)}, 75%, 27%, ${0.55 * ly.a + 0.2})`);
      fg.addColorStop(1, `rgba(4,14,46,${0.95})`);
      ctx.fillStyle = fg;
      ctx.fill();

      ctx.beginPath();
      for (let x = 0; x <= w + step; x += step) {
        const y = yAt(x);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.globalCompositeOperation = 'lighter';
      if (ly.k === 1) {
        if (!lite) {
          ctx.lineWidth = 16;
          ctx.strokeStyle = col(60, 0.07 + amp * 0.1);
          ctx.stroke();
        }
        ctx.lineWidth = 7;
        ctx.strokeStyle = col(65, 0.18 + amp * 0.18);
        ctx.stroke();
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = col(86, 0.95);
        ctx.stroke();
      } else {
        ctx.lineWidth = 2;
        ctx.strokeStyle = col(62, 0.55 * ly.a);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    // beams from stars that are touched
    ctx.globalCompositeOperation = 'lighter';
    STARS.forEach((st, i) => {
      if (s.env[i]! < st.need) return;
      const x = st.x * w;
      const crest = base - Math.max(0, surf(x)) * rise;
      const g = ctx.createLinearGradient(0, st.y * h, 0, crest);
      g.addColorStop(0, 'rgba(255,230,150,0.55)');
      g.addColorStop(1, 'rgba(255,230,150,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, st.y * h + 10);
      ctx.lineTo(x, crest);
      ctx.stroke();
    });
    ctx.globalCompositeOperation = 'source-over';

    // sound rings from the speaker
    s.ringT += dt * freq * 0.55 * (amp > 0.04 ? 1 : 0);
    while (s.ringT >= 1) {
      s.ringT -= 1;
      s.rings.push({ r: 22, a: 0.25 + amp * 0.75 });
    }
    for (let i = s.claps.length - 1; i >= 0; i--) {
      s.claps[i] = s.claps[i]! + dt;
      if (s.claps[i]! > 1.1) s.claps.splice(i, 1);
    }
    const sy = base - h * 0.035;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = s.rings.length - 1; i >= 0; i--) {
      const rg = s.rings[i]!;
      rg.r += speed * dt;
      const fade = 1 - rg.r / (w * 0.9);
      if (fade <= 0) {
        s.rings.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(sx, sy, rg.r, -0.95, 0.95);
      ctx.lineWidth = 1.5 + rg.a * 3;
      ctx.strokeStyle = col(78, rg.a * fade * 0.7);
      ctx.stroke();
    }
    for (const t of s.claps) {
      const r = 18 + t * w * 0.85;
      ctx.beginPath();
      ctx.arc(sx, sy, r, -1.15, 1.15);
      ctx.lineWidth = 7 * (1 - t / 1.1) + 1;
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - t / 1.1)})`;
      ctx.stroke();
    }
    for (let i = s.sparks.length - 1; i >= 0; i--) {
      const p = s.sparks[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        s.sparks.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 160 * dt;
      ctx.fillStyle = col(82, Math.min(1, p.life));
      ctx.beginPath();
      ctx.arc(sx + 22 + p.x, sy + p.y, 2.4, 0, 7);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // speaker
    const pulse = 1 + amp * 0.12 * Math.sin(time * 30);
    const sp = Math.min(w, h) * 0.05 * pulse + 10;
    ctx.save();
    ctx.translate(sx, sy);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, sp * 3.2);
    halo.addColorStop(0, col(70, 0.15 + amp * 0.4));
    halo.addColorStop(1, col(70, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, sp * 3.2, 0, 7);
    ctx.fill();
    ctx.fillStyle = '#eaf3ff';
    ctx.beginPath();
    ctx.moveTo(-sp * 0.95, -sp * 0.38);
    ctx.lineTo(-sp * 0.4, -sp * 0.38);
    ctx.lineTo(sp * 0.25, -sp * 0.9);
    ctx.lineTo(sp * 0.25, sp * 0.9);
    ctx.lineTo(-sp * 0.4, sp * 0.38);
    ctx.lineTo(-sp * 0.95, sp * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#eaf3ff';
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      ctx.globalAlpha = 0.45 + amp * 0.55;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sp * 0.15, 0, sp * (0.55 + i * 0.5), -0.8, 0.8);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    if (!s.done && allLit(s.charge)) {
      s.done = true;
      goalRef.current?.();
    }
  };

  const { ref } = useCanvas2D(draw, { running, maxDpr: PHONE ? 1.5 : 2 });

  // touch: drag up for louder, right for higher; a quick tap is a clap
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let id = -1;
    let t0 = 0;
    let x0 = 0;
    let y0 = 0;
    let moved = 0;
    const apply = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const px = clamp01((e.clientX - r.left) / r.width);
      const lo = clamp01((r.bottom - e.clientY) / (r.height * 0.8));
      live.current.tLoud = lo;
      live.current.tPitch = px;
      sound.setTouch(lo);
      pitchProp.setTouch(px);
    };
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      id = e.pointerId;
      el.setPointerCapture?.(id);
      t0 = performance.now();
      x0 = e.clientX;
      y0 = e.clientY;
      moved = 0;
      live.current.touch = true;
      apply(e);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      moved = Math.max(moved, Math.hypot(e.clientX - x0, e.clientY - y0));
      apply(e);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      live.current.touch = false;
      live.current.tLoud = 0;
      sound.setTouch(0);
      if (performance.now() - t0 < 220 && moved < 12) clap(live.current.tPitch);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = cueLabel(sound.source);
  return (
    <div className="ss-stage" ref={boxRef} role="img" aria-label={`Waves rippling from a speaker toward stars. ${label}`}>
      <canvas ref={ref} className="ss-canvas" />
      <div className={`ss-cue ${cueShown && running ? 'on' : ''}`}>
        <svg className="ss-hand" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V3.8a1.5 1.5 0 0 1 3 0v6.7M14 10.5V5.2a1.5 1.5 0 0 1 3 0V11M17 11V8.5a1.5 1.5 0 0 1 3 0v6c0 4.2-2.6 7-6.5 7h-.6c-2.6 0-4.1-1.3-5.4-3l-2.9-3.8a1.5 1.5 0 0 1 2.3-1.9L8 12" />
        </svg>
        <span className="ss-cue-text">{label}</span>
      </div>
    </div>
  );
}
