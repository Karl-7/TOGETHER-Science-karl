import { detectPitch } from './pitch';
import { SHAKE_DECAY_MS, loudness, pourFromTilt } from './smoothing';

export const PHONE_FRESH_MS = 2000;

export type MotionState = 'unsupported' | 'needs-tap' | 'on' | 'denied';
export type MicState = 'unsupported' | 'needs-tap' | 'on' | 'denied';

export interface PhoneSnapshot {
  motion: MotionState;
  mic: MicState;
  tiltDeg?: number;
  tiltAt: number;
  shake: number;
  shakeAt: number;
  rms: number;
  rmsAt: number;
  pitchHz: number | null;
  pitchAt: number;
}

type IOSPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** The phone's own sensors. Everything is feature-detected; nothing throws on a desktop. */
class PhoneHub {
  private s: PhoneSnapshot = { motion: 'unsupported', mic: 'unsupported', tiltAt: -Infinity, shake: 0, shakeAt: -Infinity, rms: 0, rmsAt: -Infinity, pitchHz: null, pitchAt: -Infinity };
  private listeners = new Set<() => void>();
  private motionOn = false;
  private micStream: MediaStream | undefined;
  private ctx: AudioContext | undefined;
  private micTimer: ReturnType<typeof setInterval> | undefined;
  private micUsers = 0;
  private micPending: Promise<boolean> | undefined;
  private motionPending: Promise<boolean> | undefined;
  private inited = false;

  snapshot(): PhoneSnapshot { return this.s; }
  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private set(p: Partial<PhoneSnapshot>) { this.s = { ...this.s, ...p }; }
  private emitState() { this.listeners.forEach((l) => l()); }

  /** Detect what exists. Android and desktop start motion without a prompt; iOS waits for a tap. */
  init() {
    if (this.inited || typeof window === 'undefined') return;
    this.inited = true;
    const hasOrientation = 'DeviceOrientationEvent' in window;
    const needsPerm = hasOrientation && typeof (window.DeviceOrientationEvent as unknown as IOSPermission).requestPermission === 'function';
    const hasMic = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';
    this.set({
      motion: !hasOrientation ? 'unsupported' : needsPerm ? 'needs-tap' : 'on',
      mic: hasMic ? 'needs-tap' : 'unsupported',
    });
    if (hasOrientation && !needsPerm) this.startMotion();
    this.emitState();
  }

  private startMotion() {
    if (this.motionOn) return;
    this.motionOn = true;
    window.addEventListener('deviceorientation', this.onOrientation);
    window.addEventListener('devicemotion', this.onMotion);
  }

  private onOrientation = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return; // desktops fire one empty event
    const r = Math.PI / 180;
    const c = Math.cos(e.beta * r) * Math.cos(e.gamma * r);
    const tilt = Math.acos(Math.max(-1, Math.min(1, c))) / r;
    const first = this.s.tiltAt === -Infinity;
    this.set({ tiltDeg: tilt, tiltAt: performance.now() });
    if (first) this.emitState();
  };

  private onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || a.z === null) return;
    const dev = Math.abs(Math.hypot(a.x, a.y, a.z) - 9.81);
    const level = Math.min(1, dev / 12);
    const now = performance.now();
    const decayed = this.s.shake * Math.exp(-(now - this.s.shakeAt) / 400);
    this.set({ shake: Math.max(level, decayed), shakeAt: now });
  };

  /**
   * Ask for motion permission (iOS) and start it. Must be called from a tap. Concurrent calls share one
   * prompt, so several props can ask from the same tap.
   */
  requestMotion(): Promise<boolean> {
    this.init();
    if (this.s.motion === 'unsupported') return Promise.resolve(false);
    if (this.s.motion === 'on') { this.startMotion(); return Promise.resolve(true); }
    if (!this.motionPending) {
      this.motionPending = this.askMotion().finally(() => { this.motionPending = undefined; });
    }
    return this.motionPending;
  }

  private async askMotion(): Promise<boolean> {
    try {
      const res = await (window.DeviceOrientationEvent as unknown as IOSPermission).requestPermission?.();
      if (res === 'granted') {
        this.set({ motion: 'on' });
        this.startMotion();
        this.emitState();
        return true;
      }
    } catch { /* not a user gesture, or blocked */ }
    this.set({ motion: 'denied' });
    this.emitState();
    return false;
  }

  /** Start the microphone (needs a tap the first time). Reference-counted with releaseMic(). */
  async requestMic(): Promise<boolean> {
    this.init();
    if (this.s.mic === 'unsupported') return false;
    this.micUsers += 1;
    if (this.micStream) return true;
    if (!this.micPending) {
      this.micPending = this.openMic().finally(() => { this.micPending = undefined; });
    }
    const ok = await this.micPending;
    if (!ok) this.micUsers = Math.max(0, this.micUsers - 1);
    return ok;
  }

  private async openMic(): Promise<boolean> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (this.micUsers === 0) { stream.getTracks().forEach((t) => t.stop()); return false; }
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(analyser);
      if (ctx.state === 'suspended') void ctx.resume();
      const buf = new Float32Array(analyser.fftSize);
      this.micStream = stream;
      this.ctx = ctx;
      this.set({ mic: 'on' });
      this.micTimer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let e = 0;
        for (let i = 0; i < buf.length; i++) e += buf[i]! * buf[i]!;
        const now = performance.now();
        const hz = detectPitch(buf, ctx.sampleRate);
        this.set({ rms: Math.sqrt(e / buf.length), rmsAt: now, pitchHz: hz, ...(hz !== null ? { pitchAt: now } : {}) });
      }, 40);
      this.emitState();
      return true;
    } catch {
      this.set({ mic: 'denied' });
      this.emitState();
      return false;
    }
  }

  releaseMic() {
    this.micUsers = Math.max(0, this.micUsers - 1);
    if (this.micUsers > 0) return;
    clearInterval(this.micTimer);
    this.micStream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => undefined);
    this.micStream = undefined;
    this.ctx = undefined;
    if (this.s.mic === 'on') this.set({ mic: 'needs-tap', rmsAt: -Infinity, pitchAt: -Infinity });
    this.emitState();
  }
}

export const phoneHub = new PhoneHub();

/** Phone value for a kind (physical units), or undefined unless fresh real events are arriving. */
export function readPhone(
  kind: 'tilt' | 'pourRate' | 'shake' | 'sound' | 'pitch' | string,
  s: PhoneSnapshot,
  now: number,
  c: { threshold: number; full: number; min: number },
): number | undefined {
  const ok = (at: number) => now - at <= PHONE_FRESH_MS;
  switch (kind) {
    case 'tilt': return ok(s.tiltAt) ? s.tiltDeg : undefined;
    case 'pourRate': return ok(s.tiltAt) && s.tiltDeg !== undefined ? pourFromTilt(s.tiltDeg, c.threshold, c.full) : undefined;
    case 'shake': return ok(s.tiltAt) || ok(s.shakeAt) ? s.shake * Math.exp(-Math.max(0, now - s.shakeAt) / SHAKE_DECAY_MS) : undefined;
    case 'sound': return ok(s.rmsAt) ? loudness(s.rms) : undefined;
    case 'pitch':
      if (!ok(s.rmsAt)) return undefined;
      return s.pitchHz !== null && now - s.pitchAt < 300 ? s.pitchHz : c.min; // unvoiced: rests at the bottom
    default: return undefined;
  }
}
