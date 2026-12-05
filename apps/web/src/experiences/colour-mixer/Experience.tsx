// "Mix the light": three spotlights add together on a dark stage. Match the target colour.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExperienceProps } from '../registry';
import { useCanvas2D, type CanvasFrame } from '../../sims/kit/useCanvas2D';
import { useInput, useLedColour } from '../_sound/inputs';
import {
  CHANNELS,
  MATCH_HOLD,
  applyKnob,
  closeness,
  dialAngle,
  isMatch,
  lampSize,
  levelFromPointer,
  nextChannel,
  selectChannel,
  targetAt,
  toBytes,
  toCss,
  type KnobState,
  type Rgb,
} from './model';
import './colour-mixer.css';

const LAMPS: Rgb[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const DIAL_COLOURS = ['#ff4d5e', '#3ddc84', '#4d8bff'];

interface Mote {
  x: number;
  y: number;
  s: number;
  p: number;
}
const MOTES: Mote[] = Array.from({ length: 36 }, (_, i) => {
  const a = Math.sin(i * 91.7) * 1e4;
  const b = Math.sin(i * 33.1) * 1e4;
  return { x: a - Math.floor(a), y: b - Math.floor(b), s: 0.4 + (i % 5) * 0.25, p: i };
});

export default function Experience({ running, onGoal }: ExperienceProps) {
  const knob = useInput('knob');
  const button = useInput('button');
  const setLed = useLedColour();

  const [levels, setLevels] = useState<Rgb>([0.5, 0.5, 0.5]);
  const [sel, setSel] = useState(0);
  const [targetIdx, setTargetIdx] = useState(0);
  const [won, setWon] = useState(false);

  const levelsRef = useRef(levels);
  levelsRef.current = levels;
  const knobState = useRef<KnobState>({ selected: 0, anchor: null });
  const lastKnob = useRef(knob.normalized);
  const lastBtn = useRef(button.normalized > 0.5);
  const goalRef = useRef(onGoal);
  goalRef.current = onGoal;
  const sim = useRef({ hold: 0, won: false, burst: -1, goalCalled: false, targetIdx: 0 });
  sim.current.targetIdx = targetIdx;
  const target = targetAt(targetIdx)!;

  const select = useCallback((i: number) => {
    knobState.current = selectChannel(knobState.current, i, lastKnob.current);
    setSel(i);
  }, []);

  // the kit knob drives the selected light
  useEffect(() => {
    const k = knob.normalized;
    if (Math.abs(k - lastKnob.current) < 1e-4) return;
    lastKnob.current = k;
    const r = applyKnob(knobState.current, levelsRef.current, k);
    knobState.current = r.state;
    if (r.levels !== levelsRef.current) setLevels(r.levels);
  }, [knob.normalized]);

  // the kit button picks the next light
  useEffect(() => {
    const down = button.normalized > 0.5;
    if (down && !lastBtn.current) {
      knobState.current = nextChannel(knobState.current, lastKnob.current);
      setSel(knobState.current.selected);
    }
    lastBtn.current = down;
  }, [button.normalized]);

  // mirror the mixed colour on the kit LED (throttled), switch it off when leaving
  const floorRef = useRef<{ c: HTMLCanvasElement; key: string } | null>(null);
  const lastSent = useRef(0);
  const ledTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (!running) return;
    const send = () => {
      lastSent.current = performance.now();
      const [r, g, b] = toBytes(levels);
      setLed(r, g, b);
    };
    const wait = 90 - (performance.now() - lastSent.current);
    clearTimeout(ledTimer.current);
    if (wait <= 0) send();
    else ledTimer.current = setTimeout(send, wait);
    return () => clearTimeout(ledTimer.current);
  }, [levels, running, setLed]);
  useEffect(() => () => setLed(0, 0, 0), [setLed]);

  const setLevel = (i: number, v: number) =>
    setLevels((l) => {
      const n: Rgb = [...l] as Rgb;
      n[i] = Math.min(1, Math.max(0, v));
      return n;
    });

  const draw = (f: CanvasFrame) => {
    const { ctx, width: w, height: h, time, dt } = f;
    const s = sim.current;
    const lv = levelsRef.current;
    const tgt = targetAt(s.targetIdx)!.rgb;

    // match check
    if (running && !s.won) {
      if (isMatch(lv, tgt)) s.hold += dt;
      else s.hold = Math.max(0, s.hold - dt * 2);
      if (s.hold >= MATCH_HOLD) {
        s.won = true;
        s.burst = 0;
        setWon(true);
        if (!s.goalCalled) {
          s.goalCalled = true;
          goalRef.current?.();
        }
        window.setTimeout(() => {
          s.won = false;
          s.hold = 0;
          setWon(false);
          setTargetIdx((i) => i + 1);
        }, 1700);
      }
    }
    if (s.burst >= 0) s.burst += dt;

    // dark stage
    ctx.globalCompositeOperation = 'source-over';
    const padTop = w < 600 ? 158 : 176;
    const padBot = w < 600 ? 168 : 190;
    const areaH = Math.max(120, h - padTop - padBot);
    const cx = w / 2;
    const cy = padTop + areaH * 0.5;
    const R = Math.min(w * 0.3, areaH * 0.36);
    const d = R * 0.6;
    const wob = f.reduced ? 0 : 1;
    const pos: [number, number][] = [
      [cx - d + Math.sin(time * 0.6) * 3 * wob, cy - d * 0.55],
      [cx + d + Math.sin(time * 0.7 + 1) * 3 * wob, cy - d * 0.55],
      [cx + Math.sin(time * 0.5 + 2) * 3 * wob, cy + d * 0.95],
    ];

    // floor sheen, painted once per size into an offscreen layer
    {
      const m = ctx.getTransform();
      const cw = ctx.canvas.width;
      const ch = ctx.canvas.height;
      const key = `${cw}x${ch}|${m.a}|${cx}|${cy}|${R}`;
      let fl = floorRef.current;
      if (!fl || fl.key !== key) {
        const c = fl?.c ?? document.createElement('canvas');
        c.width = cw;
        c.height = ch;
        const fc = c.getContext('2d');
        if (fc) {
          fc.setTransform(m);
          const floor = fc.createRadialGradient(cx, cy + R * 0.2, 0, cx, cy + R * 0.2, Math.max(w, h) * 0.7);
          floor.addColorStop(0, '#10121c');
          floor.addColorStop(1, '#05060b');
          fc.fillStyle = floor;
          fc.fillRect(0, 0, w, h);
        }
        fl = { c, key };
        floorRef.current = fl;
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(fl.c, 0, 0);
      ctx.restore();
    }

    ctx.globalCompositeOperation = 'lighter';
    const size = lampSize(w);
    const lensY = size.h * 0.72;
    // beams from the top
    for (let i = 0; i < 3; i++) {
      const I = lv[i]!;
      if (I < 0.02) continue;
      const [px, py] = pos[i]!;
      const lx = px + (cx - px) * 0.35;
      const c = LAMPS[i]!;
      const g = ctx.createLinearGradient(0, 0, 0, py);
      g.addColorStop(0, toCss(c, 0.34 * I));
      g.addColorStop(1, toCss(c, 0.05 * I));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(lx - size.lens * 0.5, lensY);
      ctx.lineTo(lx + size.lens * 0.5, lensY);
      ctx.lineTo(px + R, py);
      ctx.lineTo(px - R, py);
      ctx.closePath();
      ctx.fill();
    }
    // pools of light
    for (let i = 0; i < 3; i++) {
      const I = lv[i]!;
      if (I < 0.01) continue;
      const [px, py] = pos[i]!;
      const c = LAMPS[i]!;
      const g = ctx.createRadialGradient(px, py, 0, px, py, R);
      g.addColorStop(0, toCss(c, I));
      g.addColorStop(0.8, toCss(c, I * 0.92));
      g.addColorStop(0.93, toCss(c, I * 0.4));
      g.addColorStop(1, toCss(c, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, R, 0, 7);
      ctx.fill();
      // soft halo
      const hg = ctx.createRadialGradient(px, py, R * 0.9, px, py, R * 1.5);
      hg.addColorStop(0, toCss(c, 0.16 * I));
      hg.addColorStop(1, toCss(c, 0));
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(px, py, R * 1.5, 0, 7);
      ctx.fill();
    }
    // dust in the beams
    const lum = (lv[0]! + lv[1]! + lv[2]!) / 3;
    for (const m of MOTES) {
      const x = ((m.x + Math.sin(time * 0.2 * m.s + m.p) * 0.02) % 1) * w;
      const y = ((m.y + time * 0.01 * m.s) % 1) * (cy + R);
      ctx.fillStyle = `rgba(255,255,255,${0.1 + 0.25 * lum * (0.5 + 0.5 * Math.sin(time + m.p))})`;
      ctx.beginPath();
      ctx.arc(x, y, m.s * 1.2, 0, 7);
      ctx.fill();
    }
    // celebration
    if (s.burst >= 0 && s.burst < 1.6) {
      const t = s.burst / 1.6;
      const mixed = lv;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.arc(cx, cy, R * (0.4 + (t + i * 0.18) * 2.2), 0, 7);
        ctx.lineWidth = 6 * (1 - t);
        ctx.strokeStyle = toCss(mixed, (1 - t) * 0.8);
        ctx.stroke();
      }
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * 6.283 + i;
        const r = R * (0.3 + t * 2.1) * (0.6 + (i % 4) * 0.2);
        ctx.fillStyle = toCss(mixed, (1 - t) * 0.9);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3.5 * (1 - t) + 0.5, 0, 7);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    // lamp heads
    for (let i = 0; i < 3; i++) {
      const [px] = pos[i]!;
      const lx = px + (cx - px) * 0.35;
      const I = lv[i]!;
      ctx.fillStyle = '#2a2f44';
      ctx.beginPath();
      ctx.roundRect(lx - size.w / 2, 0, size.w, size.h, 8);
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      // glow around the lens, then the lens itself
      const hg = ctx.createRadialGradient(lx, lensY, 0, lx, lensY, size.w * 0.9);
      hg.addColorStop(0, toCss(LAMPS[i]!, 0.3 + 0.45 * I));
      hg.addColorStop(1, toCss(LAMPS[i]!, 0));
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(lx, lensY, size.w * 0.9, 0, 7);
      ctx.fill();
      ctx.fillStyle = toCss(LAMPS[i]!, 0.45 + 0.55 * I);
      ctx.beginPath();
      ctx.ellipse(lx, lensY, size.lens, size.lens * 0.4, 0, 0, 7);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
  };

  const { ref, invalidate } = useCanvas2D(draw, { running, maxDpr: typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 600 ? 1.25 : 2 });
  // repaint when levels change while paused
  useEffect(() => invalidate(), [levels, invalidate]);

  const mixed = levels;
  const close = closeness(mixed, target.rgb);
  const ready = running;

  return (
    <div className="cm-stage" style={{ ['--close' as string]: close.toFixed(3) }}>
      <canvas ref={ref} className="cm-canvas" aria-hidden="true" />
      <div className={`cm-top ${won ? 'won' : ''}`} aria-live="polite">
        <div className="cm-sw" role="img" aria-label={`Target colour: ${target.name}`}>
          <span className="cm-disc" style={{ background: toCss(target.rgb) }} />
          <span className="cm-cap">Target</span>
        </div>
        <div className="cm-sw mine" role="img" aria-label="Your mix">
          <span className="cm-disc ring" style={{ background: toCss(mixed) }} />
          <span className="cm-cap">{won ? 'Matched!' : 'Yours'}</span>
        </div>
      </div>
      <div className="cm-dials" role="group" aria-label="Light dials">
        {CHANNELS.map((name, i) => (
          <Dial
            key={name}
            name={name}
            colour={DIAL_COLOURS[i]!}
            level={levels[i]!}
            selected={sel === i}
            disabled={!ready}
            onSelect={() => select(i)}
            onChange={(v) => setLevel(i, v)}
          />
        ))}
      </div>
    </div>
  );
}

interface DialProps {
  name: string;
  colour: string;
  level: number;
  selected: boolean;
  disabled: boolean;
  onSelect(): void;
  onChange(v: number): void;
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
}
function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

function Dial({ name, colour, level, selected, disabled, onSelect, onChange }: DialProps) {
  const ref = useRef<HTMLDivElement>(null);
  const levelRef = useRef(level);
  levelRef.current = level;
  const drag = useRef(-1);

  const fromEvent = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    onChange(levelFromPointer(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), levelRef.current));
  };
  const ang = dialAngle(level);
  const [hx, hy] = polar(50, 50, 33, ang);
  return (
    <div className={`cm-dial ${selected ? 'sel' : ''}`} style={{ ['--c' as string]: colour }}>
      <div
        ref={ref}
        className="cm-knob"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${name} light`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(level * 100)}
        onPointerDown={(e) => {
          if (disabled) return;
          drag.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          onSelect();
          fromEvent(e);
        }}
        onPointerMove={(e) => {
          if (e.pointerId === drag.current) fromEvent(e);
        }}
        onPointerUp={() => (drag.current = -1)}
        onPointerCancel={() => (drag.current = -1)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.2 : 0.05;
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(level + step);
          else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(level - step);
          else return;
          e.preventDefault();
          onSelect();
        }}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="46" className="cm-face" />
          <path d={arc(50, 50, 38, -135, 135)} className="cm-track" />
          {level > 0.005 && <path d={arc(50, 50, 38, -135, ang)} className="cm-fill" />}
          <circle cx={hx} cy={hy} r="6.5" className="cm-handle" />
          <circle cx="50" cy="50" r="15" className="cm-core" style={{ opacity: 0.25 + level * 0.75 }} />
        </svg>
      </div>
      <span className="cm-name">{name}</span>
    </div>
  );
}
