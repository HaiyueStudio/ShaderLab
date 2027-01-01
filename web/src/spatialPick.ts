import type { Hit } from './scenePointer.js';

// Rasterize one pixel using the original vertex program. Copies stay on the GPU
// for this frame. A single asynchronous readback also feeds recording and UI.
export class SpatialPick {
  private point: GPUTexture;
  private normal: GPUTexture;
  private depth: GPUTexture;
  private staging: GPUBuffer;
  private busy = false;
  private disposed = false;
  private result?: { x: number; y: number; hit: Hit | null };
  constructor(device: GPUDevice) {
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
    this.staging = device.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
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
    for (const [i, texture] of colors.entries()) {
      encoder.copyTextureToBuffer({ texture }, { buffer: uniform, offset: 336 + i * 16 }, [1, 1]);
      if (!this.busy) encoder.copyTextureToBuffer({ texture }, { buffer: this.staging, offset: i * 16 }, [1, 1]);
    }
    if (this.busy) return;
    this.busy = true;
    // Both hosts submit the current command encoder synchronously.
    void Promise.resolve().then(async () => {
      try {
        if (this.disposed) return;
        await this.staging.mapAsync(GPUMapMode.READ);
        const a = new Float32Array(this.staging.getMappedRange());
        const z = a[6]!,
          nx = a[4]!,
          ny = a[5]!;
        this.result = {
          x,
          y,
          hit: z
            ? {
                point: [a[0]!, a[1]!, a[2]!],
                normal: [nx, ny, Math.sign(z) * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))],
                uv: [a[3]!, a[7]!],
                part: Math.abs(z) - 1,
              }
            : null,
        };
      } catch {
        delete this.result;
      } finally {
        if (!this.disposed) this.staging.unmap();
        this.busy = false;
      }
    });
  }
  destroy() {
    this.disposed = true;
    this.point.destroy();
    this.normal.destroy();
    this.depth.destroy();
    this.staging.destroy();
  }
}
