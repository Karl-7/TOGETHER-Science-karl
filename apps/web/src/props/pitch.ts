/**
 * Pitch of a monophonic buffer by normalized autocorrelation (McLeod-style).
 * Returns Hz, or null when the sound is too quiet or not clearly pitched.
 */
export function detectPitch(buf: Float32Array, sampleRate: number, minHz = 80, maxHz = 1100): number | null {
  const n = buf.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += buf[i]! * buf[i]!;
  if (Math.sqrt(energy / n) < 0.01) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / minHz));
  const nsdf = new Float32Array(maxLag + 2);
  const half = n - maxLag;
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let acf = 0;
    let m = 0;
    for (let i = 0; i < half; i++) {
      const a = buf[i]!;
      const b = buf[i + lag]!;
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[lag] = m > 0 ? (2 * acf) / m : 0;
  }
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) if (nsdf[lag]! > best) best = nsdf[lag]!;
  if (best < 0.8) return null;
  // The first clear peak avoids octave errors.
  for (let lag = minLag; lag <= maxLag; lag++) {
    const v = nsdf[lag]!;
    if (v >= 0.9 * best && v >= nsdf[lag - 1]! && v >= nsdf[lag + 1]!) {
      const a = nsdf[lag - 1]!;
      const c = nsdf[lag + 1]!;
      const denom = a - 2 * v + c;
      const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
      return sampleRate / (lag + shift);
    }
  }
  return null;
}
