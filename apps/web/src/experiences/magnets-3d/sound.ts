// Optional sound for the experiment: the hum of the pull and the clack of contact. From the TOGETHER-Science teammates' lab page
// (branch `pitch-video`, commit 6edd4a8); only `export` added. Created from a button press, so the browser allows audio.
export class Sound {
  private ctx = new AudioContext()
  private osc = this.ctx.createOscillator()
  private filter = this.ctx.createBiquadFilter()
  private gain = this.ctx.createGain()
  constructor() {
    this.osc.type = 'sawtooth'
    this.filter.type = 'lowpass'
    this.gain.gain.value = 0
    this.osc.connect(this.filter).connect(this.gain).connect(this.ctx.destination)
    this.osc.start()
  }
  set(force: number) {
    const e = Math.min(1, Math.log10(1 + Math.abs(force) * 6) / 2.3)
    const t = this.ctx.currentTime
    this.osc.frequency.setTargetAtTime(force < 0 ? 55 + e * 55 : 62 + e * 96, t, 0.05)
    this.filter.frequency.setTargetAtTime(120 + e * 1400, t, 0.05)
    this.gain.gain.setTargetAtTime(e * 0.16, t, 0.05)
  }
  clack(speed: number) {
    const n = this.ctx.sampleRate * 0.07
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 5)
    const src = this.ctx.createBufferSource()
    const g = this.ctx.createGain()
    g.gain.value = Math.min(0.8, 0.2 + speed)
    src.buffer = buf
    src.connect(g).connect(this.ctx.destination)
    src.start()
  }
  close() {
    this.ctx.close()
  }
}
