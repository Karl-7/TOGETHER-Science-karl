// Optional sound for the experiment: the hiss of the pour. From the TOGETHER-Science teammates' lab page
// (branch `pitch-video`, commit 6edd4a8); only `export` added. Created from a button press, so the browser allows audio.
export class Sound {
  private ctx = new AudioContext()
  private filter = this.ctx.createBiquadFilter()
  private gain = this.ctx.createGain()
  constructor() {
    const n = this.ctx.sampleRate * 2
    const noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
    const src = this.ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    this.filter.type = 'bandpass'
    this.filter.Q.value = 0.8
    this.gain.gain.value = 0
    src.connect(this.filter).connect(this.gain).connect(this.ctx.destination)
    src.start()
  }
  set(q: number) {
    const t = this.ctx.currentTime
    this.filter.frequency.setTargetAtTime(500 + Math.min(q, 14) * 170, t, 0.06)
    this.gain.gain.setTargetAtTime(Math.min(0.22, q * 0.028), t, 0.06)
  }
  close() {
    this.ctx.close()
  }
}
