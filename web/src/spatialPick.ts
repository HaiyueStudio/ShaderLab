import type { Hit } from './scenePointer.js';

export type RecordedPick = {
  frame: { hit?: Hit | null | undefined };
  owner: { pendingHits: Set<Promise<void>>; hitError?: string | undefined };
  changed?: () => void;
};

// Rasterize one pixel using the original vertex program. Copies stay on the GPU
// for this frame. A single asynchronous readback also feeds recording and UI.
export class SpatialPick {
  private point: GPUTexture;
  private normal: GPUTexture;
  private depth: GPUTexture;
  private spare: GPUBuffer | undefined;
  private serial = 0;
  private busy = false;
  private disposed = false;
  private result?: { x: number; y: number; hit: Hit | null };
  constructor(private readonly device: GPUDevice) {
    const color = () =>
      device.createTexture({
        size: [1, 1],
        format: 'rgba32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      });
    this.point = color();
    this.normal = color();
    this.depth = device.createTexture({
      size: [1, 1],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }
  at(x: number, y: number) {
    const r = this.result;
    return r && Math.abs(r.x - x) < 0.005 && Math.abs(r.y - y) < 0.005 ? r.hit : undefined;
  }
  draw(
    encoder: GPUCommandEncoder,
    uniform: GPUBuffer,
    [x, y]: [number, number],
    render: (pass: GPURenderPassEncoder) => void,
    capture?: RecordedPick,
  ) {
    const colors = [this.point, this.normal];
    const pass = encoder.beginRenderPass({
      colorAttachments: colors.map((t) => ({
        view: t.createView(),
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: [0, 0, 0, 0],
      })),
      depthStencilAttachment: {
        view: this.depth.createView(),
        depthLoadOp: 'clear',
        depthClearValue: 1,
        depthStoreOp: 'discard',
      },
    });
    render(pass);
    pass.end();
    // Capture the exact frame object, never a mutable track index. UI reads
    // may coalesce, recorded reads must survive mesh replacement.
    const buffer =
      capture || !this.busy
        ? (this.spare ??
          this.device.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }))
        : undefined;
    if (buffer) this.spare = undefined;
    for (const [i, texture] of colors.entries()) {
      encoder.copyTextureToBuffer({ texture }, { buffer: uniform, offset: 336 + i * 16 }, [1, 1]);
      if (buffer) encoder.copyTextureToBuffer({ texture }, { buffer, offset: i * 16 }, [1, 1]);
    }
    if (!buffer) return;
    const serial = ++this.serial;
    this.busy = true;
    const task = Promise.resolve().then(async () => {
      try {
        await buffer.mapAsync(GPUMapMode.READ);
        const a = new Float32Array(buffer.getMappedRange());
        const z = a[6]!,
          nx = a[4]!,
          ny = a[5]!;
        const hit: Hit | null = z
          ? {
              point: [a[0]!, a[1]!, a[2]!],
              normal: [nx, ny, Math.sign(z) * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))],
              uv: [a[3]!, a[7]!],
              part: Math.abs(z) - 1,
            }
          : null;
        if (!this.disposed && serial === this.serial) this.result = { x, y, hit };
        if (capture) {
          capture.frame.hit = hit;
          capture.changed?.();
        }
      } catch (e) {
        if (capture) capture.owner.hitError = '录制帧拾取失败 ' + String(e);
        if (serial === this.serial) delete this.result;
      } finally {
        if (serial === this.serial) this.busy = false;
        if (buffer.mapState === 'mapped') buffer.unmap();
        if (this.disposed || this.spare) buffer.destroy();
        else this.spare = buffer;
      }
    });
    if (capture) {
      delete capture.frame.hit;
      capture.owner.pendingHits.add(task);
      void task.finally(() => capture.owner.pendingHits.delete(task));
    }
  }
  destroy() {
    this.disposed = true;
    this.point.destroy();
    this.normal.destroy();
    this.depth.destroy();
    this.spare?.destroy();
  }
}
