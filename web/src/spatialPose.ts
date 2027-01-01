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
 let v=id.x;let count=arrayLength(&src)/18u;if(v>=count){return;}
 let a=v*18u;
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
 let x=m[0].xyz;let y=m[1].xyz;let z=m[2].xyz;
 let co=mat3x3f(cross(y,z),cross(z,x),cross(x,y));
 let hand=select(1.,-1.,dot(x,co[0])<0.);
 let raw=co*n*hand;
 let safe=select(vec3f(0.,0.,1.),n,length(n)>1e-12);
 let norm=normalize(select(safe,raw,length(raw)>1e-12));
 let tt=(m*vec4f(src[a+14],src[a+15],src[a+16],0.)).xyz;
 let ortho=tt-dot(norm,tt)*norm;
 let basisAxis=select(vec3f(0.,1.,0.),vec3f(1.,0.,0.),abs(norm.y)>.95);
 let tang=normalize(select(cross(basisAxis,norm),ortho,length(ortho)>1e-9));
 let t=v*23u;
 for(var i=0u;i<3u;i++){dst[t+i]=pos[i];dst[t+3+i]=norm[i];dst[t+20+i]=pos[i];dst[t+12+i]=tang[i];}
 dst[t+15]=hand*src[a+17];
}`;
export function spatialPose(engine: HaiyueEngine, g: Geometry3D, dst: GPUBuffer, vertices: Float32Array) {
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
    src = new Float32Array(count * 18),
    deltas = new Float32Array(Math.max(1, count * 6 * g.morphTargets.length));
  for (let v = 0; v < count; v++) {
    const at = v * 18;
    for (let k = 0; k < 4; k++) src[at + 14 + k] = vertices[v * 23 + 12 + k]!;
    for (let i = 0; i < 3; i++) {
      src[at + i] = g.positions[v * 3 + i]!;
      src[at + 3 + i] = g.normals?.[v * 3 + i] ?? 0;
    }
    for (let i = 0; i < 4; i++) {
      src[at + 6 + i] = skin.joints[v * 4 + i]!;
      src[at + 10 + i] = skin.weights[v * 4 + i]!;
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
