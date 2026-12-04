// Rehearsal Sandbox: a virtual instrument bench for rehearsing without hardware. Everything on this page is
// rehearsal data from a forward model, labelled synthetic-fixture, and never a measurement.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Box, Circle, Download, RectangleVertical, Trash2 } from 'lucide-react';
import type { GridValue, Sample } from '@together/protocol';
import type { Vec3 } from '@together/scene';
import { Button, IconButton, Segmented, SourceIndicator } from '../design';
import { Bench3D } from './Bench3D';
import {
  dipThresholdMm, MODEL, pendulumPeriod, periodFromDips, smallAnglePeriod, wallDistance,
  type BenchObject, type BenchScene, type ObjectKind,
} from './model';
import { benchStore, toFixtureNdjson, VirtualStationAdapter } from './VirtualStationAdapter';
import './sandbox.css';

const TRACE_S = 10;
const MAX_RECORD_S = 120;
const KIND_LABEL: Record<ObjectKind, string> = { box: 'Box', card: 'Card', ball: 'Ball' };
const KIND_ICON: Record<ObjectKind, JSX.Element> = {
  box: <Box size={16} aria-hidden="true" />,
  card: <RectangleVertical size={16} aria-hidden="true" />,
  ball: <Circle size={16} aria-hidden="true" />,
};

function useBench(): [BenchScene, (fn: (s: BenchScene) => BenchScene) => void] {
  const scene = useSyncExternalStore(benchStore.subscribe, benchStore.get);
  return [scene, benchStore.set];
}

function Slider({ label, value, min, max, step, unit, format, onChange }: {
  label: string; value: number; min: number; max: number; step: number; unit: string;
  format?: (v: number) => string; onChange: (v: number) => void;
}) {
  return (
    <label className="sbx-slider">
      <span className="sbx-slider__row">
        <span>{label}</span>
        <output>{format ? format(value) : `${value} ${unit}`}</output>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** 8 × 8 heatmap of the latest grid, as seen from behind the sensor. Null zones are hatched, never filled. */
function ZoneGrid({ grid }: { grid: GridValue | null }) {
  const cells = grid?.values ?? new Array<number | null>(64).fill(null);
  return (
    <figure className="sbx-panel sbx-heat">
      <figcaption className="sbx-panel__head">
        <span>Zones (mm) <span className="sbx-muted">· sensor's view</span></span>
      </figcaption>
      <div className="sbx-heat__grid" role="img" aria-label={`Zone ranges in millimetres: ${cells.filter((v) => v === null).length} of 64 zones have no target within 4 m`}>
        {cells.map((v, i) => {
          // Near is strong, far is faint (log scale over the documented 20 mm to 4 m).
          const strength = v === null ? 0 : 88 - 80 * Math.min(1, Math.max(0, Math.log(Math.max(v, 20) / 20) / Math.log(200)));
          return (
            <span key={i} className="sbx-heat__cell" data-null={v === null} style={v === null ? undefined : { ['--k' as string]: `${strength.toFixed(0)}%`, color: strength > 50 ? 'var(--sbx-on-strong)' : undefined }}>
              {v === null ? '—' : v}
            </span>
          );
        })}
      </div>
      <p className="sbx-muted sbx-heat__key"><span className="sbx-heat__swatch" aria-hidden="true" /> — beyond 4 m</p>
    </figure>
  );
}

/** Last ten seconds of the min-distance channel. Out-of-range readings break the line. */
function MinTrace({ t, v, now, threshold, yMax }: { t: number[]; v: (number | null)[]; now: number; threshold?: number; yMax: number }) {
  const W = 320, H = 120;
  const x = (s: number) => W - ((now - s) / TRACE_S) * W;
  const y = (mm: number) => H - (Math.min(mm, yMax) / yMax) * H;
  const paths: string[] = [];
  let d = '';
  t.forEach((s, i) => {
    const mm = v[i];
    if (mm === null || mm === undefined) { if (d) paths.push(d); d = ''; return; }
    d += `${d ? 'L' : 'M'}${x(s).toFixed(1)},${y(mm).toFixed(1)}`;
  });
  if (d) paths.push(d);
  const last = [...v].reverse().find((x) => x !== undefined);
  return (
    <figure className="sbx-panel sbx-trace">
      <figcaption className="sbx-panel__head">
        <span>Nearest distance</span>
        <strong className="sbx-big">{last === null || last === undefined ? 'out of range' : `${last} mm`}</strong>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Nearest distance over the last 10 seconds">
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} className="sbx-axis" />
        {threshold ? <line x1="0" x2={W} y1={y(threshold)} y2={y(threshold)} className="sbx-threshold" /> : null}
        {paths.map((p, i) => <path key={i} d={p} className="sbx-line" />)}
      </svg>
      <div className="sbx-trace__axis sbx-muted"><span>−10 s</span><span>0 – {yMax} mm</span><span>now</span></div>
    </figure>
  );
}

function Simulated({ scene }: { scene: BenchScene }) {
  return (
    <details className="sbx-details">
      <summary>What's simulated</summary>
      <ul>
        <li><strong>Sensor:</strong> VL53L5CX, 8 × 8 zones at {MODEL.rateHz} Hz over the documented 45° × 45° field of view. Zone angles are nominal (evenly spaced), not calibrated.</li>
        <li><strong>Ranges:</strong> one ray through each zone centre; the reading is the distance along that ray to the first surface (table, wall, object). A real zone averages over its whole footprint.</li>
        <li><strong>Invalid zones:</strong> no surface within 4 m gives no reading (shown as —). The nearest-distance channel is the smallest valid zone; with none it reports out of range ({MODEL.outOfRange}).</li>
        <li><strong>Noise:</strong> Gaussian, σ = {MODEL.noiseBaseMm} mm + {MODEL.noiseFraction * 100} % of range. An assumption of the same order as the datasheet's ranging accuracy, not measured on any board.</li>
        <li><strong>Not modelled:</strong> surface colour and reflectance, ambient light, cover glass, crosstalk, multiple targets per zone, the 20 mm minimum range.</li>
        <li><strong>Scene:</strong> table top as an unbounded plane at y = 0; wall or backstop as a flat plane; objects held in place (supports are not simulated).</li>
        <li><strong>Pendulum:</strong> θ(t) = θ₀ cos(2πt/T), released from rest whenever length or angle changes, g = {MODEL.g} m/s², bob {MODEL.bobRadiusM * 2000} mm across, string massless and invisible to the sensor, no air damping.</li>
        <li><strong>Period:</strong> T = 2π√(L/g)·(1 + θ₀²/16), the first finite-amplitude correction to the small-angle period. Higher-order terms are dropped (under 0.03 % at 30°).</li>
      </ul>
      {scene.mode === 'objects' ? null : <p className="sbx-muted">The bob passes the beam twice per period, so the dips come every T/2.</p>}
    </details>
  );
}

let nextId = 1;

export default function SandboxPage() {
  const [scene, update] = useBench();
  const adapter = useMemo(() => new VirtualStationAdapter(), []);
  const [grid, setGrid] = useState<GridValue | null>(null);
  const [trace, setTrace] = useState<{ t: number[]; v: (number | null)[] }>({ t: [], v: [] });
  const [selectedId, setSelectedId] = useState<string | null>(scene.objects[0]?.id ?? null);
  const [recording, setRecording] = useState(false);
  const recorded = useRef<Sample[]>([]);
  const [fixture, setFixture] = useState<{ url: string; name: string; frames: number } | null>(null);
  const recordingRef = useRef(false);

  useEffect(() => {
    const buf = { t: [] as number[], v: [] as (number | null)[] };
    const off = adapter.onSamples((samples) => {
      for (const s of samples) {
        if (s.channelId === 'tof.zones') setGrid(s.value as GridValue);
        else if (s.channelId === 'tof.min_distance') {
          buf.t.push(s.t);
          buf.v.push(s.quality.includes('ok') ? (s.value as number) : null);
        }
      }
      if (recordingRef.current) {
        recorded.current.push(...samples);
        if (recorded.current.length >= MAX_RECORD_S * MODEL.rateHz * 2) void stopRecording();
      }
      const cut = (buf.t.at(-1) ?? 0) - 30;
      while (buf.t.length && buf.t[0]! < cut) { buf.t.shift(); buf.v.shift(); }
      setTrace({ t: [...buf.t], v: [...buf.v] });
    });
    void adapter.connect();
    return () => { off(); void adapter.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter]);

  useEffect(() => () => { if (fixture) URL.revokeObjectURL(fixture.url); }, [fixture]);

  const stopRecording = useCallback(async () => {
    recordingRef.current = false;
    setRecording(false);
    await adapter.stop();
    const samples = recorded.current;
    recorded.current = [];
    if (!samples.length) return;
    const s = benchStore.get();
    const blob = new Blob([toFixtureNdjson(samples, s)], { type: 'application/x-ndjson' });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    setFixture({ url: URL.createObjectURL(blob), name: `rehearsal-${s.mode}-${stamp}.ndjson`, frames: Math.round(samples.length / 2) });
  }, [adapter]);

  const startRecording = async () => {
    recorded.current = [];
    setFixture(null);
    await adapter.start([], `rehearsal-${Date.now().toString(36)}`);
    recordingRef.current = true;
    setRecording(true);
  };

  const setPendulum = (patch: Partial<BenchScene['pendulum']>) => update((s) => ({ ...s, pendulum: { ...s.pendulum, ...patch } }));
  const moveObject = useCallback((id: string, position: Vec3) => update((s) => ({ ...s, objects: s.objects.map((o) => (o.id === id ? { ...o, position } : o)) })), [update]);
  const addObject = (kind: ObjectKind) => {
    const id = `${kind}-n${nextId++}`;
    const obj: BenchObject = { id, kind, position: [0, scene.sensorHeightM, 0.35 + 0.1 * (scene.objects.length % 5)] };
    update((s) => ({ ...s, objects: [...s.objects, obj] }));
    setSelectedId(id);
  };
  const removeObject = (id: string) => {
    update((s) => ({ ...s, objects: s.objects.filter((o) => o.id !== id) }));
    if (selectedId === id) setSelectedId(null);
  };
  const selected = scene.objects.find((o) => o.id === selectedId) ?? null;
  const setSelectedPos = (i: 0 | 1 | 2, v: number) => {
    if (!selected) return;
    const p: Vec3 = [...selected.position];
    p[i] = v;
    moveObject(selected.id, p);
  };

  const p = scene.pendulum;
  const T = pendulumPeriod(p.lengthM, p.amplitudeDeg);
  const T0 = smallAnglePeriod(p.lengthM);
  const threshold = dipThresholdMm(p);
  const now = trace.t.at(-1) ?? 0;
  const since = adapter.releaseTime;
  const dipEstimate = useMemo(() => {
    if (scene.mode !== 'pendulum') return null;
    const idx = trace.t.findIndex((t) => t >= since);
    if (idx < 0) return null;
    return periodFromDips(trace.t.slice(idx), trace.v.slice(idx), threshold);
  }, [scene.mode, trace, since, threshold]);
  const visible = useMemo(() => {
    const i = trace.t.findIndex((t) => t >= now - TRACE_S);
    return i < 0 ? { t: [], v: [] } : { t: trace.t.slice(i), v: trace.v.slice(i) };
  }, [trace, now]);
  const yMax = Math.min(4100, Math.max(500, Math.ceil((wallDistance(scene) * 1000 * 1.1) / 100) * 100));
  const fmtM = (v: number) => `${v.toFixed(2)} m`;
  const fmtMm = (v: number) => `${Math.round(v * 1000)} mm`;

  return (
    <main className="sbx">
      <aside className="sbx-side" aria-label="Bench controls">
        <header className="sbx-head">
          <h1>Rehearsal bench</h1>
          <SourceIndicator source="synthetic-fixture" detail="synthetic" />
        </header>

        <Segmented
          label="Bench"
          value={scene.mode}
          onChange={(mode) => update((s) => ({ ...s, mode }))}
          options={[{ value: 'objects', label: 'Objects' }, { value: 'pendulum', label: 'Pendulum' }]}
        />

        {scene.mode === 'objects' ? (
          <section className="sbx-group" aria-label="Objects">
            <div className="sbx-add">
              {(Object.keys(KIND_LABEL) as ObjectKind[]).map((k) => (
                <Button key={k} variant="secondary" size="sm" icon={KIND_ICON[k]} onClick={() => addObject(k)} disabled={scene.objects.length >= 8}>
                  {KIND_LABEL[k]}
                </Button>
              ))}
            </div>
            {scene.objects.length ? (
              <ul className="sbx-objects">
                {scene.objects.map((o) => (
                  <li key={o.id} data-selected={o.id === selectedId}>
                    <button type="button" className="sbx-objects__pick" aria-pressed={o.id === selectedId} onClick={() => setSelectedId(o.id)}>
                      {KIND_ICON[o.kind]} {KIND_LABEL[o.kind]} <span className="sbx-muted">{fmtMm(o.position[2])}</span>
                    </button>
                    <IconButton label={`Remove ${KIND_LABEL[o.kind].toLowerCase()}`} size="sm" icon={<Trash2 size={15} />} onClick={() => removeObject(o.id)} />
                  </li>
                ))}
              </ul>
            ) : null}
            {selected ? (
              <>
                <Slider label="Distance" value={selected.position[2]} min={0.05} max={4.5} step={0.005} unit="m" format={fmtMm} onChange={(v) => setSelectedPos(2, v)} />
                <Slider label="Left / right" value={selected.position[0]} min={-0.8} max={0.8} step={0.005} unit="m" format={fmtMm} onChange={(v) => setSelectedPos(0, v)} />
                <Slider label="Height" value={selected.position[1]} min={0.02} max={0.8} step={0.005} unit="m" format={fmtMm} onChange={(v) => setSelectedPos(1, v)} />
              </>
            ) : null}
            <Slider label="Wall" value={scene.wallM} min={0.3} max={5} step={0.05} unit="m"
              format={(v) => (v > MODEL.maxRangeMm / 1000 ? `${v.toFixed(2)} m, out of range` : fmtM(v))}
              onChange={(wallM) => update((s) => ({ ...s, wallM }))} />
          </section>
        ) : (
          <section className="sbx-group" aria-label="Pendulum">
            <Slider label="Length L" value={p.lengthM} min={0.2} max={1} step={0.01} unit="m" format={fmtM} onChange={(lengthM) => setPendulum({ lengthM })} />
            <Slider label="Release angle θ₀" value={p.amplitudeDeg} min={2} max={30} step={1} unit="°" format={(v) => `${v}°`} onChange={(amplitudeDeg) => setPendulum({ amplitudeDeg })} />
            <Slider label="Sensor to bob" value={p.bobDistanceM} min={0.05} max={0.15} step={0.005} unit="m" format={fmtMm} onChange={(bobDistanceM) => setPendulum({ bobDistanceM })} />
            <Slider label="Bob to backstop" value={p.backstopGapM} min={0.15} max={0.5} step={0.01} unit="m" format={fmtMm} onChange={(backstopGapM) => setPendulum({ backstopGapM })} />
          </section>
        )}

        <section className="sbx-group" aria-label="Sensor">
          <Slider label="Sensor height" value={scene.sensorHeightM} min={0.05} max={0.5} step={0.01} unit="m" format={fmtMm}
            onChange={(sensorHeightM) => update((s) => ({ ...s, sensorHeightM }))} />
          <label className="sbx-check">
            <input type="checkbox" checked={scene.noise} onChange={(e) => update((s) => ({ ...s, noise: e.target.checked }))} />
            Sensor noise
          </label>
        </section>

        <section className="sbx-group sbx-record" aria-label="Record">
          {recording
            ? <Button variant="primary" size="sm" onClick={() => void stopRecording()}>Stop</Button>
            : <Button variant="secondary" size="sm" onClick={() => void startRecording()}>Record</Button>}
          {recording ? <span className="sbx-rec" role="status">Recording</span> : null}
          {fixture && !recording ? (
            <a className="sbx-download" href={fixture.url} download={fixture.name}>
              <Download size={15} aria-hidden="true" /> {fixture.frames} frames
            </a>
          ) : null}
        </section>

        <Simulated scene={scene} />
      </aside>

      <section className="sbx-main" aria-label="Bench">
        <div className="sbx-stage">
          <Bench3D scene={scene} grid={grid} selectedId={selectedId} onSelect={setSelectedId} onMove={moveObject} swingTime={() => adapter.swingTime()} />
          <div className="sbx-stage__badge"><SourceIndicator source="synthetic-fixture" detail="not a measurement" size="sm" /></div>
          {scene.mode === 'objects' ? <p className="sbx-stage__hint">Drag to move</p> : null}
        </div>
        <div className="sbx-readouts">
          <ZoneGrid grid={grid} />
          <MinTrace t={visible.t} v={visible.v} now={now} threshold={scene.mode === 'pendulum' ? threshold : undefined} yMax={yMax} />
          {scene.mode === 'pendulum' ? (
            <section className="sbx-panel sbx-period" aria-label="Period">
              <div className="sbx-panel__head"><span>Period</span></div>
              <dl>
                <dt>Model T, with finite-amplitude correction</dt>
                <dd><strong className="sbx-big">{T.toFixed(3)} s</strong></dd>
                <dt>Small-angle 2π√(L/g)</dt>
                <dd>{T0.toFixed(3)} s <span className="sbx-muted">(+{((T / T0 - 1) * 100).toFixed(2)} %)</span></dd>
                <dt>From simulated dips (derived)</dt>
                <dd>{dipEstimate ? <>{dipEstimate.periodS.toFixed(3)} s <span className="sbx-muted">{dipEstimate.dips} dips</span></> : <span className="sbx-muted">waiting for 3 dips</span>}</dd>
              </dl>
            </section>
          ) : null}
        </div>
      </section>
    </main>
  );
}
