// Android SeekBar only reports integer positions. Keep the original units in the document.
export function sliderScale(min: number, max: number, step: number, mapping?: 'sqrt' | 'square') {
  const span = max - min;
  const ticks = Math.max(1, Math.min(1_000_000, Math.ceil(span / step - 1e-9)));
  const limit = mapping ? Math.min(1_000_000, Math.max(1000, ticks * 4)) : ticks;
  const curve = (x: number, inverse = false) =>
    !mapping ? x : (mapping === 'square') !== inverse ? x * x : Math.sqrt(x);
  return {
    limit,
    position(value: number) {
      const t = Math.min(1, Math.max(0, (value - min) / span));
      if (t === 1) return limit;
      return mapping || ticks === 1_000_000 ? Math.round(limit * curve(t, true)) : Math.round((value - min) / step);
    },
    value(position: number) {
      const tick = Math.round(position);
      if (tick <= 0) return min;
      if (tick >= limit) return max;
      const k = mapping || ticks === 1_000_000 ? Math.round((curve(tick / limit) * span) / step) : tick;
      return Math.max(min, Math.min(max, Number((min + k * step).toPrecision(12))));
    },
  };
}

// Keep only the most recent seek per screen refresh.
export class PendingSeek {
  private frame?: number;
  private seconds?: number;
  constructor(private readonly apply: (seconds: number) => void) {}
  request(seconds: number) {
    this.seconds = seconds;
    if (this.frame === undefined)
      this.frame = requestAnimationFrame(() => {
        this.frame = undefined;
        this.flush();
      });
  }
  flush() {
    const seconds = this.seconds;
    this.cancel();
    if (seconds !== undefined) this.apply(seconds);
  }
  cancel() {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.seconds = undefined;
  }
}
