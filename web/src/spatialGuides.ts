import type { Geometry3D } from '@haiyue/engine';
import { generateNormals } from './glb.js';

// Guides share the camera and depth attachment with the spatial Image pass.
// Keep geometry in world space so camera motion never regenerates these lines.
export function guideLines(mode: number, mesh: Geometry3D, b: Float32Array) {
  const out: number[] = [];
  const line = (p: number[], q: number[], color: number[]) => {
    out.push(...p, ...color, ...q, ...color);
  };
  const x = b[0]!,
    y = b[1]!,
    z = b[2]!,
    X = b[4]!,
    Y = b[5]!,
    Z = b[6]!;
  const size = Math.max(X - x, Y - y, Z - z, 0.001);
  if (mode === 8) {
    const unit = 10 ** Math.floor(Math.log10(size * 0.5)) * 0.2;
    const cx = Math.round(((X + x) * 0.5) / unit),
      cz = Math.round(((Z + z) * 0.5) / unit);
    const n = Math.ceil((size * 0.85) / unit);
    for (let i = -n; i <= n; i++) {
      const c = (v: number) => (v % 5 ? [0.11, 0.21, 0.32] : [0.27, 0.51, 0.65]);
      line([(cx + i) * unit, y, (cz - n) * unit], [(cx + i) * unit, y, (cz + n) * unit], c(cx + i));
      line([(cx - n) * unit, y, (cz + i) * unit], [(cx + n) * unit, y, (cz + i) * unit], c(cz + i));
    }
  } else if (mode === 9) {
    for (let i = 0; i < 3; i++) {
      const to = [0, 0, 0],
        color = [0.15, 0.15, 0.15];
      to[i] = size * 0.82;
      color[i] = 1;
      if (i === 2) color[1] = 0.55;
      line([0, 0, 0], to, color);
    }
  } else if (mode === 10) {
    const corner = (i: number) => [i & 1 ? X : x, i & 2 ? Y : y, i & 4 ? Z : z];
    for (let i = 0; i < 8; i++)
      for (const mask of [1, 2, 4]) if (!(i & mask)) line(corner(i), corner(i | mask), [1, 0.72, 0.22]);
  } else if (mode === 11) {
    const idx = mesh.indices!,
      p = mesh.positions,
      n = mesh.normals ?? generateNormals(p, idx);
    const visited = new Set<number>();
    for (let i = 0; i < idx.length; i += Math.ceil(idx.length / 1024)) {
      const at = idx[i]! * 3;
      if (visited.has(at)) continue;
      visited.add(at);
      const start = [p[at]!, p[at + 1]!, p[at + 2]!];
      line(
        start,
        start.map((v, j) => v + size * 0.035 * n[at + j]!),
        [0.25, 1, 0.84],
      );
    }
  }
  return new Float32Array(out);
}

const shader = `
struct Frame {camera:mat4x4f, projection:vec4f,hit:vec4f,normal:vec4f,pointer:vec4f,model:mat4x4f}
@group(0) @binding(0) var<uniform> frame:Frame;
struct V { @builtin(position) position:vec4f, @location(0) color:vec3f }
@vertex fn vs(@location(0) p:vec3f,@location(1) c:vec3f)->V{
 let m=frame.camera;
 let v=(frame.model*vec4f(p,1.)).xyz-m[3].xyz;
 let d=-dot(m[2].xyz,v);
 let f=frame.projection;
 return V(vec4f(dot(m[0].xyz,v)*f.x,dot(m[1].xyz,v)*f.y,(d-f.z)*f.w,d),c);
}
@fragment fn fs(v:V)->@location(0) vec4f{return vec4f(v.color,1.);}
`;
export function guidePipeline(device: GPUDevice, format: GPUTextureFormat, count: number, uniform: GPUBuffer) {
  const module = device.createShaderModule({ code: shader });
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [
        {
          arrayStride: 24,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x3' },
          ],
        },
      ],
    },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'line-list' },
    multisample: { count },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
  });
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniform } }],
  });
  return { pipeline, group };
}
