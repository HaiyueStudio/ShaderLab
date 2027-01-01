import type { WebGyroscope } from './gyroscope.js';
import type { KeyboardState } from './keyboardTexture.js';
import type { GyroVector } from '../../shared/dist/domain/gyroscope.js';

export type Sample = {
  hit?: import('./scenePointer.js').Hit | null | undefined;
  gesture?: GyroVector;
  t: number;
  mouse: number[];
  gyro: GyroVector;
  acc: GyroVector;
  rotation: GyroVector;
  keys: number[];
};
export class StudioInput {
  sim = false;
  mouse = [0.5, 0.5, 0, 0];
  spin: [number, number, number] = [0, 0, 0];
  gain = 1;
  gesture: GyroVector=[1,0,0];
  keys = new Set<number>();
  track: (Sample & { keyboard: Uint8Array })[] = [];
  readonly pendingHits=new Set<Promise<void>>();
  hitError?:string;
  async flushHits(){await Promise.all(this.pendingHits);if(this.hitError)throw Error(this.hitError)}
  recording = false;
  replay = false;
  private cursor = 0;
  private previous = new Set<number>();
  private replayIndex = -1;
  last?: Sample;
  frozen?:Sample|undefined;
  reset() {
    this.cursor = 0;
    this.replayIndex = -1;
    this.previous.clear();
  }
  motion(sensor: WebGyroscope): GyroVector {
    if (this.replay && this.track.length) return this.track[this.cursor]?.gyro ?? [0, 0, 0];
    const raw = this.sim ? this.spin : sensor.read();
    return [raw[0] * this.gain, raw[1] * this.gain, raw[2] * this.gain];
  }
  read(time: number, mouse: number[], sensor: WebGyroscope, keyboard: KeyboardState, hit?: Sample['hit']) {
    if(this.frozen)return this.last=this.frozen;
    let sample: Sample;
    if (this.replay && this.track.length) {
      if (this.track[this.cursor]!.t > time) this.cursor = 0;
      while (this.cursor + 1 < this.track.length && this.track[this.cursor + 1]!.t <= time) this.cursor++;
      // Merge intervening presses once on forward skips. Seeking restores just the target.
      if (this.replayIndex !== this.cursor) {
        const frame = this.track[this.cursor]!;
        const first = this.replayIndex < 0 ? this.cursor : this.replayIndex + 1;
        keyboard.restore(frame.keyboard, this.track, first, this.cursor);
        this.previous = new Set(frame.keys);
        this.replayIndex = this.cursor;
      }
      sample = this.track[this.cursor]!;
    } else {
      this.replayIndex = -1;
      sample = {
        t: time,gesture:this.gesture,hit,
        mouse: this.sim ? this.mouse : mouse,
        gyro: this.motion(sensor),
        acc: sensor.acceleration,
        rotation: this.sim?[...this.spin]:sensor.orientation,
        keys: this.sim ? [...this.keys] : [],
      };
    }
    if (!this.replay && (this.sim || this.previous.size)) {
      for (const key of this.previous) if (!sample.keys.includes(key)) keyboard.up(key);
      this.previous.clear();
      for (const key of sample.keys) {
        keyboard.down(key);
        this.previous.add(key);
      }
    }
    if (this.recording) {
      if (this.track.length >= 18000 || time < (this.track.at(-1)?.t ?? 0)) this.recording = false;
      else
        this.track.push({
          ...sample,
          mouse: [...sample.mouse],
          keys: keyboard.heldKeys(),
          keyboard: keyboard.snapshot(),
        });
    }
    this.last = sample;
    return sample;
  }
}

export class Spectrum {
  readonly files = new Set<File>();
  private context: AudioContext | undefined;
  private analyser: AnalyserNode | undefined;
  private source: AudioNode | undefined;
  private player: HTMLAudioElement | undefined;
  private url: string | undefined;
  private stream: MediaStream | undefined;
  private version = 0;
  private fft = new Uint8Array(512);
  private wave = new Uint8Array(512);
  readonly pixels = new Float32Array(512 * 3 * 4);
  get running() {
    return !!this.source;
  }
  async start(file?: File) {
    this.stop();
    const version = this.version;
    const context = (this.context = new AudioContext());
    try {
      const analyser = (this.analyser = context.createAnalyser());
      analyser.fftSize = 1024;
      await context.resume();
      if (version !== this.version) return;
      if (file) {
        this.files.add(file);
        this.url = URL.createObjectURL(file);
        const player = (this.player = new Audio(this.url));
        player.loop = true;
        this.source = context.createMediaElementSource(player);
        analyser.connect(context.destination);
        this.source.connect(analyser);
        await player.play();
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (version !== this.version) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.stream = stream;
        this.source = context.createMediaStreamSource(stream);
        this.source.connect(analyser);
      }
    } catch (e) {
      if (version === this.version) this.stop();
      throw e;
    }
  }
  update(sample: Sample) {
    const data = this.pixels;
    if (this.analyser && this.running) {
      this.analyser.getByteFrequencyData(this.fft);
      this.analyser.getByteTimeDomainData(this.wave);
      let bass = 0,
        mid = 0,
        high = 0;
      for (let i = 0; i < 512; i++) {
        const v = this.fft[i]! / 255;
        data[i * 4] = v;
        data[(512 + i) * 4] = (this.wave[i]! - 128) / 128;
        if (i < 6) bass += v;
        else if (i < 80) mid += v;
        else high += v;
      }
      data.set([bass / 6, mid / 74, high / 432], 4096);
    }
    data.set(sample.acc, 4100);
    data.set(sample.rotation, 4104);
    data.set(sample.gesture??[1,0,0],4108);
    return data;
  }
  stop() {
    this.version++;
    this.source?.disconnect();
    this.source = undefined;
    this.analyser?.disconnect();
    this.analyser = undefined;
    this.player?.pause();
    this.player = undefined;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = undefined;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
    void this.context?.close().catch(() => {});
    this.context = undefined;
    this.pixels.fill(0);
  }
}
