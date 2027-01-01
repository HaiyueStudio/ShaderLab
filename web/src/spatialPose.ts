import type { Geometry3D, HaiyueEngine } from '@haiyue/engine';
import { ComputeKernel } from '@haiyue/engine/compute';

// Read the same joint palette and morph weights as Render3D. Update only the
// mutable fields in the interleaved buffer shared by every spatial pass.
const code = `
@group(0) @binding(0) var<storage,read> src:array<f32>;
@group(0) @binding(1) var<storage,read> deltas:array<f32>;
@group(0) @binding(2) var<storage,read> bones:array<mat4x4f>;
@group(0) @binding(3) var<storage,read> morph:array<f32>;
@group(0) @binding(4) var<storage,read_write> dst:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3u){
 let v=id.x;let count=arrayLength(&src)/14u;if(v>=count){return;}
 let a=v*14u;
 var p=vec3f(src[a],src[a+1],src[a+2]);
 var n=vec3f(src[a+3],src[a+4],src[a+5]);
 for(var j=0u;j<arrayLength(&morph);j++){
   let w=morph[j];if(w==0.){continue;}
   let b=(j*count+v)*6u;
   p+=vec3f(deltas[b],deltas[b+1],deltas[b+2])*w;
   n+=vec3f(deltas[b+3],deltas[b+4],deltas[b+5])*w;
 }
 var m=mat4x4f();
 for(var k=0u;k<4u;k++){m+=bones[u32(src[a+6+k])]*src[a+10+k];}
 let pos=(m*vec4f(p,1.)).xyz;
 let norm=normalize((m*vec4f(n,0.)).xyz);
 let t=v*23u;
 for(var i=0u;i<3u;i++){dst[t+i]=pos[i];dst[t+3+i]=norm[i];dst[t+20+i]=pos[i];}
}`;
export function spatialPose(engine: HaiyueEngine, g: Geometry3D, dst: GPUBuffer) {
  const skin = g.skinning!;
  const kernel = new ComputeKernel(engine, {
    label: 'ShaderLab spatial skin and morph',
    code,
    entryPoint: 'main',
    bindGroupLayoutEntries: Array.from({ length: 5 }, (_, binding) => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type: binding === 4 ? 'storage' : 'read-only-storage' },
    })),
  });
  const count = g.vertexCount,
    src = new Float32Array(count * 14),
    deltas = new Float32Array(Math.max(1, count * 6 * g.morphTargets.length));
  for (let v = 0; v < count; v++) {
    for (let i = 0; i < 3; i++) {
      src[v * 14 + i] = g.positions[v * 3 + i]!;
      src[v * 14 + 3 + i] = g.normals?.[v * 3 + i] ?? 0;
    }
    for (let i = 0; i < 4; i++) {
      src[v * 14 + 6 + i] = skin.joints[v * 4 + i]!;
      src[v * 14 + 10 + i] = skin.weights[v * 4 + i]!;
    }
  }
  g.morphTargets.forEach((target, k) => {
    for (let i = 0; i < count * 3; i++) {
      const j = k * count * 6 + Math.floor(i / 3) * 6 + (i % 3);
      deltas[j] = target.positions?.[i] ?? 0;
      deltas[j + 3] = target.normals?.[i] ?? 0;
    }
  });
  const buffers = [src, deltas, skin.jointMatrices, g.morphWeights.length ? g.morphWeights : new Float32Array(1)].map(
    (data) => {
      const b = engine.device.createBuffer({
        size: data.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      engine.device.queue.writeBuffer(b, 0, data as Float32Array<ArrayBuffer>);
      return b;
    },
  );
  const group = kernel.createBindGroup([...buffers, dst].map((buffer, binding) => ({ binding, resource: { buffer } })));
  let version = -1,
    morphVersion = -1;
  return {
    update(encoder: GPUCommandEncoder) {
      if (version === skin.version && morphVersion === g.morphVersion) return;
      version = skin.version;
      morphVersion = g.morphVersion;
      const queue = engine.device.queue;
      queue.writeBuffer(buffers[2]!, 0, skin.jointMatrices as Float32Array<ArrayBuffer>);
      if (g.morphWeights.length) queue.writeBuffer(buffers[3]!, 0, g.morphWeights as Float32Array<ArrayBuffer>);
      kernel.dispatch(encoder, group, Math.ceil(count / 64));
    },
    destroy() {
      for (const b of buffers) b.destroy();
    },
  };
}
