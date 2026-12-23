import {
  parseAnimation,
  createAnimationShaderParseOptions,
  type AnimationShaderEffectComponent,
} from '@haiyue/animation-spec';
import { AnimationShaderEffect } from './vendorHyaEffect.js';
import { PRESENT } from './shaders.js';

// Only accepts bytes just built by the export dialog.
export async function previewHya(canvas: HTMLCanvasElement, device: GPUDevice, bytes: Uint8Array, signal: AbortSignal) {
  const doc = parseAnimation(bytes.slice().buffer, createAnimationShaderParseOptions());
  const effect = new AnimationShaderEffect(
    doc.nodes[0]!.components![0] as AnimationShaderEffectComponent,
    doc.resources.filter((r) => r.type === 'image'),
    { device, signal },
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
      effect.setMouse(x, y, downX, downY);
    };
    for (const event of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const)
      canvas.addEventListener(event, pointer, { signal });
    const tick = () => {
      if (signal.aborted) return;
      const t = (performance.now() - start) / 1000;
      effect.apply(
        doc.endBehavior === 'loop' ? t % doc.duration : doc.endBehavior === 'hold' ? Math.min(t, doc.duration) : t,
      );
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: effect.texture!.createView() },
          { binding: 1, resource: sampler },
          { binding: 2, resource: { buffer } },
        ],
      });
      const encoder = device.createCommandEncoder(),
        pass = encoder.beginRenderPass({
          colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }],
        });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
      if (doc.endBehavior !== 'hold' || t < doc.duration) frame = requestAnimationFrame(tick);
    };
    tick();
  } catch (error) {
    effect.destroy();
    if (!signal.aborted) throw error;
  }
}
