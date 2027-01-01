import { spatialTargetBytes } from '../../web/src/spatialShader.js';
import { targetSpec } from '../../shared/dist/domain/bufferSpec.js';
import type { ShaderProject } from './project';

export const modes = ['自动', '省电', '均衡', '高质量', '自定义'] as const;
export type Quality = { mode: (typeof modes)[number]; fps: number; scale: number };
export function quality(raw: string): Quality {
  const fallback: Quality = { mode: '自动', fps: 60, scale: 1 };
  try {
    const q = JSON.parse(raw);
    return modes.includes(q.mode) && [15, 24, 30, 60, 90, 120].includes(q.fps) && [0.25, 0.5, 0.75, 1].includes(q.scale)
      ? q
      : fallback;
  } catch {
    return fallback;
  }
}
export function estimate(p: ShaderProject, w: number, h: number, cap: 'rgba16float' | 'rgba32float',msaa=false,effects?:{ssr:number;layers:number}) {
  const factor = Math.min(p.preview.scale, 1280 / Math.max(w, h), Math.sqrt(786432 / Math.max(1, w * h)));
  const width = Math.max(1, Math.floor(w * factor)),
    height = Math.max(1, Math.floor(h * factor));
  return p.passes.reduce(
    (a, v) => a + (v.enabled ? 2 * targetSpec(v, width, height, cap).bytes : 0),
    spatialTargetBytes(p.passes,width,height,{msaa,rear:true,ssr:!!effects?.ssr,layers:effects?.layers??0}),
  );
}
// Time-based hysteresis avoids repeatedly reallocating feedback textures on short stalls.
export class PreviewPolicy {
  preserveFeedback = false;
  scale = 1;
  fps = 60;
  reason = '';
  private slow = 0;
  private fast = 0;
  private auto = 1;
  private elapsed = 0;
  private lag = 0;
  private pressureUntil = 0;
  pressure(now: number) {
    this.pressureUntil = now + 30000;
    this.auto = 0.5;
  }
  update(q: Quality, actual: number, heat: number, low: boolean, now: number) {
    let fps = q.mode === '自定义' ? q.fps : q.mode === '省电' ? 30 : 60;
    this.reason = '';
    if (low || heat >= 2 || now < this.pressureUntil) {
      this.reason = heat >= 2 ? '设备温度高' : now < this.pressureUntil ? '内存压力' : '低电量模式';
      fps = Math.min(fps, heat >= 3 ? 15 : 30);
    }
    if (q.mode === '自动' && !this.reason && actual > 0) {
      this.slow = actual < fps * 0.7 ? this.slow + 1 : 0;
      this.fast = actual >= fps * 0.93 ? this.fast + 1 : 0;
      if (this.slow >= 3) {
        this.auto = Math.max(0.25, this.auto - 0.25);
        this.slow = this.fast = 0;
      }
      if (this.fast >= 12) {
        this.auto = Math.min(1, this.auto + 0.25);
        this.slow = this.fast = 0;
      }
    } else this.fast = this.slow = 0;
    const scale =
      q.mode === '自动'
        ? this.auto
        : q.mode === '省电'
          ? 0.5
          : q.mode === '均衡'
            ? 0.75
            : q.mode === '高质量'
              ? 1
              : q.scale;
    this.scale = Math.min(scale, heat >= 3 ? 0.25 : this.reason ? 0.5 : 1);
    this.preserveFeedback = q.mode === '自动' && !this.reason;
    this.fps = fps;
  }
  reset() {
    this.elapsed = this.lag = this.slow = this.fast = 0;
  }
  // Skip shader passes, never skip presentation or distort the simulation clock.
  tick(dt: number, force: boolean) {
    const period = 1 / this.fps;
    this.elapsed += dt;
    this.lag += dt;
    if (!force && this.lag + 1e-6 < period) return;
    const delta = this.elapsed;
    this.elapsed = 0;
    this.lag = force ? 0 : Math.max(0, this.lag - period) % period;
    return delta;
  }
}
