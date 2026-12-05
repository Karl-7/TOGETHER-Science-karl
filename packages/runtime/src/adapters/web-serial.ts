import type { Sample, StationProfile } from '@together/protocol';
import { LineSplitter, normalizeAtechPacket, parseLine } from '../normalize';
import { FxGate, fxError, LabbaseDecoder, labbaseSamples } from '../labbase';
import { buildKeyMapping, type KeyMapping } from '../registry';
import { BaseAdapter, buildProfile, type BaseOptions } from './base';

/** Minimal Web Serial types (not in the TypeScript DOM lib). */
export interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable?: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
  setSignals?(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
}

export interface SerialLike {
  getPorts(): Promise<SerialPortLike[]>;
  requestPort(options?: { filters?: { usbVendorId?: number; usbProductId?: number }[] }): Promise<SerialPortLike>;
  addEventListener?(type: 'connect' | 'disconnect', cb: (ev: { target?: unknown }) => void): void;
  removeEventListener?(type: 'connect' | 'disconnect', cb: (ev: { target?: unknown }) => void): void;
}

/** Espressif USB vendor id used by the ESP32-S3 boards. */
export const ESPRESSIF_VID = 0x303a;

export interface WebSerialOptions extends BaseOptions {
  serial?: SerialLike;
  baudRate?: number;
  filters?: { usbVendorId?: number; usbProductId?: number }[];
  mapping?: KeyMapping;
  profile?: StationProfile;
}

function navigatorSerial(): SerialLike | undefined {
  return (globalThis as { navigator?: { serial?: SerialLike } }).navigator?.serial;
}

/**
 * Reads newline-delimited JSON straight from the board over Web Serial (Chrome / Edge).
 * Opening a port the first time needs a user gesture: call `connect()` on load (reuses a granted
 * port, else reports `permission-required`), then `requestPermission()` from a click handler.
 */
export class WebSerialAdapter extends BaseAdapter {
  readonly kind = 'web-serial' as const;
  readonly source = 'physical-live' as const;
  private readonly serial: SerialLike | undefined;
  private readonly baudRate: number;
  private readonly filters: { usbVendorId?: number; usbProductId?: number }[];
  private readonly mapping: KeyMapping;
  private readonly profile: StationProfile;
  private port: SerialPortLike | undefined;
  private reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  private t0 = 0;
  private lineSeq = 0;
  private gapPending = false;
  private closing = false;
  private readonly labbase = new LabbaseDecoder();
  private readonly labbaseSeq = new Map<string, number>();
  private writeChain: Promise<void> = Promise.resolve();
  private readonly fx = new FxGate({ write: (value) => this.writeFx(value) });
  private readonly onDisconnect = (ev: { target?: unknown }) => {
    if (!this.port || (ev.target && ev.target !== this.port)) return;
    this.gapPending = true;
    this.fx.reset();
    if (this.transition('link-lost', 'Board unplugged')) this.transition('retry', 'Waiting for the board');
  };
  private readonly onConnect = (ev: { target?: unknown }) => {
    if (this.closing || !this.port || (ev.target && ev.target !== this.port)) return;
    void this.openPort(this.port).catch((e: unknown) => this.publishStatus(`Could not reopen the port: ${e instanceof Error ? e.message : String(e)}`));
  };

  constructor(opts: WebSerialOptions = {}) {
    super(opts);
    this.serial = opts.serial ?? navigatorSerial();
    this.baudRate = opts.baudRate ?? 115200;
    this.filters = opts.filters ?? [{ usbVendorId: ESPRESSIF_VID }];
    this.mapping = opts.mapping ?? buildKeyMapping();
    this.profile = opts.profile ?? buildProfile({ stationId: this.stationId, label: 'USB board', transport: 'web-serial' });
  }

  static isSupported(serial: SerialLike | undefined = navigatorSerial()): boolean {
    return !!serial && typeof serial.requestPort === 'function';
  }

  describe(): StationProfile {
    return this.profile;
  }

  /** Reuse an already-granted port; otherwise move to `permission-required` (no prompt here). */
  async connect(): Promise<void> {
    if (!this.serial) {
      this.publishStatus('Web Serial is not available in this browser. Use Chrome or Edge, or the local bridge.');
      throw new Error('Web Serial is not supported in this browser.');
    }
    this.closing = false;
    this.serial.addEventListener?.('disconnect', this.onDisconnect);
    this.serial.addEventListener?.('connect', this.onConnect);
    const ports = await this.serial.getPorts();
    const port = ports.find((p) => this.matches(p));
    if (!port) {
      this.transition('permission-needed', 'Choose the board to allow access');
      return;
    }
    await this.openPort(port);
  }

  /** Must be called from a user gesture (click). Shows the browser's port picker. */
  async requestPermission(): Promise<void> {
    if (!this.serial) throw new Error('Web Serial is not supported in this browser.');
    this.closing = false;
    this.serial.addEventListener?.('disconnect', this.onDisconnect);
    this.serial.addEventListener?.('connect', this.onConnect);
    const port = await this.serial.requestPort({ filters: this.filters });
    await this.openPort(port);
  }

  private matches(p: SerialPortLike): boolean {
    const info = p.getInfo?.() ?? {};
    return this.filters.length === 0 || this.filters.some((f) => (f.usbVendorId === undefined || f.usbVendorId === info.usbVendorId) && (f.usbProductId === undefined || f.usbProductId === info.usbProductId));
  }

  private async openPort(port: SerialPortLike): Promise<void> {
    this.port = port;
    try {
      await port.open({ baudRate: this.baudRate });
    } catch (e) {
      // Already open (e.g. reconnect race) is fine; anything else is reported.
      if (!(e instanceof Error && /already open/i.test(e.message))) {
        this.publishStatus(`Port could not be opened: ${e instanceof Error ? e.message : String(e)}. Another program may be using it.`);
        throw e;
      }
    }
    // The ESP32-S3's own USB port reads the control lines: data terminal ready on, request to send off, or the board
    // may sit in reset or keep its telemetry to itself (as the Hands-on Lab page opens it).
    try { await port.setSignals?.({ dataTerminalReady: true, requestToSend: false }); } catch { /* not every port has the lines */ }
    const st = this.machine.state;
    if (st === 'disconnected' || st === 'permission-required') {
      this.t0 = this.now();
      this.transition('connect', 'Port open; waiting for data');
    } else this.transition('link-up', 'Port reopened');
    void this.readLoop(port);
  }

  /** Feed raw text into the parser. Exposed so tests can drive it without a port. */
  ingestText(splitter: LineSplitter, text: string): void {
    const lines = splitter.push(text);
    if (!lines.length) return;
    const t = (this.now() - this.t0) / 1000;
    const hostReceivedAt = Date.now();
    const out: Sample[] = [];
    for (const line of lines) {
      const packet = parseLine(line, this.stats);
      if (!packet) continue;
      if (packet.type === 'boot') {
        this.gapPending = true;
        this.log('info', 'Board reported a boot.');
      }
      if (packet.type === 'ack') {
        this.fx.ack();
        continue;
      }
      const seq = ++this.lineSeq;
      const lab = packet.type === 'event' && packet.payload && typeof packet.payload === 'object'
        ? labbaseSamples(this.labbase, packet.payload as { key?: unknown; value?: unknown }, {
          stationId: this.stationId, source: this.source, hostT: t, hostReceivedAt, raw: packet,
          seq: (channel) => { const n = this.labbaseSeq.get(channel) ?? 0; this.labbaseSeq.set(channel, n + 1); return n; },
        })
        : undefined;
      for (const s of lab ?? normalizeAtechPacket(packet, {
        stationId: this.stationId, source: this.source, t, clockDomain: 'host-monotonic', hostReceivedAt, seq,
        mapping: this.mapping, stats: this.stats, log: this.log, deviceClock: this.deviceClock,
      })) {
        if (this.gapPending) {
          s.quality = [...s.quality.filter((q) => q !== 'ok'), 'gap-before'];
          this.gapPending = false;
        }
        out.push(s);
      }
    }
    if (out.length) {
      const st = this.machine.state;
      if (st === 'connected-unverified' || st === 'recovering') this.transition('verified', 'Receiving data');
    }
    this.emit(out);
  }

  /**
   * One labbase output frame (see the `fx` BridgeCommand). Checked against the firmware grammar, then written with one
   * action in flight and the newest waiting. Returns false when the frame is invalid or no port is open.
   */
  sendFx(value: string): boolean {
    if (fxError(value) !== undefined || !this.port?.writable) return false;
    this.fx.offer(value);
    return true;
  }

  private writeFx(value: string): void {
    const port = this.port;
    const bytes = new TextEncoder().encode(`${JSON.stringify({ action: 'fx', value })}\n`);
    this.writeChain = this.writeChain
      .then(async () => {
        const writer = port?.writable?.getWriter();
        if (!writer) return;
        try { await writer.write(bytes); } finally { writer.releaseLock(); }
      })
      .catch((e: unknown) => this.log('warn', `Could not write to the board: ${e instanceof Error ? e.message : String(e)}`));
  }

  private async readLoop(port: SerialPortLike): Promise<void> {
    const splitter = new LineSplitter(8192);
    const decoder = new TextDecoder();
    while (port.readable && !this.closing) {
      const reader = port.readable.getReader();
      this.reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) this.ingestText(splitter, decoder.decode(value, { stream: true }));
        }
      } catch (e) {
        // Non-fatal read errors (framing/parity/buffer overrun) leave `readable` usable; loop again.
        this.gapPending = true;
        this.log('warn', `Serial read error: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        reader.releaseLock();
        this.reader = undefined;
      }
    }
    this.stats.malformed += splitter.overflow;
    if (!this.closing) {
      this.gapPending = true;
      if (this.transition('link-lost', 'Serial stream ended')) this.transition('retry', 'Waiting for the board');
    }
  }

  async close(): Promise<void> {
    this.closing = true;
    this.fx.reset();
    this.serial?.removeEventListener?.('disconnect', this.onDisconnect);
    this.serial?.removeEventListener?.('connect', this.onConnect);
    try {
      await this.reader?.cancel();
    } catch {
      /* ignore */
    }
    try {
      await this.port?.close();
    } catch {
      /* ignore */
    }
    this.port = undefined;
    this.transition('close');
  }
}
