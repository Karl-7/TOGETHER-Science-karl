// The lab's bench, hosted in the app: the whole experiment drawn by the lab's own scene code, and under it what the
// board in your hand shows (light grid, small screen, motor, speaker, buttons, knob), the readouts, the chart and
// the simulator. A port of the running part of the lab page (app.js `frame`, `render`, `drawScreen`, the simulator
// panel): the raw frame comes from the board while it is live and from the simulator otherwise; the engine ticks;
// the frame is drawn, played on the laptop and sent to the board. The small screen is drawn by the board's own
// drawer (boardscreen.js) from the same strings the board is sent, so the page and the board show one picture.
import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { BOARD_SOUNDS, type BoardSound } from '@together/protocol';
import { kitHub } from '../../props/kitHub';
import { acquireKit, kitLinkState, sendFx } from '../../props/kitLink';
import { useKitStatus } from '../../props/useKitStatus';
import { FirmwareInstall } from '../../firmware/FirmwareInstall';
import { LabBoardScreen, LabEngine, LabScenes, SCENE_H, SCENE_W, type LabOut, type LabRaw, type LabRead } from './engine/lab';
import { CATALOG, planUsesMic, planWantsZones, type LabPlan } from './presets';
import { BoardLink, SENDS_NOTHING, ingestSamples } from './host/board';
import { FrameWriter, SCREEN_TEXT, quietFrame, screenColor, screenTokens, type ScreenTokens } from './host/frame';
import { FALL_TIME, SHAKE_TAP, SLIDERS, newSim, press, rawInputs, release, type SliderId } from './host/inputs';
import { LaptopAudio } from './host/audio';
import { sfxIndex } from './host/sfx';
import { Chart, type LegendItem } from './host/chart';

/** The lab page's frame interval, ms (app.js `setInterval(frame, 33)`). */
const FRAME_MS = 33;
/** The chart takes every third frame: 10 points a second (app.js render). */
const CHART_EVERY = 3;
/** How long after a link opens the page says the board sends nothing, ms (app.js connect). */
const QUIET_LINK_MS = 3000;

export type LinkState = 'connected' | 'silent' | 'waiting' | 'simulator';
const LINK_LABEL: Record<LinkState, string> = {
  connected: 'Board connected',
  silent: 'Board silent',
  waiting: 'Waiting for the board',
  simulator: 'Simulator',
};

const SLIDER_ROWS: { id: SliderId; label: string }[] = [
  { id: 'dist', label: 'Distance' },
  { id: 'roll', label: 'Tilt left / right' },
  { id: 'pitch', label: 'Tilt forward / back' },
  { id: 'spin', label: 'Spin' },
  { id: 'mic', label: 'Sound' },
];
/** Sliders that follow the board's sensors while it is live (the Sound slider follows the laptop microphone). */
const BOARD_SLIDERS: SliderId[] = ['dist', 'roll', 'pitch', 'spin'];

function fmt(r: LabRead): string {
  if (typeof r.value !== 'number') return String(r.value);
  if (!Number.isFinite(r.value)) return '—';
  return r.value.toFixed(r.digits) + (r.err != null ? ' ± ' + r.err.toFixed(r.digits) : '');
}

/** Labels under the on-screen buttons: the reagent on that button, else the control's role (app.js renderPlan). */
function padLabels(p: LabPlan): [string, string, string] {
  const out: [string, string, string] = ['', '', ''];
  for (let i = 1; i <= 3; i++) {
    let text = p.reagents.find((r) => r.button === i)?.name ?? '';
    if (!text) text = p.controls.find((c) => c.control === `button${i}`)?.role ?? '';
    if (!text && i === 3) text = p.controls.find((c) => c.control === 'knob')?.role ?? '';
    out[i - 1] = text || (i === 3 ? 'Knob (press = button 3)' : '');
  }
  return out;
}

export interface BenchProps {
  plan: LabPlan;
  running: boolean;
  /** Receives the readouts of every frame, for the lesson side (PredictPanel reads one by its label). */
  reads: MutableRefObject<LabRead[]>;
}

export function Bench({ plan, running, reads }: BenchProps) {
  const [link, setLink] = useState<LinkState>('simulator');
  const [notice, setNotice] = useState('');
  const [micOn, setMicOn] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const runningRef = useRef(running);
  runningRef.current = running;
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;

  const dom = {
    scene: useRef<HTMLCanvasElement>(null),
    chart: useRef<HTMLCanvasElement>(null),
    grid: useRef<HTMLDivElement>(null),
    banner: useRef<HTMLDivElement>(null),
    lcd: useRef<HTMLCanvasElement>(null),
    motorBar: useRef<HTMLElement>(null),
    motorTxt: useRef<HTMLElement>(null),
    toneBar: useRef<HTMLElement>(null),
    toneTxt: useRef<HTMLElement>(null),
    pads: [useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null)],
    kval: useRef<HTMLElement>(null),
    reads: useRef<HTMLDivElement>(null),
    legend: useRef<HTMLDivElement>(null),
    slider: useRef<Partial<Record<SliderId, HTMLInputElement | null>>>({}).current,
    out: useRef<Partial<Record<SliderId, HTMLOutputElement | null>>>({}).current,
  };
  const domRef = useRef(dom);
  domRef.current = dom;

  // Everything the loop owns lives for one plan.
  const host = useRef<ReturnType<typeof makeHost> | null>(null);
  if (!host.current || host.current.plan !== plan) host.current = makeHost(plan);
  const h = host.current;

  useEffect(() => {
    const { eng, sim, board, writer, audio, chart, screen, wantZones } = h;
    let alive = true;
    let frameNo = 0;
    let linkOpenedAt = 0;
    let quietWarned = false;
    let wasRunning = false;
    let readKey = '';
    let readNodes: [HTMLElement, HTMLElement][] = [];
    let legendKey = '';
    let screenTrouble = '';

    h.hooks.notice = (t) => alive && setNotice(t);
    h.hooks.changed = () => alive && setLink(board.live() ? 'connected' : board.connected ? (board.link.silent ? 'silent' : 'waiting') : 'simulator');

    const releaseKit = acquireKit();
    const offSamples = kitHub.subscribeSamples((samples) => ingestSamples(board, samples, performance.now() / 1000));

    const send = (O: LabOut, now: number, scr: ScreenTokens) => {
      const ls = kitLinkState();
      if (!ls.bridgeOpen && !ls.serialOpen) return;
      const line = writer.build(O, now, scr, runningRef.current && wantZones, () => (board.zones = null));
      if (line) sendFx(line);
    };

    // A picture or an event that cannot be written: the board screen falls back to the text, and a notice says so
    // (once, until it is fixed) (app.js screenTokens).
    function screenWords(O: LabOut): ScreenTokens {
      const scr = screenTokens(O);
      if (scr.trouble !== screenTrouble) {
        if (scr.trouble) setNotice(`${SCREEN_TEXT} (${scr.trouble}).`);
        else setNotice((n) => (n.startsWith(SCREEN_TEXT) ? '' : n));
        screenTrouble = scr.trouble;
      }
      return scr;
    }

    // The page's copy of the board's small screen, with the inputs the board would use itself: its accelerometer
    // and clock from the board, or from the simulator with no board (app.js drawScreen).
    function drawScreen(scr: ScreenTokens, raw: LabRaw, now: number) {
      screen.update(scr.g, scr.d, scr.e, raw, (raw.dev ?? now) * 1000);
      const g = domRef.current.lcd.current?.getContext('2d');
      if (g) screen.blit(g);
    }

    function render(O: LabOut, now: number) {
      const d = domRef.current;
      const I = O.inputs!;
      const cells = d.grid.current?.children;
      if (cells) {
        for (let i = 0; i < 9; i++) {
          const c = O.px[i]!;
          const lum = Math.max(c[0], c[1], c[2]);
          const cell = cells[i] as HTMLElement;
          cell.style.background = lum > 0 ? screenColor(c) : '#0b0d10';
          cell.style.boxShadow = lum > 12 ? `0 0 ${Math.round(8 + lum / 9)}px ${screenColor(c)}` : 'none';
        }
        const j = O.vib > 0.03 ? O.vib * 7 : 0;
        d.grid.current!.style.transform = j
          ? `translate(${((Math.random() * 2 - 1) * j).toFixed(1)}px,${((Math.random() * 2 - 1) * j).toFixed(1)}px)`
          : '';
      }
      if (d.banner.current) d.banner.current.textContent = O.msg || (O.errors.length ? 'Effect error: ' + O.errors[0] : '');

      const cv = d.scene.current;
      const g = cv?.getContext('2d');
      if (cv && g) {
        const k = cv.width / SCENE_W;
        g.setTransform(k, 0, 0, k, 0, 0);
        LabScenes.draw(g, SCENE_W, SCENE_H, O, now);
      }

      const spinning = Math.abs(O.spin) > 0.02;
      const mv = spinning ? Math.abs(O.spin) : O.vib;
      if (d.motorBar.current) d.motorBar.current.style.width = Math.round(mv * 100) + '%';
      if (d.motorTxt.current) d.motorTxt.current.textContent = mv < 0.03 ? 'off' : (spinning ? 'spin ' : 'buzz ') + Math.round(mv * 100) + '%';
      if (d.toneBar.current) d.toneBar.current.style.width = Math.round((O.tone ? O.tone.vol : O.noise) * 100) + '%';
      if (d.toneTxt.current) d.toneTxt.current.textContent = O.tone ? Math.round(O.tone.f) + ' Hz' : O.noise > 0.05 ? 'noise' : 'silent';

      for (let i = 0; i < 3; i++) {
        const b = d.pads[i]!.current;
        if (!b) continue;
        const c = i < 2 ? O.btn[i] : O.ring;
        b.style.borderColor = c ? screenColor(c) : '';
        b.classList.toggle('down', !!I.down[i + 1]);
      }
      if (d.kval.current) d.kval.current.textContent = String(I.knob);

      const box = d.reads.current;
      if (box) {
        const key = O.reads.map((r) => r.label + '/' + r.kind).join('|');
        if (key !== readKey) {
          readKey = key;
          readNodes = [];
          box.textContent = '';
          for (const r of O.reads) {
            const item = document.createElement('div');
            item.className = 'ho-read';
            const label = document.createElement('span');
            label.textContent = r.label;
            const kind = document.createElement('small');
            kind.className = `ho-kind ho-kind--${r.kind}`;
            kind.textContent = r.kind;
            const v = document.createElement('b');
            const u = document.createElement('small');
            item.append(label, kind, v, u);
            box.appendChild(item);
            readNodes.push([v, u]);
          }
        }
        O.reads.forEach((r, i) => {
          readNodes[i]![0].textContent = fmt(r);
          readNodes[i]![1].textContent = r.unit;
        });
      }
      reads.current = O.reads;

      const o = d.out;
      if (o.dist) o.dist.textContent = I.dist == null ? 'no target' : Math.round(I.dist) + ' mm';
      if (o.roll) o.roll.textContent = I.roll.toFixed(0) + '°';
      if (o.pitch) o.pitch.textContent = I.pitch.toFixed(0) + '°';
      if (o.spin) o.spin.textContent = I.gyro.toFixed(0) + ' °/s';
      if (o.mic) o.mic.textContent = Math.round(I.mic * 100) + ' %';
      const s = d.slider;
      if (board.live()) {
        // The sliders follow the real sensors.
        if (s.dist) s.dist.value = String(I.dist == null ? SLIDERS.dist.max : I.dist);
        if (s.roll) s.roll.value = String(I.roll);
        if (s.pitch) s.pitch.value = String(I.pitch);
        if (s.spin) s.spin.value = String(I.gyro);
      }
      if (audio.micOn && s.mic) s.mic.value = String(Math.round(I.mic * 100));

      frameNo++;
      const ccv = d.chart.current;
      const cg = ccv?.getContext('2d');
      if (frameNo % CHART_EVERY === 0) {
        chart.add(O.plots, now);
        if (ccv && cg) {
          const dpr = ccv.width / Math.max(1, ccv.clientWidth);
          cg.setTransform(dpr, 0, 0, dpr, 0, 0);
          const legend = chart.draw(cg, ccv.clientWidth, ccv.clientHeight, now);
          drawLegend(d.legend.current, legend);
        }
      }
    }

    function drawLegend(lg: HTMLDivElement | null, legend: LegendItem[]) {
      if (!lg) return;
      const key = legend.map((l) => l.text).join('|');
      if (key === legendKey && lg.childNodes.length) return;
      legendKey = key;
      lg.textContent = '';
      for (const l of legend) {
        const item = document.createElement('span');
        const sw = document.createElement('i');
        sw.style.background = l.color;
        item.append(sw, document.createTextNode(l.text));
        lg.appendChild(item);
      }
      if (!legend.length) lg.textContent = 'This experiment has no chart';
    }

    function frame() {
      const nowMs = performance.now();
      const now = nowMs / 1000;
      const ls = kitLinkState();
      const open = ls.bridgeOpen || ls.serialOpen;
      if (open && !board.connected) {
        board.connect();
        linkOpenedAt = nowMs;
        quietWarned = false;
      } else if (!open && board.connected) board.disconnect();
      if (board.connected && !board.last && !quietWarned && nowMs - linkOpenedAt > QUIET_LINK_MS) {
        quietWarned = true;
        setNotice(SENDS_NOTHING);
      }

      if (!runningRef.current) {
        if (wasRunning) {
          // Paused: the board stops buzzing and glowing, the laptop goes quiet.
          wasRunning = false;
          const quiet = quietFrame();
          send(quiet, now, screenTokens(quiet));
          audio.suspend();
        }
        return;
      }
      if (!wasRunning) {
        wasRunning = true;
        audio.init();
      }
      audio.micRead();
      board.watch(now);
      const raw = rawInputs(board, sim, now, wantZones, audio.micOn ? audio.micLevel : null);
      const O = eng.tick(raw, now);
      const scr = screenWords(O);
      render(O, now);
      drawScreen(scr, raw, now);
      audio.frame(O, soundRef.current);
      send(O, now, scr);
    }

    const timer = setInterval(frame, FRAME_MS);

    // The keyboard stands in for the board while the experiment runs (app.js start).
    const KEYS: Record<string, 0 | 1 | 2> = { '1': 0, '2': 1, '3': 2, ' ': 2 };
    const typing = (e: KeyboardEvent) => /^(TEXTAREA|INPUT|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? '');
    const onDown = (e: KeyboardEvent) => {
      if (!runningRef.current || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = KEYS[e.key];
      if (k !== undefined) {
        e.preventDefault();
        if (!e.repeat) {
          press(sim, k);
          audio.init();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        sim.knob++;
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        sim.knob--;
      } else if (e.key === 's' || e.key === 'S') sim.shaking = true;
      else if (e.key === 'p' || e.key === 'P') sim.pouring = true;
    };
    const onUp = (e: KeyboardEvent) => {
      const k = KEYS[e.key];
      if (k !== undefined) release(sim, k);
      else if (e.key === 's' || e.key === 'S') sim.shaking = false;
      else if (e.key === 'p' || e.key === 'P') sim.pouring = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);

    // Sharp scene and chart on every screen: the backing store follows the box.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => fit());
    function fit() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      for (const c of [domRef.current.scene.current, domRef.current.chart.current]) {
        if (!c) continue;
        const w = Math.round(c.clientWidth * dpr);
        const hh = Math.round(c.clientHeight * dpr);
        if (w > 0 && (c.width !== w || c.height !== hh)) {
          c.width = w;
          c.height = hh;
        }
      }
    }
    fit();
    for (const c of [domRef.current.scene.current, domRef.current.chart.current]) if (c) ro?.observe(c);

    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      ro?.disconnect();
      if (wasRunning) {
        const quiet = quietFrame();
        send(quiet, performance.now() / 1000, screenTokens(quiet));
      }
      offSamples();
      releaseKit();
      audio.close();
    };
  }, [h, reads]);

  // The laptop microphone starts on its own for an experiment that listens (app.js loadPlan), once it runs.
  const askedMic = useRef(false);
  useEffect(() => {
    if (!running || askedMic.current || !planUsesMic(plan)) return;
    askedMic.current = true;
    void toggleMic(true);
  });

  async function toggleMic(on: boolean) {
    if (!on) {
      h.audio.micStop();
      setMicOn(false);
      return;
    }
    const err = await h.audio.micStart();
    setMicOn(!err);
    if (err) setNotice(`Cannot use the laptop microphone (${err}). Use the Sound slider instead.`);
  }

  const hold = (i: 0 | 1 | 2) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      e.preventDefault();
      press(h.sim, i);
      h.audio.init();
    },
    onPointerUp: () => release(h.sim, i),
    onPointerLeave: () => release(h.sim, i),
    onPointerCancel: () => release(h.sim, i),
  });
  const labels = padLabels(plan);
  // The lab's "Start again" washes out the big beaker, which only the `reagents` effect keeps (engine.js resetLab).
  const washable = plan.effects.some((e) => e.effect === 'reagents');
  const simulated = link !== 'connected';

  return (
    <section className={`ho-bench${simulated ? ' ho-bench--sim' : ''}`} aria-label="Bench">
      <div className="ho-row">
        <LinkPill state={link} />
        <div ref={dom.banner} className="ho-banner" aria-live="polite" />
        {washable && (
          <button type="button" className="ho-small" onClick={() => h.eng.resetLab()}>
            Wash out the big beaker
          </button>
        )}
      </div>
      {notice && <p className="ho-notice">{notice}</p>}
      <canvas ref={dom.scene} className="ho-scene" role="img" aria-label={plan.title} />

      <h3 className="ho-h">The board in your hand</h3>
      <div className="ho-stage">
        <canvas ref={dom.lcd} className="ho-lcd" width={LabBoardScreen.W} height={LabBoardScreen.H} aria-label="The board's small screen" />
        <div ref={dom.grid} className="ho-grid" aria-label="Light grid">
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        <div className="ho-meters">
          <div className="ho-meter">
            <span>Motor</span>
            <div className="ho-track">
              <i ref={dom.motorBar} />
            </div>
            <b ref={dom.motorTxt}>off</b>
          </div>
          <div className="ho-meter">
            <span>Speaker</span>
            <div className="ho-track">
              <i ref={dom.toneBar} />
            </div>
            <b ref={dom.toneTxt}>silent</b>
          </div>
        </div>
      </div>

      <div className="ho-pads">
        <div className="ho-pad">
          <button ref={dom.pads[0]} type="button" className="ho-btn" {...hold(0)}>
            1
          </button>
          <span>{labels[0]}</span>
        </div>
        <div className="ho-pad">
          <button ref={dom.pads[1]} type="button" className="ho-btn" {...hold(1)}>
            2
          </button>
          <span>{labels[1]}</span>
        </div>
        <div className="ho-pad ho-pad--knob">
          <div className="ho-knobrow">
            <button type="button" className="ho-small" aria-label="Turn knob back" onClick={() => { h.sim.knob--; h.audio.init(); }}>
              −
            </button>
            <button ref={dom.pads[2]} type="button" className="ho-btn ho-btn--ring" aria-label="Press the knob" {...hold(2)}>
              <b ref={dom.kval}>0</b>
            </button>
            <button type="button" className="ho-small" aria-label="Turn knob forward" onClick={() => { h.sim.knob++; h.audio.init(); }}>
              ＋
            </button>
          </div>
          <span>{labels[2]}</span>
        </div>
      </div>
      <p className="ho-hint">No board? Keyboard: 1 2 = buttons, 3 or space = press the knob, ← → = turn the knob, hold S = shake, hold P = tilt to pour</p>

      <div ref={dom.reads} className="ho-reads" />
      <canvas ref={dom.chart} className="ho-chart" aria-hidden="true" />
      <div ref={dom.legend} className="ho-legend" />

      <details className="ho-sensors" open>
        <summary>
          Sensors <span className="ho-muted">{simulated ? '(simulated: drag the sliders)' : '(from the board)'}</span>
        </summary>
        <div className="ho-sliders">
          {SLIDER_ROWS.map(({ id, label }) => (
            <label key={id} className={!simulated && BOARD_SLIDERS.includes(id) ? 'ho-live' : undefined}>
              {label} <output ref={(n) => { dom.out[id] = n; }} />
              <input
                ref={(n) => { dom.slider[id] = n; }}
                type="range"
                min={SLIDERS[id].min}
                max={SLIDERS[id].max}
                defaultValue={SLIDERS[id].value}
                onInput={(e) => { h.sim.slider[id] = +e.currentTarget.value; }}
              />
            </label>
          ))}
          <div className="ho-row ho-wrap">
            <button
              type="button"
              className="ho-small"
              onClick={() => { h.sim.shakeUntil = performance.now() / 1000 + SHAKE_TAP; }}
              onPointerDown={() => { h.sim.shaking = true; }}
              onPointerUp={() => { h.sim.shaking = false; }}
              onPointerLeave={() => { h.sim.shaking = false; }}
              onPointerCancel={() => { h.sim.shaking = false; }}
            >
              Shake (hold)
            </button>
            <button type="button" className="ho-small" onClick={() => { h.sim.fallUntil = performance.now() / 1000 + FALL_TIME; }}>
              Drop for {FALL_TIME} s
            </button>
            <label className="ho-check">
              <input type="checkbox" onChange={(e) => { h.sim.swing = e.currentTarget.checked; }} /> Swing
            </label>
            <label className="ho-check">
              <input type="checkbox" checked={micOn} onChange={(e) => void toggleMic(e.currentTarget.checked)} /> Use laptop microphone
            </label>
            <label className="ho-check">
              <input type="checkbox" checked={soundOn} onChange={(e) => setSoundOn(e.currentTarget.checked)} /> Laptop sound
            </label>
          </div>
          {soundOn && <SoundPreview audio={h.audio} />}
        </div>
      </details>
    </section>
  );
}

/** Every sound the board's speaker can make, played on the laptop by the board's own synthesizer (host/sfx.ts). */
function SoundPreview({ audio }: { audio: LaptopAudio }) {
  const [on, setOn] = useState<Partial<Record<BoardSound, boolean>>>({});
  const [size, setSize] = useState(50);
  const play = (name: BoardSound, l: number, s = size) => audio.preview({ op: 'play', fx: sfxIndex(name), l, s });
  useEffect(() => () => audio.preview({ op: 'quiet' }), [audio]);
  const names = Object.keys(BOARD_SOUNDS) as BoardSound[];
  return (
    <details>
      <summary>Board sounds</summary>
      <div className="ho-row ho-wrap">
        {names.map((name) =>
          BOARD_SOUNDS[name] === 'once' ? (
            <button key={name} type="button" className="ho-small" onClick={() => play(name, 100)}>
              {name}
            </button>
          ) : (
            <label key={name} className="ho-check">
              <input
                type="checkbox"
                checked={!!on[name]}
                onChange={(e) => {
                  const v = e.currentTarget.checked;
                  setOn((o) => ({ ...o, [name]: v }));
                  play(name, v ? 100 : 0);
                }}
              />{' '}
              {name}
            </label>
          ),
        )}
        <label className="ho-check">
          size{' '}
          <input
            type="range"
            min={0}
            max={100}
            value={size}
            aria-label="Sound size"
            onChange={(e) => {
              const s = Number(e.currentTarget.value);
              setSize(s);
              for (const name of names) if (on[name]) play(name, 100, s);
            }}
          />
        </label>
      </div>
    </details>
  );
}

/** Everything one plan's loop owns. */
function makeHost(plan: LabPlan) {
  const eng = LabEngine.create(CATALOG);
  eng.load(plan);
  const writer = new FrameWriter();
  const hooks = {
    restartTiming: () => eng.restartTiming(),
    forgetOutputs: () => writer.forget(),
    notice: (_t: string) => {},
    changed: () => {},
  };
  return {
    plan,
    eng,
    writer,
    hooks,
    board: new BoardLink(hooks),
    /** The page's copy of the board's small screen (app.js `mock`). */
    screen: new LabBoardScreen.Mock(),
    sim: newSim(),
    audio: new LaptopAudio(),
    chart: new Chart(),
    wantZones: planWantsZones(plan),
  };
}

/** The board link as it is: connected, silent, waiting for its first line, or the simulator standing in. */
function LinkPill({ state }: { state: LinkState }) {
  const kit = useKitStatus();
  return (
    <span className="ho-link">
      <span className={`ho-pill ho-pill--${state}`}>{LINK_LABEL[state]}</span>
      {state === 'simulator' && (
        <button type="button" className="ho-small" onClick={() => (kit.canUsb ? void kit.connectUsb() : kit.connect())}>
          Connect board
        </button>
      )}
      {kit.canUsb && <FirmwareInstall className="ho-small ho-fw" />}
      {kit.error && <span className="ho-muted">{kit.error}</span>}
    </span>
  );
}
