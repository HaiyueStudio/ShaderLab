import type { VersionFiles } from '../../shared/dist/application/project-archive.js';
import type { KeyboardState } from '../../web/src/keyboardTexture.js';
import type { GyroVector } from '../../shared/dist/domain/gyroscope.js';
import type { Transform } from '../../web/src/meshTools.js';
export type NativeFrame = { t: number; mouse: number[]; gyro: GyroVector; gesture: GyroVector; keyboard: Uint8Array };
export type Take = { name: string; frames: NativeFrame[] };
export const defaults = (): Transform => ({ x: 1, y: 1, u: 0, v: 0, angle: 0, wire: false });
export class PointerState {
  private points = new Map<number, [number, number]>();
  private start = 0;
  private angle = 0;
  pressure = 0;
  gesture: GyroVector = [1, 0, 0];
  update(action: string, id: number, x: number, y: number) {
    if (action === 'down' || (action === 'move' && this.points.has(id))) this.points.set(id, [x, y]);
    else this.points.delete(id);
    const [a, b] = this.points.values();
    if (!a) this.pressure = 0;
    if (!a || !b) {
      this.start = 0;
      this.gesture = [1, 0, this.pressure];
      return;
    }
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      d = Math.hypot(dx, dy),
      theta = Math.atan2(dy, dx);
    if (!this.start) {
      this.start = Math.max(d, 1);
      this.angle = theta;
    }
    const t = theta - this.angle;
    this.gesture = [d / this.start, Math.atan2(Math.sin(t), Math.cos(t)), this.pressure];
  }
  clear() {
    this.points.clear();
    this.start = this.pressure = 0;
    this.gesture = [1, 0, 0];
  }
}
const stride = 144;
export function pack(takes: Take[]) {
  const total = takes.reduce((n, t) => n + t.frames.length, 0);
  if (takes.length > 12 || takes.some((t) => t.frames.length > 18000)) throw Error('录制最多 12 条，每条最多 18000 帧');
  const buffer = new ArrayBuffer(total * stride);
  let pos = 0;
  for (const t of takes)
    for (const f of t.frames) {
      new Float64Array(buffer, pos, 1)[0] = f.t;
      new Float32Array(buffer, pos + 8, 10).set([...f.mouse, ...f.gyro, ...f.gesture]);
      new Uint8Array(buffer, pos + 48, 96).set(f.keyboard);
      pos += stride;
    }
  return buffer;
}
export function validateTrack(items: { name: string; count: number }[], buffer: ArrayBuffer) {
  if (
    !Array.isArray(items) ||
    items.length > 12 ||
    items.some((t) => typeof t.name !== 'string' || !Number.isInteger(t.count) || t.count < 0 || t.count > 18000) ||
    buffer.byteLength !== items.reduce((n, t) => n + t.count * stride, 0)
  )
    throw Error('录制附件损坏');
  const times = new Float64Array(buffer);
  const values = new Float32Array(buffer);
  let pos = 0;
  for (const item of items) {
    let last = -1;
    for (let i = 0; i < item.count; i++, pos += stride) {
      const t = times[pos / 8]!;
      if (!Number.isFinite(t) || t < 0 || t < last) throw Error('录制数据无效');
      last = t;
      for (let j = 2; j < 12; j++)
        if (!Number.isFinite(values[pos / 4 + j])) throw Error('录制数据无效');
    }
  }
}
export function unpack(items: { name: string; count: number }[], buffer: ArrayBuffer) {
  validateTrack(items, buffer);
  let pos = 0;
  return items.map((item) => {
    const frames = Array.from({ length: item.count }, (): NativeFrame => {
      const t = new Float64Array(buffer, pos, 1)[0],
        v = new Float32Array(buffer, pos + 8, 10),
        keyboard = new Uint8Array(buffer, pos + 48, 96);
      pos += stride;
      return {
        t,
        mouse: Array.from(v.subarray(0, 4)),
        gyro: [v[4], v[5], v[6]],
        gesture: [v[7], v[8], v[9]],
        keyboard,
      };
    });
    return { name: item.name, frames };
  });
}
export class NativeStudio {
  base: string | null = null;
  recoveredDraft?: string;
  private appended = false;
  private packed?: { data: ArrayBuffer; frames: NativeFrame[][]; sizes: number[] };
  private packedTrack() {
    if (!this.takes.length) {
      this.packed = undefined;
      return undefined;
    }
    const prev = this.packed;
    if (
      prev &&
      prev.frames.length === this.takes.length &&
      this.takes.every((take, i) => take.frames === prev.frames[i] && take.frames.length === prev.sizes[i])
    )
      return prev.data;
    return this.cacheTrack(pack(this.takes));
  }
  private cacheTrack(data: ArrayBuffer) {
    this.packed = { data, frames: this.takes.map((t) => t.frames), sizes: this.takes.map((t) => t.frames.length) };
    return data;
  }
  persistenceSnapshot() {
    const files = this.snapshot();
    this.appended = false;
    return files;
  }
  readonly pointer = new PointerState();
  camera = { radius: 3.6, theta: 0.45, phi: 1.25 };
  uv = defaults();
  model?: ArrayBuffer;
  sky?: ArrayBuffer;
  intensity = 1;
  takes: Take[] = [];
  index = 0;
  recording = false;
  replay = false;
  frozen?: NativeFrame;
  simulator?: GyroVector;
  cursor = -1;
  last?: NativeFrame;
  remote?: { mouse: number[]; gyro: GyroVector };
  revision = 0;
  changed() {
    this.revision++;
    this.notify();
  }
  constructor(
    readonly id: string,
    private readonly notify: () => void,
    private readonly invalidate: () => void = notify,
  ) {}
  get track() {
    return this.takes[this.index]?.frames ?? [];
  }
  snapshot(): VersionFiles {
    const saved = {
      camera: { ...this.camera },
      uv: { ...this.uv },
      intensity: this.intensity,
      index: this.index,
      takes: this.takes.map((t) => ({ name: t.name, count: t.frames.length })),
    };
    return { saved, model: this.model, sky: this.sky, track: this.packedTrack() };
  }
  restore(files: VersionFiles, part: 'all' | 'scene' | 'material' | 'input' = 'all') {
    if (!files.saved) {
      if (part === 'all' || part === 'scene') {
        this.camera = { radius: 3.6, theta: 0.45, phi: 1.25 };
        this.model = this.sky = undefined;
        this.intensity = 1;
      }
      if (part === 'all' || part === 'input') {
        this.stop();
        this.takes = [];
        this.packed = undefined;
        this.index = 0;
      }
      if (part === 'all' || part === 'material') this.uv = defaults();
      return;
    }
    const saved = files.saved as {
      camera: { radius: number; theta: number; phi: number };
      uv: Transform;
      index: number;
      takes: { name: string; count: number }[];
      intensity: number;
    };
    const takes =
      part === 'all' || part === 'input'
        ? unpack(saved.takes ?? [], (files.track as ArrayBuffer) ?? new ArrayBuffer(0))
        : undefined;
    if (part === 'all' || part === 'scene') {
      this.camera = { ...saved.camera };
      this.model = files.model as ArrayBuffer | undefined;
      this.sky = files.sky as ArrayBuffer | undefined;
      this.intensity = saved.intensity ?? 1;
    }
    if (part === 'all' || part === 'material') this.uv = { ...defaults(), ...saved.uv };
    if (takes) {
      this.stop();
      this.index = takes[saved.index] ? saved.index : 0;
      this.takes = takes;
      this.packed = undefined;
      if (takes.length && files.track instanceof ArrayBuffer) this.cacheTrack(files.track);
    }
  }
  stop() {
    this.recording = this.replay = this.appended = false;
    this.cursor = -1;
    this.keyVersion = -1;
    this.frozen = undefined;
  }
  capture(name: string) {
    if (this.takes.length >= 12) throw Error('请先删除不再需要的录制');
    this.stop();
    this.index = this.takes.length;
    this.takes.push({ name, frames: [] });
    this.recording = true;
    this.changed();
  }
  private keyVersion = -1;
  sample(t: number, mouse: number[], gyro: GyroVector, keyboard: KeyboardState, offscreen: boolean): NativeFrame {
    const frames = this.track;
    if (this.frozen) {
      keyboard.restore(this.frozen.keyboard, [], 0, 0);
      return this.frozen;
    }
    if (this.replay && frames.length) {
      if (this.cursor >= frames.length || (this.cursor >= 0 && frames[this.cursor].t > t)) this.cursor = -1;
      const prev = this.cursor;
      while (this.cursor + 1 < frames.length && frames[this.cursor + 1].t <= t) this.cursor++;
      const f = frames[Math.max(0, this.cursor)];
      if (prev !== this.cursor || this.cursor < 0)
        keyboard.restore(f.keyboard, frames, Math.max(0, prev + 1), this.cursor);
      return (this.last = f);
    }
    const f: NativeFrame = {
      t,
      mouse: this.remote?.mouse ?? mouse,
      gyro: this.remote?.gyro ?? this.simulator ?? gyro,
      gesture: [this.pointer.gesture[0], this.pointer.gesture[1], this.pointer.pressure],
      keyboard:
        this.last && !this.recording && !this.replay && this.keyVersion === keyboard.version
          ? this.last.keyboard
          : keyboard.snapshot(),
    };
    this.keyVersion = keyboard.version;
    if (this.recording && !offscreen) {
      if (frames.length >= 18000 || t < (frames.at(-1)?.t ?? 0)) {
        this.recording = false;
        this.changed();
      } else {
        frames.push(f);
        this.revision++;
        if (!this.appended) {
          this.appended = true;
          this.invalidate();
        }
        if (frames.length % 900 === 0) this.notify();
      }
    }
    return (this.last = f);
  }
}
