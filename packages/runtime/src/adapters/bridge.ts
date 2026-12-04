import { BridgeMessage, type BridgeCommand, type SourceKind, type StationProfile, type StationState } from '@together/protocol';
import { BaseAdapter, buildProfile, type BaseOptions } from './base';

export const DEFAULT_BRIDGE_URL = 'ws://127.0.0.1:8787';

/** Minimal WebSocket surface (browser WebSocket and Node's global WebSocket both fit). */
export interface WebSocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

export interface BridgeOptions extends BaseOptions {
  WebSocketImpl?: new (url: string) => WebSocketLike;
  /** Wait this long for the bridge's hello (default 3000 ms). */
  helloTimeoutMs?: number;
  /** Reconnect after the socket drops (default true). */
  reconnect?: boolean;
  /** Source this station is expected to deliver (default physical-live). Samples with another source are refused. */
  source?: SourceKind;
}

/** Talks to the local bridge over WebSocket using BridgeMessage / BridgeCommand. */
export class BridgeAdapter extends BaseAdapter {
  readonly kind = 'bridge-ws' as const;
  readonly source: SourceKind;
  private ws: WebSocketLike | undefined;
  private profile: StationProfile | undefined;
  private closed = false;
  private backoff = 500;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private lastStart: { runId: string; channels: string[] } | undefined;
  bridgeVersion: string | undefined;
  observedRateHz: Record<string, number> = {};

  constructor(readonly url: string = DEFAULT_BRIDGE_URL, private readonly bopts: BridgeOptions = {}) {
    super(bopts);
    this.source = bopts.source ?? 'physical-live';
  }

  describe(): StationProfile {
    return this.profile ?? buildProfile({ stationId: this.stationId, label: 'Bridge (no station yet)', transport: 'bridge-ws', channels: [] });
  }

  async connect(): Promise<void> {
    this.closed = false;
    await this.open(true);
  }

  private open(first: boolean): Promise<void> {
    const Impl = this.bopts.WebSocketImpl ?? (globalThis as { WebSocket?: new (url: string) => WebSocketLike }).WebSocket;
    if (!Impl) return Promise.reject(new Error('WebSocket is not available in this environment.'));
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new Impl(this.url);
      this.ws = ws;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        ws.close();
        reject(new Error(`No hello from bridge at ${this.url}.`));
      }, this.bopts.helloTimeoutMs ?? 3000);
      ws.onmessage = (ev) => {
        const msg = this.parse(ev.data);
        if (!msg) return;
        if (msg.type === 'hello' && !settled) {
          settled = true;
          clearTimeout(timeout);
          this.backoff = 500;
          this.onHello(msg, first);
          resolve();
          return;
        }
        this.onMessage(msg);
      };
      ws.onerror = () => {
        /* onclose follows */
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(new Error(`Bridge at ${this.url} is not reachable.`));
          if (first) {
            if (this.ws === ws) this.ws = undefined;
            return; // the caller decides whether to try again
          }
        }
        if (this.ws === ws) this.onDrop();
      };
    });
  }

  private parse(data: unknown): BridgeMessage | undefined {
    try {
      const r = BridgeMessage.safeParse(typeof data === 'string' ? JSON.parse(data) : data);
      if (r.success) return r.data;
      this.stats.malformed++;
    } catch {
      this.stats.malformed++;
    }
    return undefined;
  }

  private onHello(msg: Extract<BridgeMessage, { type: 'hello' }>, first: boolean): void {
    this.bridgeVersion = msg.bridgeVersion;
    if (msg.station) this.profile = msg.station;
    if (first) this.transition('connect', `Bridge ${msg.bridgeVersion}`);
    else this.transition('link-up', 'Bridge reconnected');
    if (msg.station) {
      this.transition('verified', msg.station.label);
      if (!first && this.lastStart) this.send({ type: 'start', ...this.lastStart });
    } else this.publishStatus('Bridge is running but reports no station');
  }

  private onMessage(msg: BridgeMessage): void {
    switch (msg.type) {
      case 'status':
        if (msg.observedRateHz) this.observedRateHz = { ...msg.observedRateHz };
        this.applyRemoteState(msg.state, msg.detail);
        break;
      case 'samples': {
        const ok = msg.samples.filter((s) => s.source === this.source);
        if (ok.length !== msg.samples.length) this.log('warn', `Refused ${msg.samples.length - ok.length} sample(s) with an unexpected source label.`);
        if (ok.length && (this.machine.state === 'connected-unverified' || this.machine.state === 'recovering')) this.transition('verified');
        this.emit(ok);
        break;
      }
      case 'log':
        this.log(msg.level, msg.message);
        break;
      case 'hello':
        if (msg.station) this.profile = msg.station;
        break;
    }
  }

  private applyRemoteState(state: StationState, detail?: string): void {
    switch (state) {
      case 'disconnected':
      case 'interrupted':
        if (this.transition('link-lost', detail)) this.transition('retry', detail);
        break;
      case 'recovering':
        this.transition('retry', detail);
        break;
      case 'ready':
      case 'recording':
        if (this.machine.state === 'disconnected' || this.machine.state === 'interrupted') this.transition('link-up', detail);
        this.transition('verified', detail);
        break;
      case 'configuration-mismatch':
        this.transition('mismatch', detail);
        break;
      case 'calibration-required':
        this.transition('calibration-needed', detail);
        break;
      case 'permission-required':
        this.transition('permission-needed', detail);
        break;
      default:
        if (detail) this.publishStatus(detail);
    }
  }

  private onDrop(): void {
    this.ws = undefined;
    if (this.closed) return;
    this.transition('link-lost', 'Bridge connection lost');
    if (this.bopts.reconnect === false) return;
    this.transition('retry', 'Reconnecting to bridge');
    const delay = this.backoff;
    this.backoff = Math.min(5000, this.backoff * 2);
    this.retryTimer = setTimeout(() => {
      this.open(false).catch(() => {
        /* onclose schedules the next attempt */
      });
    }, delay);
  }

  send(cmd: BridgeCommand): boolean {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(cmd));
    return true;
  }

  async start(channels: string[], runId?: string): Promise<void> {
    await super.start(channels, runId);
    this.lastStart = { runId: runId ?? `run-${Date.now()}`, channels };
    this.send({ type: 'start', ...this.lastStart });
    this.send({ type: 'indicate', state: 'recording' });
  }

  async stop(): Promise<void> {
    if (this.lastStart) this.send({ type: 'stop', runId: this.lastStart.runId });
    this.send({ type: 'indicate', state: 'ready' });
    this.lastStart = undefined;
    await super.stop();
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
    const ws = this.ws;
    this.ws = undefined;
    ws?.close();
    this.transition('close');
  }
}
