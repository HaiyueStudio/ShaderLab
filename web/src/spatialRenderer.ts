import { spatialTargetSpec, type SpatialMode } from './spatialShader.js';
import type { Geometry3D, Camera3D, SphericalTransform3D } from '@haiyue/engine';
import { sceneHit } from './scenePointer.js';
import { generateNormals } from './glb.js';

type Surface = { width: number; height: number; view: GPUTextureView };
type Lens = Pick<Camera3D, 'near' | 'far' | 'fov'>;
const post = `
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 return vec4f(f32((i<<1u)&2u)*2.-1.,1.-f32(i&2u)*2.,0.,1.);
}
@group(0) @binding(0) var base:texture_2d<f32>;
@group(0) @binding(1) var linearFilter:sampler;
@group(0) @binding(2) var blur:texture_2d<f32>;
@fragment fn extract(@builtin(position) p:vec4f)->@location(0) vec4f{
 let size=vec2f(textureDimensions(base));
 let uv=p.xy/ceil(size*.25);
 var color=vec3f(0.);
 for(var j=-5;j<=5;j++){
 let s=textureSampleLevel(base,linearFilter,uv+vec2f(f32(j)*3.5,0.)/size,0.).rgb;
 color+=max(vec3f(0.),s-.52)*(6.-abs(f32(j)))/36.;
 }
 return vec4f(color,1.);
}
@fragment fn combine(@builtin(position) p:vec4f)->@location(0) vec4f{
 let size=vec2f(textureDimensions(base));
 let uv=p.xy/size;
 let raw=textureSampleLevel(base,linearFilter,uv,0.);
 var glow=vec3f(0.);
 for(var j=-5;j<=5;j++){
 glow+=textureSampleLevel(blur,linearFilter,uv+vec2f(0.,f32(j)*3.5)/size,0.).rgb*(6.-abs(f32(j)))/36.;
 }
 let color=raw.rgb+glow*1.45;
 return vec4f(color,max(raw.a,clamp(max(max(glow.r,glow.g),glow.b)*2.,0.,1.)));
}
`;
export function spatialPipeline(
  module: GPUShaderModule,
): Pick<GPURenderPipelineDescriptor, 'vertex' | 'depthStencil' | 'primitive'> {
  return {
    vertex: {
      module,
      entryPoint: 'hy_vertex',
      buffers: [
        {
          arrayStride: 32,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x3' },
            { shaderLocation: 2, offset: 24, format: 'float32x2' },
          ],
        },
      ],
    },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    primitive: { topology: 'triangle-list', cullMode: 'back' },
  };
}
function attachment(view: GPUTextureView): GPURenderPassColorAttachment {
  return { view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] };
}
// A single spatial Image pass per runtime. All resources belong to this device;
// intermediate targets are recreated only when the output size or format changes.
export class SpatialRenderer {
  readonly layout: GPUBindGroupLayout;
  private uniform: GPUBuffer;
  private group: GPUBindGroup;
  private data = new Float32Array(32);
  private vertices?: GPUBuffer;
  private indices?: GPUBuffer;
  private mesh?: Geometry3D;

  private cursor: [number, number] | undefined;
  private tap: [number, number] | undefined;
  private moved = false;
  private targets?: ReturnType<SpatialRenderer['allocate']>;
  private post = new Map<string, GPURenderPipeline>();
  private sampler: GPUSampler;
  constructor(private device: GPUDevice) {
    this.layout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform', minBindingSize: 128 },
        },
      ],
    });
    this.uniform = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.group = device.createBindGroup({
      layout: this.layout,
      entries: [{ binding: 0, resource: { buffer: this.uniform } }],
    });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }
  pointer(point?: [number, number]) {
    this.tap = undefined;
    this.cursor = point;
    this.moved = true;
  }
  // A short touch commits its press on release. Keep the corresponding
  // surface location until a frame actually encodes that press.
  endTouch(keepPress: boolean) {
    this.tap = keepPress ? this.cursor : undefined;
    this.cursor = undefined;
    this.moved = true;
  }
  leave() {
    this.cursor = undefined;
    this.moved = true;
  }
  pick(camera: SphericalTransform3D, lens: Lens, geometry: Geometry3D, aspect: number) {
    const point = this.tap ?? this.cursor;
    return point ? (sceneHit(geometry, camera, lens, aspect, ...point) ?? null) : null;
  }
  changed(camera: SphericalTransform3D, lens: Lens, geometry: Geometry3D) {
    const m = camera.localMatrix;
    if (this.mesh !== geometry || this.moved || Math.abs(this.data[17]! - 1 / Math.tan(lens.fov / 2)) > 1e-5)
      return true;
    for (let i = 0; i < 16; i++) if (this.data[i] !== Math.fround(m[i]!)) return true;
    return false;
  }
  private buffer(data: Float32Array | Uint32Array, usage: number) {
    const b = this.device.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(b, 0, data as Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>);
    return b;
  }
  private upload(g: Geometry3D) {
    const p = g.positions,
      idx = g.indices,
      uv = g.textureCoordinates.get(g.textureCoordinateLayout[0] ?? 0);
    if (!idx || !uv) throw Error('空间着色需要带 UV 的三角网格');
    const n = g.normals ?? generateNormals(p, idx);
    const data = new Float32Array((p.length / 3) * 8);
    for (let j = 0; j < p.length / 3; j++) {
      for (let a = 0; a < 3; a++) {
        data[j * 8 + a] = p[j * 3 + a]!;
        data[j * 8 + a + 3] = n[j * 3 + a]!;
      }
      data[j * 8 + 6] = uv[2 * j]!;
      data[j * 8 + 7] = uv[2 * j + 1]!;
    }
    this.vertices?.destroy();
    this.indices?.destroy();
    this.vertices = this.buffer(data, GPUBufferUsage.VERTEX);
    this.indices = this.buffer(new Uint32Array(idx), GPUBufferUsage.INDEX);
    this.mesh = g;
  }
  private filter(format: GPUTextureFormat, extract: boolean) {
    const key = extract ? 'rgba16float' : format;
    // Separate the reduction and composition pipelines even for float readbacks.
    const cacheKey = (extract ? 'extract:' : 'combine:') + key;
    let pipeline = this.post.get(cacheKey);
    if (!pipeline) {
      const module = this.device.createShaderModule({ code: post });
      pipeline = this.device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: extract ? 'extract' : 'combine', targets: [{ format: key }] },
      });
      this.post.set(cacheKey, pipeline);
    }
    return pipeline;
  }
  private allocate(width: number, height: number, bloom: boolean, format: GPUTextureFormat) {
    const textures: GPUTexture[] = [];
    const { smallWidth, smallHeight } = spatialTargetSpec(width, height, bloom ? 'volume' : 'surface');
    const view = (format: GPUTextureFormat, w = width, h = height) => {
      const t = this.device.createTexture({
        size: [w, h],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | (format === 'depth24plus' ? 0 : GPUTextureUsage.TEXTURE_BINDING),
      });
      textures.push(t);
      return t.createView();
    };
    const destroy = () => textures.forEach((t) => t.destroy());
    const depth = view('depth24plus');
    if (!bloom) return { width, height, depth, bloom, format, destroy };
    const image = view('rgba16float'),
      quarter = view('rgba16float', smallWidth, smallHeight);
    const setup = (extract: boolean) => {
      const pipeline = this.filter(format, extract);
      const group = this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: image },
          { binding: 1, resource: this.sampler },
          ...(extract ? [] : [{ binding: 2, resource: quarter }]),
        ],
      });
      return (encoder: GPUCommandEncoder, out: GPUTextureView) => {
        const pass = encoder.beginRenderPass({ colorAttachments: [attachment(out)] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.draw(3);
        pass.end();
      };
    };
    const reduce = setup(true),
      compose = setup(false);
    return {
      width,
      height,
      depth,
      bloom,
      format,
      destroy,
      image,
      finish: (encoder: GPUCommandEncoder, out: GPUTextureView) => {
        reduce(encoder, quarter);
        compose(encoder, out);
      },
    };
  }
  draw(
    encoder: GPUCommandEncoder,
    target: Surface,
    format: GPUTextureFormat,
    mode: SpatialMode,
    geometry: Geometry3D,
    camera: SphericalTransform3D,
    lens: Lens,
    box: boolean,
    steps: number,
    hit: ReturnType<typeof sceneHit> | null,
    render: (pass: GPURenderPassEncoder, group: GPUBindGroup) => void,
    profile: Partial<GPURenderPassDescriptor> = {},
  ) {
    const { width, height } = target,
      aspect = width / height,
      bloom = mode === 'volume';
    this.moved = false;
    if (geometry !== this.mesh) this.upload(geometry);
    const u = this.data,
      scale = 1 / Math.tan(lens.fov / 2);
    u.set(camera.localMatrix);
    u.set([scale / aspect, scale, lens.near, lens.far / (lens.far - lens.near)], 16);
    u.fill(0, 20);
    if (hit) {
      u.set(hit.point, 20);
      u[23] = 1;
      u.set(hit.normal, 24);
      u.set(hit.uv, 28);
    }
    u[30] = steps;
    u[31] = box ? 1 : 0;
    this.device.queue.writeBuffer(this.uniform, 0, u);
    if (
      this.targets?.width !== width ||
      this.targets?.height !== height ||
      this.targets?.bloom !== bloom ||
      this.targets?.format !== format
    ) {
      this.targets?.destroy();
      this.targets = this.allocate(width, height, bloom, format);
    }
    const t = this.targets;
    const pass = encoder.beginRenderPass({
      ...profile,
      colorAttachments: [attachment(t.image ?? target.view)],
      depthStencilAttachment: { view: t.depth, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    pass.setVertexBuffer(0, this.vertices!);
    pass.setIndexBuffer(this.indices!, 'uint32');
    render(pass, this.group);
    pass.end();
    t.finish?.(encoder, target.view);
    if (this.tap) {
      this.tap = undefined;
      this.moved = true;
    }
  }
  releaseMesh() {
    this.indices?.destroy();
    this.vertices?.destroy();
    this.targets?.destroy();
    delete this.mesh;
    delete this.indices;
    delete this.vertices;
    delete this.targets;
  }
  dispose() {
    this.uniform.destroy();
    this.releaseMesh();
    this.post.clear();
  }
}
