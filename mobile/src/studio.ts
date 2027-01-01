import {sceneView,type SceneView} from '../../web/src/sceneStyle.js';
import type { VersionFiles } from '../../shared/dist/application/project-archive.js';
import type { KeyboardState } from '../../web/src/keyboardTexture.js';
import type { GyroVector } from '../../shared/dist/domain/gyroscope.js';
import type { Transform } from '../../web/src/meshTools.js';
import { pack, unpack, type NativeFrame, type Take } from '../../web/src/portablePack.js';
export { pack, unpack, validateTrack, type NativeFrame, type Take } from '../../web/src/portablePack.js';
export const defaults = (): Transform => ({ x: 1, y: 1, u: 0, v: 0, angle: 0, wire: false });
export class PointerState {
  private points = new Map<number, [number, number]>();
  center(){
    if(this.points.size!==2)return;
    const [a,b]=this.points.values();return [(a[0]+b[0])/2,(a[1]+b[1])/2] as const;
  }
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
  write(out: Float32Array, w: number, h: number) {
    let n = 0;
    for (const [x, y] of this.points.values()) {
      if (n === 4) break;
      out[12 + n * 2] = x / Math.max(1, w);
      out[13 + n * 2] = 1 - y / Math.max(1, h);
      n++;
    }
    out[11] = n;
  }
  clear() {
    this.points.clear();
    this.start = this.pressure = 0;
    this.gesture = [1, 0, 0];
  }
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
  view=sceneView();
  useModel=true;
  model?: ArrayBuffer;
  replaceModel(bytes:ArrayBuffer){
    this.model=bytes;
    this.useModel=true;
    this.view={...this.view,options:{...this.view.options,clip:-1,detail:0,part:-1,material:-1}};
  }
  sky?: ArrayBuffer;
  intensity = 1;
  takes: Take[] = [];
  index = 0;
  readonly pendingHits=new Set<Promise<void>>();
  hitError?:string;
  async flushHits(){await Promise.all(this.pendingHits);if(this.hitError)throw Error(this.hitError)}
  recording = false;
  hitRecorded(){this.packed=undefined;this.revision++}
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
      view:sceneView(this.view),useModel:this.useModel,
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
        this.view=sceneView();this.useModel=true;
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
      view?:SceneView;useModel?:boolean;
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
      this.view=sceneView(saved.view,!!files.sky);
      this.camera = { ...saved.camera };
      this.useModel=saved.useModel!==false;
      this.model = files.model as ArrayBuffer | undefined;
      this.sky = files.sky as ArrayBuffer | undefined;
      this.intensity = saved.intensity ?? 1;
    }
    if (part === 'all' || part === 'material') {
      this.uv = { ...defaults(), ...saved.uv };
      if(part==='material'){const {options,maps,output}=sceneView(saved.view,!!files.sky);Object.assign(this.view,{options,maps,output})}
    }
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
    delete this.hitError;
    this.index = this.takes.length;
    this.takes.push({ name, frames: [] });
    this.recording = true;
    this.changed();
  }
  private keyVersion = -1;
  sample(
    t: number,
    mouse: number[],
    gyro: GyroVector,
    keyboard: KeyboardState,
    offscreen: boolean,
    signals?: Float32Array,
    hit?:NativeFrame['hit'],
  ): NativeFrame {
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
      signals: signals?.slice(),
      hit,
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
