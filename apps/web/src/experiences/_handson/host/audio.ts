// The laptop's speaker and microphone, ported from the lab's app.js (`audioInit`, `blip`, `audioFrame`, `micStart`,
// `micStop`, `micRead`). The board has a buzzer but no microphone; the laptop plays the experiment's sound and
// listens for it.
import type { LabOut } from '../engine/lab';
import { LAPTOP_BEEP_GAIN, LAPTOP_TONE_GAIN } from './frame';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

interface Voice {
  o: OscillatorNode;
  g: GainNode;
}

export class LaptopAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private v1!: Voice;
  private v2!: Voice;
  private ng!: GainNode;
  private an: AnalyserNode | null = null;
  private micBuf = new Float32Array(1024);
  private stream: MediaStream | null = null;
  /** The microphone's level, 0..1, held on peaks and let down slowly. */
  micLevel = 0;
  micOn = false;

  /** Start (or resume) the sound; browsers allow it only after a tap or a key. */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);
    const voice = (): Voice => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      g.gain.value = 0;
      o.connect(g);
      g.connect(this.master);
      o.start();
      return { o, g };
    };
    this.v1 = voice();
    this.v2 = voice();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    const lp = ctx.createBiquadFilter();
    src.buffer = buf;
    src.loop = true;
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    this.ng = ctx.createGain();
    this.ng.gain.value = 0;
    src.connect(lp);
    lp.connect(this.ng);
    this.ng.connect(this.master);
    src.start();
  }

  private blip(f: number, ms: number, vol: number, type: OscillatorType = 'sine') {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = clamp(f, 30, 8000);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + ms / 1000 + 0.02);
  }

  /** Play this frame's sound; `on` is the "Laptop sound" switch. */
  frame(O: LabOut, on: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (v: Voice, tone: LabOut['tone']) => {
      v.g.gain.setTargetAtTime(on && tone ? tone.vol * LAPTOP_TONE_GAIN : 0, t, 0.02);
      if (tone) v.o.frequency.setTargetAtTime(clamp(tone.f, 30, 8000), t, 0.015);
    };
    set(this.v1, O.tone);
    set(this.v2, O.tone2);
    this.ng.gain.setTargetAtTime(on ? O.noise * 0.9 : 0, t, 0.03);
    if (!on) return;
    for (const b of O.beeps) this.blip(b.f, b.ms, LAPTOP_BEEP_GAIN);
    for (let i = 0; i < Math.min(O.clicks, 3); i++) this.blip(1700 + Math.random() * 500, 14, 0.25, 'square');
  }

  /** Listen with the laptop microphone. Resolves to an error text when it cannot. */
  async micStart(): Promise<string | null> {
    if (this.micOn) return null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.init();
      if (!this.ctx) return 'no audio in this browser';
      this.an = this.ctx.createAnalyser();
      this.an.fftSize = 1024;
      this.ctx.createMediaStreamSource(stream).connect(this.an);
      this.micBuf = new Float32Array(1024);
      this.stream = stream;
      this.micOn = true;
      return null;
    } catch (e) {
      return e instanceof Error ? e.name || e.message : String(e);
    }
  }

  micStop() {
    this.stream?.getTracks().forEach((tr) => tr.stop());
    this.stream = null;
    this.an = null;
    this.micOn = false;
    this.micLevel = 0;
  }

  micRead() {
    if (!this.micOn || !this.an) return;
    this.an.getFloatTimeDomainData(this.micBuf);
    let s = 0;
    for (let i = 0; i < this.micBuf.length; i++) s += this.micBuf[i]! * this.micBuf[i]!;
    const lv = clamp(Math.sqrt(s / this.micBuf.length) * 5, 0, 1);
    this.micLevel = lv > this.micLevel ? lv : this.micLevel * 0.85 + lv * 0.15;
  }

  /** Silence while paused; the next init() resumes. */
  suspend() {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  close() {
    this.micStop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
