import { ShaderRuntime } from './runtime.js';
import type { ShaderProject } from './model.js';

// A single, lazy device per open lesson. Serialize prepare/readback/disposal, skipping stale requests.
export class TutorialPlayer {
  readonly canvas = document.createElement('canvas');
  readonly before = document.createElement('canvas');
  private runtime: ShaderRuntime | undefined;
  private queue = Promise.resolve();
  private revision = 0;
  private disposed = false;
  private visible = true;
  private playing = false;
  private ready = false;
  private needsPresentation = false;
  private presentationFrame = 0;
  private key = '';
  private observer: IntersectionObserver;
  constructor(
    private original: () => ShaderProject,
    private status: (message: string, error?: unknown) => void,
  ) {
    const { canvas, before } = this;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '实时效果，点击画面使用鼠标或键盘');
    canvas.width = before.width = 640;
    canvas.height = before.height = 360;
    canvas.className = 'lesson-live';
    before.className = 'lesson-before';
    before.hidden = true;
    this.observer = new IntersectionObserver(([entry]) => {
      this.visible = !!entry?.isIntersecting;
      this.sync();
    });
    this.observer.observe(canvas);
    document.addEventListener('visibilitychange', this.sync);
  }
  private sync = () => {
    if (!this.ready || this.disposed) return;
    const visible = this.visible && !document.hidden;
    const active = visible && this.playing;
    cancelAnimationFrame(this.presentationFrame);
    this.runtime!.setPlaying(active);
    this.runtime!.setVisible(active || (visible && this.needsPresentation));
    // step() writes the offscreen texture. Give the engine one frame to present it even when paused.
    if (active) this.needsPresentation = false;
    if (visible && this.needsPresentation) {
      this.presentationFrame = requestAnimationFrame(() => {
        this.needsPresentation = false;
        if (!this.disposed && !this.playing) this.runtime!.setVisible(false);
      });
    }
  };
  play(active: boolean) {
    this.playing = active;
    this.sync();
  }
  render(project: ShaderProject, key = '') {
    if (this.disposed) return;
    const revision = ++this.revision;
    const stale = () => revision !== this.revision || this.disposed;
    if (this.ready && key && key === this.key) {
      if (project.parameters) this.runtime!.setParameters(project.parameters);
      if (!this.playing) {
        this.runtime!.step();
        this.needsPresentation = true;
        this.sync();
      }
      this.status('');
      return;
    }
    this.status('准备预览…');
    this.queue = this.queue
      .then(async () => {
        if (stale()) return;
        if (!navigator.gpu) throw Error('此浏览器无法使用 WebGPU，可继续查看封面、公式和代码。');
        if (!this.runtime) {
          const runtime = new ShaderRuntime(this.canvas, 'manual');
          try {
            await runtime.initialize();
          } catch (error) {
            await runtime.dispose().catch(() => {});
            throw error;
          }
          runtime.setVisible(false);
          // Engine initialization resizes the presentation canvas to CSS pixels.
          runtime.setExportSize({ width: this.before.width, height: this.before.height });
          runtime.onError = (message) => {
            if (!this.disposed) this.status(message, new Error(message));
          };
          this.runtime = runtime;
        }
        const runtime = this.runtime;
        if (stale()) return;
        if (!this.ready) {
          runtime.commit(await runtime.prepare(this.original()));
          runtime.step();
          const image = await runtime.readImage();
          this.before
            .getContext('2d')!
            .putImageData(new ImageData(new Uint8ClampedArray(image.pixels), image.width, image.height), 0, 0);
          this.ready = true;
          this.key = 'original';
          this.canvas.classList.add('ready');
        }
        if (stale()) return;
        if (!key || this.key !== key) {
          const prepared = await runtime.prepare(project);
          if (stale()) {
            runtime.releasePrepared(prepared);
            return;
          }
          runtime.commit(prepared);
          runtime.step();
          this.key = key;
        }
        this.needsPresentation = true;
        this.sync();
        this.status('');
      })
      .catch((error) => {
        if (!stale()) this.status(error instanceof Error ? error.message : String(error), error);
      });
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.presentationFrame);
    this.observer.disconnect();
    document.removeEventListener('visibilitychange', this.sync);
    this.runtime?.setVisible(false);
    void this.queue.then(() => this.runtime?.dispose()).catch((error) => console.warn(error));
  }
}
