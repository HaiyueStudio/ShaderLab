import { VERTEX } from './shaders.js';
import type { ShaderPass } from './model.js';

export function channelSamplers(device: GPUDevice, pass: ShaderPass) {
  return (
    pass.sampling?.flatMap((s, i) =>
      s
        ? [
            {
              binding: 5 + i,
              resource: device.createSampler({
                magFilter: s.filter,
                minFilter: s.filter,
                mipmapFilter: s.filter,
                addressModeU: s.wrap,
                addressModeV: s.wrap,
                lodMinClamp: s.lod,
                lodMaxClamp: 12,
              }),
            },
          ]
        : [],
    ) ?? []
  );
}

export function sampledCode(code: string, pass: ShaderPass) {
  if (!pass.sampling?.some(Boolean)) return code;
  let header = '';
  pass.sampling.forEach((cfg, index) => {
    if (!cfg) return;
    const sampler = 'hy_sampler_' + index;
    header += '@group(2) @binding(' + (5 + index) + ') var ' + sampler + ': sampler; ';
    code = code.replace(new RegExp('(iChannel' + index + '\\s*,\\s*)iSampler\\b', 'g'), '$1' + sampler);
  });
  return header + code;
}

/** Generate each level from the preceding level, including each cubemap face. */
export function mipGenerator(device: GPUDevice) {
  const module = device.createShaderModule({
    code:
      VERTEX +
      `
 @group(0) @binding(0) var tex:texture_2d<f32>;
 @group(0) @binding(1) var samp:sampler;
 @fragment fn down(@builtin(position) p:vec4f)->@location(0) vec4f{
   let size=max(textureDimensions(tex)/2u,vec2u(1));
   return textureSampleLevel(tex,samp,p.xy/vec2f(size),0.);
 }`,
  });
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'hy_vertex' },
    fragment: { module, entryPoint: 'down', targets: [{ format: 'rgba8unorm' }] },
  });
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  return (texture: GPUTexture, layer: number) => {
    const encoder = device.createCommandEncoder();
    const view = (mip: number) =>
      texture.createView({
        dimension: '2d',
        baseArrayLayer: layer,
        arrayLayerCount: 1,
        baseMipLevel: mip,
        mipLevelCount: 1,
      });
    for (let level = 1; level < texture.mipLevelCount; level++) {
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: view(level - 1) },
          { binding: 1, resource: sampler },
        ],
      });
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: view(level), loadOp: 'clear', storeOp: 'store' }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
    }
    device.queue.submit([encoder.finish()]);
  };
}
