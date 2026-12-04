// Owns one live station connection: the adapter, a rolling sample buffer, observed rate and state.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Sample, SourceKind, StationProfile, StationState } from '@together/protocol';
import { CHOICE_SOURCE, createAdapter, type ConnectChoice, type ConnectOptions, type LabAdapter, type StatusEvent } from './adapters';

const BUFFER_S = 120;

export interface Station {
  choice: ConnectChoice | null;
  source: SourceKind | null;
  state: StationState;
  detail: string;
  profile: StationProfile | null;
  rateHz: number;
  fromRuntime: boolean;
  /** Rolling buffer of everything received (monitoring), oldest first. */
  samples: React.MutableRefObject<Sample[]>;
  version: number;
  lastSampleAt: number | null;
  connect(choice: ConnectChoice, opts?: ConnectOptions): Promise<void>;
  /** Tell the adapter a recording started/stopped (stamps runId on runtime adapters). Never blocks the Lab. */
  mark(recording: boolean, runId?: string): void;
  disconnect(): Promise<void>;
  adapter: React.MutableRefObject<LabAdapter | null>;
  /** Samples received since the current recording began (null when not recording). */
  capture: React.MutableRefObject<Sample[] | null>;
}

export function useStation(): Station {
  const adapter = useRef<LabAdapter | null>(null);
  const samples = useRef<Sample[]>([]);
  const capture = useRef<Sample[] | null>(null);
  const arrivals = useRef<number[]>([]);
  const [choice, setChoice] = useState<ConnectChoice | null>(null);
  const [state, setState] = useState<StationState>('disconnected');
  const [detail, setDetail] = useState('');
  const [profile, setProfile] = useState<StationProfile | null>(null);
  const [rateHz, setRate] = useState(0);
  const [version, setVersion] = useState(0);
  const [fromRuntime, setFromRuntime] = useState(false);
  const [lastSampleAt, setLast] = useState<number | null>(null);
  /** The evidence source the samples themselves carry (never inferred from the transport alone). */
  const [observed, setObserved] = useState<SourceKind | null>(null);

  const disconnect = useCallback(async () => {
    const a = adapter.current;
    adapter.current = null;
    if (a) { try { await a.stop(); await a.close(); } catch { /* already closed */ } }
    samples.current = [];
    arrivals.current = [];
    setChoice(null); setState('disconnected'); setDetail(''); setProfile(null); setRate(0); setLast(null); setObserved(null);
  }, []);

  const connect = useCallback(async (next: ConnectChoice, opts?: ConnectOptions) => {
    await disconnect();
    setChoice(next);
    setState('connected-unverified');
    setDetail('Connecting…');
    try {
      const { adapter: a, fromRuntime: rt } = await createAdapter(next, opts);
      adapter.current = a;
      if (a.source === 'synthetic-fixture') setObserved(a.source);
      setFromRuntime(rt);
      a.onStatus((s: StatusEvent) => {
        if (adapter.current !== a) return;
        setState(s.state);
        setDetail(s.stale ? 'No readings arriving' : s.detail ?? '');
      });
      a.onSamples((batch: Sample[]) => {
        if (adapter.current !== a) return;
        const buf = samples.current;
        buf.push(...batch);
        capture.current?.push(...batch);
        const src = batch[batch.length - 1]?.source;
        if (src) setObserved((cur) => (cur === src ? cur : src));
        const cutoff = (batch.at(-1)?.t ?? 0) - BUFFER_S;
        let drop = 0;
        while (drop < buf.length && buf[drop]!.t < cutoff) drop++;
        if (drop) buf.splice(0, drop);
        const now = performance.now();
        for (let i = 0; i < batch.length; i++) arrivals.current.push(now);
      });
      await a.connect();
      setProfile(a.describe() ?? null);
    } catch (e) {
      adapter.current = null;
      setState('disconnected');
      setDetail(e instanceof Error ? e.message : String(e));
    }
  }, [disconnect]);

  // Refresh derived numbers ~8x per second; the plot reads the buffer directly.
  useEffect(() => {
    const id = setInterval(() => {
      const now = performance.now();
      const a = arrivals.current;
      while (a.length && a[0]! < now - 3000) a.shift();
      setRate(a.length / 3);
      if (a.length) setLast(a.at(-1)!);
      setVersion((v) => v + 1);
    }, 125);
    return () => clearInterval(id);
  }, []);

  useEffect(() => () => { void disconnect(); }, [disconnect]);

  const mark = useCallback((recording: boolean, runId?: string) => {
    const a = adapter.current;
    if (!a) return;
    Promise.resolve().then(() => (recording ? a.start([], runId) : a.stop())).catch(() => { /* recording is tracked by the Lab */ });
  }, []);

  return { choice, source: choice ? observed ?? (CHOICE_SOURCE[choice] === 'synthetic-fixture' ? 'synthetic-fixture' : null) : null, state, detail, profile, rateHz, fromRuntime, samples, version, lastSampleAt, connect, disconnect, mark, adapter, capture };
}
