// 1024 samples, 512 positive bins. Reuse the work buffers across frames.
export class Spectrum {
  private real = new Float32Array(1024);
  private imag = new Float32Array(1024);
  readonly bins = new Float32Array(1024);
  private baseline = 0;
  private onset = -1;
  private period = 0.5;
  private last = -1;
  analyze(samples: Float32Array, hz: number, t: number, out: Float32Array) {
    const a = this.real,
      b = this.imag,
      n = a.length;
    let energy = 0;
    b.fill(0);
    for (let i = 0, j = 0; i < n; i++) {
      const x = samples[i] ?? 0;
      energy += x * x;
      a[j] = x * (0.5 - 0.5 * Math.cos((i * 2 * Math.PI) / (n - 1)));
      if (i >= 512) this.bins[i] = x;
      let bit = n >> 1;
      while (j & bit) {
        j ^= bit;
        bit >>= 1;
      }
      j ^= bit;
    }
    for (let len = 2; len <= n; len *= 2) {
      const step = (-Math.PI * 2) / len,
        cs = Math.cos(step),
        sn = Math.sin(step);
      for (let i = 0; i < n; i += len) {
        let c = 1,
          s = 0;
        for (let j = i; j < i + len / 2; j++) {
          const k = j + len / 2,
            x = a[k]! * c - b[k]! * s,
            y = b[k]! * c + a[k]! * s;
          a[k] = a[j]! - x;
          b[k] = b[j]! - y;
          a[j] += x;
          b[j] += y;
          const next = c * cs - s * sn;
          s = s * cs + c * sn;
          c = next;
        }
      }
    }
    out.fill(0, 20, 26);
    for (let i = 0; i < 512; i++) {
      const freq = (i * hz) / n,
        mag = Math.min(1, (Math.hypot(a[i]!, b[i]!) * 4) / n);
      this.bins[i] = mag;
      if (i) {
        const band = freq < 250 ? 20 : freq < 2500 ? 21 : 22;
        out[band] = Math.max(out[band]!, mag);
      }
    }
    out[23] = Math.sqrt(energy / n);
    if (this.last > t) {
      this.onset = -1;
      this.baseline = 0;
    }
    const bass = out[20]!,
      gap = t - this.onset;
    if (bass > Math.max(0.045, this.baseline * 1.5) && gap > 0.22) {
      if (this.onset >= 0 && gap <= 1.5) this.period = gap;
      this.onset = t;
    }
    this.baseline += 0.12 * (bass - this.baseline);
    if (this.onset >= 0) {
      out[24] = Math.max(0, 1 - (t - this.onset) * 7);
      out[25] = ((t - this.onset) / this.period) % 1;
    }
    this.last = t;
  }
}
export function waveReader(buffer: ArrayBuffer) {
  const v = new DataView(buffer);
  const bad = (): never => {
    throw Error('请选择 PCM16 单声道或双声道 WAV');
  };
  if (v.byteLength < 44 || v.getUint32(0) !== 0x52494646 || v.getUint32(8) !== 0x57415645) bad();
  let channels = 0,
    rate = 0;
  for (let pos = 12; pos + 8 <= v.byteLength;) {
    const kind = v.getUint32(pos),
      size = v.getUint32(pos + 4, true);
    pos += 8;
    if (pos + size > v.byteLength) bad();
    if (kind === 0x666d7420) {
      if (size < 16 || v.getUint16(pos, true) !== 1 || v.getUint16(pos + 14, true) !== 16) bad();
      channels = v.getUint16(pos + 2, true);
      rate = v.getUint32(pos + 4, true);
      if (![1, 2].includes(channels) || rate < 8000 || rate > 192000) bad();
    }
    if (kind === 0x64617461 && channels) {
      const count = size / (2 * channels),
        start = pos;
      if (!Number.isInteger(count) || !count) bad();
      return {
        rate,
        read(t: number, w: Float32Array) {
          for (let i = 0; i < w.length; i++) {
            const at = start + ((Math.floor(t * rate) + i) % count) * 2 * channels;
            w[i] = (v.getInt16(at, true) + (channels === 2 ? v.getInt16(at + 2, true) : 0)) / (channels * 32768);
          }
        },
      };
    }
    pos += size + (size % 2);
  }
  return bad();
}
export type SignalSource = { rate: number; read(t: number, w: Float32Array): void; stop?(): void };
export class AudioInput {
  private wave = new Float32Array(1024);
  private fft = new Spectrum();
  constructor(readonly source: SignalSource) {}
  frame(t: number, out: Float32Array) {
    this.source.read(t, this.wave);
    this.fft.analyze(this.wave, this.source.rate, t, out);
    return this.fft.bins;
  }
}
