import {
  parseAnimation,
  createAnimationShaderParseOptions,
  type AnimationShaderEffectComponent,
} from '@haiyue/animation-spec';
import { AnimationShaderEffect } from './vendorHyaEffect.js';
import { PRESENT } from './shaders.js';

// Only accepts bytes just built by the export dialog.
export async function previewHya(
  canvas: HTMLCanvasElement,
  device: GPUDevice,
  bytes: Uint8Array,
  signal: AbortSignal,
  readGyro: () => readonly [number, number, number],
  cover: HTMLCanvasElement,
  difference: (percent: number) => void,
  cadence?: (fps: number) => void,
  compare?: (t: number, mouse: number[], gyro: readonly [number, number, number]) => void,
  manual = false,
) {
  const doc = parseAnimation(bytes.slice().buffer, createAnimationShaderParseOptions());
  let motion = readGyro();
  const effect = new AnimationShaderEffect(
    doc.nodes[0]!.components![0] as AnimationShaderEffectComponent,
    doc.resources.filter((r) => r.type === 'image'),
    { device, signal, readGyro: () => motion },
  );
  try {
    await effect.ready;
    if (signal.aborted) return;
    const ctx = canvas.getContext('webgpu')!,
      format = navigator.gpu.getPreferredCanvasFormat();
    canvas.width = effect.width;
    canvas.height = effect.height;
    ctx.configure({ device, format, alphaMode: 'premultiplied' });
    const module = device.createShaderModule({
      code: PRESENT.replace('return color;', 'return vec4f(color.rgb*color.a,color.a);'),
    });
    const pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'hy_vertex' },
      fragment: { module, entryPoint: 'hy_present', targets: [{ format }] },
    });
    const sampler = device.createSampler(),
      buffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, new Float32Array([canvas.width, canvas.height, 0, 0]));
    const start = performance.now();
    let frame = 0;
    signal.addEventListener(
      'abort',
      () => {
        cancelAnimationFrame(frame);
        buffer.destroy();
        ctx.unconfigure();
      },
      { once: true },
    );
    let mouse = [0, 0, 0, 0];
    let downX = 0,
      downY = 0;
    const pointer = (e: PointerEvent) => {
      const x = (e.offsetX / canvas.clientWidth) * canvas.width,
        y = (1 - e.offsetY / canvas.clientHeight) * canvas.height;
      if (e.type === 'pointerdown') {
        canvas.setPointerCapture(e.pointerId);
        downX = Math.max(x, 0.001);
        downY = y;
      }
      if (e.type === 'pointerup' || e.type === 'pointercancel') {
        downX = -Math.abs(downX);
        downY = -Math.abs(downY);
      }
      mouse = [x / canvas.width, y / canvas.height, downX / canvas.width, downY / canvas.height];
      effect.setMouse(x, y, downX, downY);
    };
    for (const event of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const)
      canvas.addEventListener(event, pointer, { signal });
    const sample = document.createElement('canvas');
    sample.width = sample.height = 64;
    const probe = sample.getContext('2d', { willReadFrequently: true })!;
    const groups = new WeakMap<GPUTexture, GPUBindGroup>();
    let first: Uint8ClampedArray | undefined,
      previousTime = 0,
      checked = false;
    let sampleTime = performance.now(),
      samples = 0;
    const tick = (forced?: number) => {
      const now = performance.now();
      if (++samples && now - sampleTime >= 800) {
        cadence?.((samples * 1000) / (now - sampleTime));
        sampleTime = now;
        samples = 0;
      }
      if (signal.aborted) return;
      const t = forced ?? (first ? (performance.now() - start) / 1000 : 0);
      const checkEnd = !checked && doc.endBehavior === 'loop' && t >= doc.duration;
      const at = checkEnd ? Math.max(previousTime, doc.duration - 1 / (doc.frameRate ?? 60)) : t;
      previousTime = at;
      const clock =
        doc.endBehavior === 'loop' ? at % doc.duration : doc.endBehavior === 'hold' ? Math.min(t, doc.duration) : t;
      motion = readGyro();
      effect.apply(clock);
      const texture = effect.texture!;
      const group =
        groups.get(texture) ??
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: texture.createView() },
            { binding: 1, resource: sampler },
            { binding: 2, resource: { buffer } },
          ],
        });
      groups.set(texture, group);
      const encoder = device.createCommandEncoder(),
        pass = encoder.beginRenderPass({
          colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }],
        });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
      compare?.(clock, mouse, motion);
      if (!first) {
        cover.width = canvas.width;
        cover.height = canvas.height;
        cover.getContext('2d')!.drawImage(canvas, 0, 0);
        probe.drawImage(cover, 0, 0, 64, 64);
        first = probe.getImageData(0, 0, 64, 64).data;
      } else if (checkEnd) {
        probe.clearRect(0, 0, 64, 64);
        probe.drawImage(canvas, 0, 0, 64, 64);
        const end = probe.getImageData(0, 0, 64, 64).data;
        let error = 0;
        for (let i = 0; i < end.length; i++) error += Math.abs(end[i]! - first[i]!);
        difference((100 * error) / (255 * end.length));
        checked = true;
      }
      if (!manual && (doc.endBehavior !== 'hold' || t < doc.duration)) frame = requestAnimationFrame(() => tick());
    };
    if (manual)
      return (time: number, values: number[]) => {
        mouse = values;
        effect.setMouse(
          mouse[0]! * canvas.width,
          mouse[1]! * canvas.height,
          mouse[2]! * canvas.width,
          mouse[3]! * canvas.height,
        );
        tick(time);
      };
    tick();
  } catch (error) {
    effect.destroy();
    if (!signal.aborted) throw error;
  }
}
