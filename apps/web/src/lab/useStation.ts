// Owns one station connection: the adapter, a rolling sample buffer, observed rate and the honest source
// view. A dropped connection keeps the buffer, so the last value freezes and ages instead of vanishing.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Sample, SourceKind, StationProfile, StationState } from '@together/protocol';
import { createAdapter, type ConnectChoice, type ConnectOptions, type LabAdapter, type StatusEvent } from './adapters';
import { sourceView, type SourceInput, type SourceView } from './source';

const BUFFER_S = 120;

export interface Station {
  choice: ConnectChoice | null;
  /** Evidence source carried by the samples themselves (null before the first sample). */
  source: SourceKind | null;
  state: StationState;
  link: SourceInput['link'];
  detail: string;
  /** Why the last connection attempt failed, in plain words. */
  error: string;
  profile: StationProfile | null;
  rateHz: number;
  fromRuntime: boolean;
  /** Rolling buffer of everything received (monitoring), oldest first. */
  samples: React.MutableRefObject<Sample[]>;
  version: number;
  lastSampleAt: number | null;
  view: SourceView;
  connect(choice: ConnectChoice, opts?: ConnectOptions): Promise<void>;
  /** Tell the adapter a recording started/stopped (stamps runId on runtime adapters). Never blocks the Lab. */
  mark(recording: boolean, runId?: string): void;
  disconnect(): Promise<void>;
  adapter: React.MutableRefObject<LabAdapter | null>;
  /** Samples received since the current recording began (null when not recording). */
  capture: React.MutableRefObject<Sample[] | null>;
}

const linkFor = (s: StationState): SourceInput['link'] =>
  s === 'disconnected' || s === 'completed' ? 'closed' : s === 'permission-required' ? 'opening' : 'open';

export function useStation(): Station {
  const adapter = useRef<LabAdapter | null>(null);
  const samples = useRef<Sample[]>([]);
  const capture = useRef<Sample[] | null>(null);
  const arrivals = useRef<number[]>([]);
  const lastAt = useRef<number | null>(null);
  const [choice, setChoice] = useState<ConnectChoice | null>(null);
  const [state, setState] = useState<StationState>('disconnected');
  const [link, setLink] = useState<SourceInput['link']>('idle');
  const [detail, setDetail] = useState('');
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<StationProfile | null>(null);
  const [rateHz, setRate] = useState(0);
  const [version, setVersion] = useState(0);
  const [fromRuntime, setFromRuntime] = useState(false);
  const [lastSampleAt, setLast] = useState<number | null>(null);
  const [observed, setObserved] = useState<SourceKind | null>(null);

  const release = useCallback(async () => {
    const a = adapter.current;
    adapter.current = null;
    if (a) { try { await a.stop(); } catch { /* not recording */ } try { await a.close(); } catch { /* already closed */ } }
  }, []);

  const disconnect = useCallback(async () => {
    await release();
    samples.current = [];
    arrivals.current = [];
    lastAt.current = null;
    setChoice(null); setState('disconnected'); setLink('idle'); setDetail(''); setError(''); setProfile(null); setRate(0); setLast(null); setObserved(null);
  }, [release]);

  const connect = useCallback(async (next: ConnectChoice, opts?: ConnectOptions) => {
    await release();
    samples.current = [];
    arrivals.current = [];
    lastAt.current = null;
    setLast(null); setRate(0); setObserved(null); setProfile(null); setError('');
    setChoice(next);
    setState('connected-unverified');
    setLink('opening');
    setDetail('');
    let a: LabAdapter | null = null;
    try {
      const made = await createAdapter(next, opts);
      a = made.adapter;
      adapter.current = a;
      setFromRuntime(made.fromRuntime);
      a.onStatus((s: StatusEvent) => {
        if (adapter.current !== a) return;
        setState(s.state);
        setLink(linkFor(s.state));
        setDetail(s.detail ?? '');
      });
      a.onSamples((batch: Sample[]) => {
        if (adapter.current !== a || !batch.length) return;
        const buf = samples.current;
        buf.push(...batch);
        capture.current?.push(...batch);
        const src = batch[batch.length - 1]!.source;
        setObserved((cur) => (cur === src ? cur : src));
        const cutoff = batch.at(-1)!.t - BUFFER_S;
        let drop = 0;
        while (drop < buf.length && buf[drop]!.t < cutoff) drop++;
        if (drop) buf.splice(0, drop);
        const now = performance.now();
        for (let i = 0; i < batch.length; i++) arrivals.current.push(now);
        lastAt.current = now;
      });
      await a.connect();
      if (adapter.current !== a) return;
      setProfile(a.describe() ?? null);
      setLink((l) => (l === 'opening' ? 'open' : l));
    } catch (e) {
      if (a && adapter.current !== a) return;
      adapter.current = null;
      try { await a?.close(); } catch { /* never opened */ }
      setState('disconnected');
      setLink('failed');
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [release]);

  // Refresh derived numbers ~8 times per second; plots read the buffer directly.
  useEffect(() => {
    const id = setInterval(() => {
      const now = performance.now();
      const a = arrivals.current;
      while (a.length && a[0]! < now - 3000) a.shift();
      setRate(a.length / 3);
      setLast(lastAt.current);
      setVersion((v) => v + 1);
    }, 125);
    return () => clearInterval(id);
  }, []);

  useEffect(() => () => { void release(); }, [release]);

  const mark = useCallback((recording: boolean, runId?: string) => {
    const a = adapter.current;
    if (!a) return;
    Promise.resolve().then(() => (recording ? a.start([], runId) : a.stop())).catch(() => { /* recording is tracked by the Lab */ });
  }, []);

  const nominalHz = profile?.channels.find((c) => c.rateHz)?.rateHz;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => sourceView({ choice, observed, link, lastSampleAt, rateHz, nominalHz, now: performance.now() }), [choice, observed, link, lastSampleAt, rateHz, nominalHz, version]);

  return { choice, source: observed, state, link, detail, error, profile, rateHz, fromRuntime, samples, version, lastSampleAt, view, connect, disconnect, mark, adapter, capture };
}
