import { SpatialPick } from './spatialPick.js';
import { spatialPose } from './spatialPose.js';
import { SurfaceParticles } from './surfaceParticles.js';
import type { HaiyueEngine } from '@haiyue/engine';
import { guidePipeline, guideLines } from './spatialGuides.js';
import { attributes, identity, worldBounds } from './meshInfo.js';
import { options, type Options } from './sceneStyle.js';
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
struct HyTone {pad:array<vec4f,13>,hi:vec4f,pad2:array<vec4f,2>,glow:vec4f}
@group(0) @binding(3) var<uniform> tone:HyTone;
@group(0) @binding(0) var base:texture_2d<f32>;
@group(0) @binding(1) var linearFilter:sampler;
@group(0) @binding(2) var blur:texture_2d<f32>;
@fragment fn extract(@builtin(position) p:vec4f)->@location(0) vec4f{
 let size=vec2f(textureDimensions(base));
 let uv=p.xy/ceil(size*.25);
 var color=vec3f(0.);
 for(var j=-5;j<=5;j++){
 let s=textureSampleLevel(base,linearFilter,uv+vec2f(f32(j)*tone.glow.z,0.)/size,0.).rgb;
 color+=max(vec3f(0.),s-tone.glow.y)*(6.-abs(f32(j)))/36.;
 }
 return vec4f(color,1.);
}
@fragment fn combine(@builtin(position) p:vec4f)->@location(0) vec4f{
 let size=vec2f(textureDimensions(base));
 let uv=p.xy/size;
 let raw=textureSampleLevel(base,linearFilter,uv,0.);
 var glow=vec3f(0.);
 for(var j=-5;j<=5;j++){
 glow+=textureSampleLevel(blur,linearFilter,uv+vec2f(0.,f32(j)*tone.glow.z)/size,0.).rgb*(6.-abs(f32(j)))/36.;
 }
 var color=max((raw.rgb+glow*tone.glow.x)*tone.glow.w,vec3f(0.));
 if(tone.hi.w==1.){color=clamp((color*(2.51*color+.03))/(color*(2.43*color+.59)+.14),vec3f(0.),vec3f(1.));}
 if(tone.hi.w==2.){color=color/(1.+color);}
 return vec4f(color,max(raw.a,clamp(max(max(glow.r,glow.g),glow.b)*tone.glow.x*1.38,0.,1.)));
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
          arrayStride: 92,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x3' },
            { shaderLocation: 2, offset: 24, format: 'float32x2' },
            { shaderLocation: 3, offset: 32, format: 'float32x4' },
            { shaderLocation: 4, offset: 48, format: 'float32x4' },
            { shaderLocation: 5, offset: 64, format: 'float32x4' },
            { shaderLocation: 6, offset: 80, format: 'float32x3' },
          ],
        },
      ],
    },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    primitive: { topology: 'triangle-list', cullMode: 'back' },
  };
}
// Reuse layouts and linked modules across scene-only pipeline changes.
const variants = new WeakMap<
  GPURenderPipeline,
  { descriptor: GPURenderPipelineDescriptor; cache: Map<string, GPURenderPipeline> }
>();
export async function compileRenderPipeline(device: GPUDevice, descriptor: GPURenderPipelineDescriptor) {
  const result = await device.createRenderPipelineAsync(descriptor);
  if (descriptor.depthStencil) variants.set(result, { descriptor, cache: new Map() });
  return result;
}
function auxiliary(
  device: GPUDevice,
  base: GPURenderPipeline,
  kind: 'pick' | 'peel' | 'linear' | 'emit',
  face: number,
) {
  const item = variants.get(base);
  if (!item) throw Error('缺少场景管线');
  const key = kind + face;
  const cached = item.cache.get(key);
  if (cached) return cached;
  const d = item.descriptor;
  const desc: GPURenderPipelineDescriptor = {
    ...d,
    primitive: { ...d.primitive, cullMode: face === 1 ? 'front' : face === 2 ? 'none' : 'back' },
    multisample: { count: 1 },
    depthStencil: {
      format: kind === 'linear' ? 'depth24plus' : 'depth32float',
      depthWriteEnabled: true,
      depthCompare: 'less',
    },
    fragment: {
      module: d.fragment!.module,
      entryPoint: 'hy_' + kind,
      targets:
        kind === 'emit'
          ? [{ format: 'rgba32float' }]
          : kind === 'linear'
            ? [{ format: 'rgba16float' }]
            : kind === 'pick'
              ? [{ format: 'rgba32float' }, { format: 'rgba32float' }]
              : [],
    },
  };
  if (kind === 'emit') {
    desc.primitive = { topology: 'point-list' };
    delete desc.depthStencil;
  }
  const pipeline = device.createRenderPipeline(desc);
  item.cache.set(key, pipeline);
  return pipeline;
}
function variant(device: GPUDevice, base: GPURenderPipeline, count: number, style: Options, rear = false) {
  if (!rear && count === 1 && !style.face && !style.blend && style.inspect !== 5) return base;
  const item = variants.get(base);
  if (!item) throw Error('缺少场景管线');
  const key = rear ? 'rear' : [count, style.face, style.blend, style.inspect === 5].join('/');
  const cached = item.cache.get(key);
  if (cached) return cached;
  const d = item.descriptor;
  const desc: GPURenderPipelineDescriptor = {
    ...d,
    multisample: { count: rear ? 1 : count },
    primitive: {
      ...d.primitive,
      cullMode: rear ? 'front' : style.face === 1 ? 'front' : style.face === 2 ? 'none' : 'back',
    },
  };
  if (!rear && style.inspect === 5) desc.primitive = { topology: 'line-list' };
  if (rear) {
    delete desc.fragment;
    desc.depthStencil = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' };
  } else if (style.blend && d.fragment) {
    const blend: GPUBlendState = {
      color: {
        srcFactor: style.blend === 3 ? 'one' : 'src-alpha',
        dstFactor: style.blend === 2 ? 'one' : 'one-minus-src-alpha',
      },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
    desc.fragment = { ...d.fragment, targets: Array.from(d.fragment.targets, (t) => t && { ...t, blend }) };
  }
  const pipeline = device.createRenderPipeline(desc);
  item.cache.set(key, pipeline);
  return pipeline;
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
  private dummy: GPUTexture;
  private emptyCube: GPUTexture;
  private sky: GPUTexture | undefined;
  private fallbackColor: GPUTextureView;
  private bindings(depth: GPUTextureView, layers?: GPUTextureView, screen?: GPUTextureView, front?: GPUTextureView) {
    return this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniform } },
        { binding: 1, resource: depth },
        { binding: 2, resource: (this.sky ?? this.emptyCube).createView({ dimension: 'cube' }) },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: layers ?? this.dummy.createView({ dimension: '2d-array' }) },
        { binding: 5, resource: screen ?? this.fallbackColor },
        { binding: 6, resource: front ?? this.dummy.createView() },
      ],
    });
  }
  private edges?: GPUBuffer;
  private bounds = new Float32Array(8);
  private data = new Float32Array(92);
  private vertices?: GPUBuffer;
  private indices?: GPUBuffer;
  private mesh?: Geometry3D;

  private cursor: [number, number] | undefined;
  private tap: [number, number] | undefined;
  private moved = false;
  private targets?: ReturnType<SpatialRenderer['allocate']>;
  private post = new Map<string, GPURenderPipeline>();
  private sampler: GPUSampler;
  private pose?: ReturnType<typeof spatialPose>;
  private particles?: SurfaceParticles;
  private dropParticles() {
    this.particles?.destroy();
    delete this.particles;
  }
  constructor(
    private device: GPUDevice,
    private engine: HaiyueEngine,
  ) {
    this.layout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform', minBindingSize: 368 },
        },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: 'cube' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        {
          binding: 4,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: 'depth', viewDimension: '2d-array' },
        },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
      ],
    });
    this.dummy = device.createTexture({ size: [1, 1], format: 'depth32float', usage: GPUTextureUsage.TEXTURE_BINDING });
    this.uniform = device.createBuffer({ size: 368, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.emptyCube = device.createTexture({
      size: [1, 1, 6],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    this.fallbackColor = this.emptyCube.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.group = this.bindings(this.dummy.createView());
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
  private picker?: SpatialPick;
  private query: [number, number] | undefined;
  get dynamicPick() {
    return !!this.pose || !!this.data[75];
  }
  lastPick(x: number, y: number) {
    return this.picker?.at(x, y);
  }
  pick(camera: SphericalTransform3D, lens: Lens, geometry: Geometry3D, aspect: number) {
    const point = this.tap ?? this.cursor;
    this.query = point;
    if (point && (geometry.skinning || this.data[75])) return this.lastPick(...point) ?? null;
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
  private guides?: { buffer: GPUBuffer; vertices: number; mode: number };
  private guidePipelines = new Map<string, ReturnType<typeof guidePipeline>>();
  private overlay(pass: GPURenderPassEncoder, mode: number, format: GPUTextureFormat, count: number) {
    if (mode < 8) return;
    if (this.guides?.mode !== mode) {
      this.guides?.buffer.destroy();
      const lines = guideLines(mode, this.mesh!, this.bounds);
      this.guides = { mode, vertices: lines.length / 6, buffer: this.buffer(lines, GPUBufferUsage.VERTEX) };
    }
    const key = format + '/' + count;
    let state = this.guidePipelines.get(key);
    if (!state) {
      state = guidePipeline(this.device, format, count, this.uniform);
      this.guidePipelines.set(key, state);
    }
    pass.setPipeline(state.pipeline);
    pass.setBindGroup(0, state.group);
    pass.setVertexBuffer(0, this.guides.buffer);
    pass.draw(this.guides.vertices);
  }
  private upload(g: Geometry3D) {
    const p = g.positions,
      idx = g.indices,
      uv = g.textureCoordinates.get(g.textureCoordinateLayout[0] ?? 0);
    if (!idx || !uv) throw Error('空间着色需要带 UV 的三角网格');
    const n = g.normals ?? generateNormals(p, idx);
    const data = new Float32Array((p.length / 3) * 23),
      info = attributes.get(g),
      extra = info?.extra;
    this.bounds.set([Infinity, Infinity, Infinity, 0, -Infinity, -Infinity, -Infinity, 0]);
    for (let i = 0; i < idx.length; i++)
      for (let a = 0; a < 3; a++) {
        const x = p[idx[i]! * 3 + a]!;
        this.bounds[a] = Math.min(this.bounds[a]!, x);
        this.bounds[a + 4] = Math.max(this.bounds[a + 4]!, x);
      }
    for (let j = 0; j < p.length / 3; j++) {
      const at = j * 23,
        k = j * 12;
      for (let a = 0; a < 3; a++) {
        data[at + a] = p[j * 3 + a]!;
        data[at + a + 3] = n[j * 3 + a]!;
        data[at + a + 20] = p[j * 3 + a]!;
      }
      data[at + 6] = uv[2 * j]!;
      data[at + 7] = uv[2 * j + 1]!;
      if (extra) {
        for (let a = 0; a < 12; a++) data[at + 8 + a] = extra[k + a]!;
      } else {
        data.fill(1, at + 8, at + 12);
        data[at + 15] = 1;
        data[at + 16] = uv[2 * j]!;
        data[at + 17] = uv[2 * j + 1]!;
      }
      if (!data[at + 12] && !data[at + 13] && !data[at + 14]) {
        const x = n[j * 3]!,
          y = n[j * 3 + 1]!,
          z = n[j * 3 + 2]!;
        data[at + 12] = Math.abs(y) > 0.99 ? 1 : z;
        data[at + 14] = Math.abs(y) > 0.99 ? 0 : -x;
      }
    }
    this.guides?.buffer.destroy();
    delete this.guides;
    this.edges?.destroy();
    delete this.edges;
    this.vertices?.destroy();
    this.indices?.destroy();
    this.dropParticles();
    this.vertices = this.buffer(data, GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE);
    this.indices = this.buffer(new Uint32Array(idx), GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE);
    this.picker?.destroy();
    delete this.picker;
    this.pose?.destroy();
    delete this.pose;
    if (g.skinning) this.pose = spatialPose(this.engine, g, this.vertices, data);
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
  private allocate(
    width: number,
    height: number,
    bloom: boolean,
    format: GPUTextureFormat,
    count: number,
    rear: boolean,
    layerCount: number,
    ssr: boolean,
  ) {
    const textures: GPUTexture[] = [];
    const { smallWidth, smallHeight } = spatialTargetSpec(width, height, bloom ? 'volume' : 'surface');
    const view = (format: GPUTextureFormat, w = width, h = height, sampleCount = 1) => {
      const t = this.device.createTexture({
        size: [w, h],
        sampleCount,
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      textures.push(t);
      return t.createView();
    };
    const destroy = () => textures.forEach((t) => t.destroy());
    const depth = view('depth24plus', width, height, count);
    const msaa = count > 1 ? view(bloom ? 'rgba16float' : format, width, height, count) : undefined;
    const slices: GPUTextureView[] = [];
    let layers: GPUTextureView | undefined;
    if (layerCount) {
      const array = this.device.createTexture({
        size: [width, height, layerCount * 2],
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      textures.push(array);
      layers = array.createView({ dimension: '2d-array' });
      for (let i = 0; i < layerCount * 2; i++)
        slices.push(array.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }));
    }
    const back = slices[1] ?? (rear ? view('depth32float') : undefined);
    const screen = ssr ? view('rgba16float') : undefined;
    const front = ssr ? view('depth24plus') : undefined;
    const pre = this.bindings(back ?? this.dummy.createView(), layers);
    const group = ssr ? this.bindings(back ?? this.dummy.createView(), layers, screen, front) : pre;
    const peel = slices.map((depth, i) => ({ depth, group: i ? this.bindings(slices[i - 1]!) : this.group }));
    const shared = {
      width,
      height,
      depth,
      bloom,
      format,
      destroy,
      count,
      msaa,
      back,
      group,
      pre,
      screen,
      front,
      peel,
      layerCount,
    };
    if (!bloom) return { ...shared, image: undefined, finish: undefined };
    const image = view('rgba16float'),
      quarter = view('rgba16float', smallWidth, smallHeight);
    const setup = (extract: boolean) => {
      const pipeline = this.filter(format, extract);
      const group = this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: image },
          { binding: 1, resource: this.sampler },
          { binding: 3, resource: { buffer: this.uniform } },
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
      ...shared,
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
    pipeline: GPURenderPipeline,
    settings: Options | undefined,
    msaa: boolean,
    frame: {
      capture?: import('./spatialPick.js').RecordedPick | undefined;
      sky: GPUTexture | undefined;
      env: number;
      audio: number;
      direction: readonly number[] | Float32Array;
      color: string;
      power: number;
      time: number;
      custom: boolean;
      code: string;
    },
    render: (
      pass: GPURenderPassEncoder,
      group: GPUBindGroup,
      active: GPURenderPipeline,
      indexCount: number,
      firstInstance?: number,
    ) => void,
    profile: Partial<GPURenderPassDescriptor> = {},
  ) {
    const { width, height } = target,
      aspect = width / height,
      bloom = mode === 'volume';
    const style = settings ?? options();
    const count = msaa && (bloom || format !== 'rgba32float') ? 4 : 1;
    this.moved = false;
    if (geometry !== this.mesh) this.upload(geometry);
    this.pose?.update(encoder);
    const u = this.data,
      scale = 1 / Math.tan(lens.fov / 2);
    u.set(camera.localMatrix);
    u.set([scale / aspect, scale, lens.near, lens.far / (lens.far - lens.near)], 16);
    const previous = u.slice(20, 24),
      dt = frame.time - this.lastTime;
    this.lastTime = frame.time;
    u.fill(0, 20);
    if (hit) {
      u.set(hit.point, 20);
      u[23] = 1;
      u.set(hit.normal, 24);
      u.set(hit.uv, 28);
    }
    const displaced = /\bfn\s+mainVertex\s*\(/.test(frame.code);
    const matrix = attributes.get(geometry)?.matrix;
    const custom = !!this.pose || !!matrix || frame.custom || displaced;
    const layerCount = bloom && !style.inspect && style.layers ? 2 ** style.layers : 0;
    const ssr = style.ssr > 0 && !style.inspect && width > 1;
    const rear =
      !!layerCount ||
      (bloom && custom) ||
      style.shadow > 0 ||
      frame.code.includes('iSceneDepth') ||
      frame.code.includes('iBackDepth');
    u[30] = [steps, 20, 40, 72][style.quality] ?? steps;
    u[31] = custom ? 2 : box ? 1 : 0;
    u.set(matrix ?? identity, 32);
    u.set(worldBounds(this.bounds, matrix), 48);
    u[51] = style.inspect;
    u[55] = style.tone;
    if (hit) {
      if (previous[3] && dt > 0 && dt < 0.25) {
        u.set(previous, 56);
        u[59] = 1 / dt;
      } else u.set(hit.point, 56);
    }
    u.set(frame.direction, 60);
    u[63] = frame.power;
    u.set(
      [
        style.bloom,
        style.threshold,
        style.spread,
        style.exposure,
        style.reflection,
        style.refraction,
        style.fresnel,
        style.shadow,
      ],
      64,
    );
    u.set(
      [1, 3, 5].map((i) => parseInt(frame.color.slice(i, i + 2), 16) / 255),
      72,
    );
    u[75] = displaced ? 1 : 0;
    const query = displaced || this.pose ? this.query : undefined;
    this.query = undefined;
    if (query) {
      u.set([2 * query[0] - 1, 2 * query[1] - 1, width, height], 76);
      u[82] = 1;
    } else if ((displaced || this.pose) && hit !== undefined) {
      // A replay has a recorded hit in the CPU fields, without a GPU query.
      u[82] = 2;
    }
    u[80] = ssr ? style.ssr : 0;
    u[81] = layerCount;
    const vertexCount = geometry.positions.length / 3;
    u[83] = Math.ceil(vertexCount / 1024);
    u[27] = frame.sky ? frame.env : -1;
    if (this.sky !== frame.sky) {
      this.sky = frame.sky;
      this.group = this.bindings(this.dummy.createView());
      this.targets?.destroy();
      delete this.targets;
    }
    this.device.queue.writeBuffer(this.uniform, 0, u);
    if (
      this.targets?.width !== width ||
      this.targets?.height !== height ||
      this.targets?.bloom !== bloom ||
      !!this.targets?.back !== rear ||
      this.targets?.count !== count ||
      this.targets?.layerCount !== layerCount ||
      !!this.targets?.screen !== ssr ||
      this.targets?.format !== format
    ) {
      this.targets?.destroy();
      this.targets = this.allocate(width, height, bloom, format, count, rear, layerCount, ssr);
    }
    const t = this.targets;
    const idx = geometry.indices!;
    if (query) {
      this.picker ??= new SpatialPick(this.device);
      this.picker.draw(
        encoder,
        this.uniform,
        query,
        (pass) => {
          pass.setVertexBuffer(0, this.vertices!);
          pass.setIndexBuffer(this.indices!, 'uint32');
          render(pass, this.group, auxiliary(this.device, pipeline, 'pick', style.face), idx.length, 1);
        },
        frame.capture,
      );
    }
    if (style.particles && !style.inspect) {
      if (this.particles && !!this.particles.positions !== displaced) this.dropParticles();
      this.particles ??= new SurfaceParticles(
        this.engine,
        this.uniform,
        this.vertices!,
        this.indices!,
        displaced ? u[83]! : 0,
      );
      if (this.particles.positions) {
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ view: this.particles.positions, loadOp: 'clear', storeOp: 'store' }],
        });
        pass.setVertexBuffer(0, this.vertices!);
        render(pass, this.group, auxiliary(this.device, pipeline, 'emit', 0), vertexCount, 2);
        pass.end();
      }
      this.particles.update(encoder, frame.time, style.particles, frame.audio, style.particleSize);
    } else this.dropParticles();
    if (t.peel.length) {
      for (const [i, slice] of t.peel.entries()) {
        const pass = encoder.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: {
            view: slice.depth,
            depthClearValue: 1,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        });
        pass.setVertexBuffer(0, this.vertices!);
        pass.setIndexBuffer(this.indices!, 'uint32');
        render(pass, slice.group, auxiliary(this.device, pipeline, 'peel', i % 2), idx.length);
        pass.end();
      }
    } else if (t.back) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: { view: t.back, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
      });
      pass.setVertexBuffer(0, this.vertices!);
      pass.setIndexBuffer(this.indices!, 'uint32');
      render(pass, this.group, variant(this.device, pipeline, 1, style, true), idx.length);
      pass.end();
    }
    if (t.screen && t.front) {
      const pre = encoder.beginRenderPass({
        colorAttachments: [attachment(t.screen)],
        depthStencilAttachment: { view: t.front, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
      });
      pre.setVertexBuffer(0, this.vertices!);
      pre.setIndexBuffer(this.indices!, 'uint32');
      render(pre, t.pre, auxiliary(this.device, pipeline, 'linear', style.face), idx.length);
      pre.end();
    }
    const lines = style.inspect === 5;
    if (lines && !this.edges) {
      const edges = new Uint32Array(idx.length * 2);
      for (let i = 0; i < idx.length; i += 3)
        edges.set([idx[i]!, idx[i + 1]!, idx[i + 1]!, idx[i + 2]!, idx[i + 2]!, idx[i]!], i * 2);
      this.edges = this.buffer(edges, GPUBufferUsage.INDEX);
    }
    const pass = encoder.beginRenderPass({
      ...profile,
      colorAttachments: [
        t.msaa
          ? { ...attachment(t.msaa), storeOp: 'discard', resolveTarget: t.image ?? target.view }
          : attachment(t.image ?? target.view),
      ],
      depthStencilAttachment: { view: t.depth, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    pass.setVertexBuffer(0, this.vertices!);
    pass.setIndexBuffer(lines ? this.edges! : this.indices!, 'uint32');
    if (style.inspect || style.particles !== 3)
      render(pass, t.group, variant(this.device, pipeline, count, style), idx.length * (lines ? 2 : 1));
    if (!style.inspect) this.particles?.render(pass, bloom ? 'rgba16float' : format, count);
    this.overlay(pass, style.inspect, bloom ? 'rgba16float' : format, count);
    pass.end();
    t.finish?.(encoder, target.view);
    if (this.tap) {
      this.tap = undefined;
      this.moved = true;
    }
  }
  private lastTime = -1;
  releaseMesh() {
    this.picker?.destroy();
    delete this.picker;
    this.query = undefined;
    this.pose?.destroy();
    delete this.pose;
    this.dropParticles();
    this.guides?.buffer.destroy();
    delete this.guides;
    this.edges?.destroy();
    delete this.edges;
    this.indices?.destroy();
    this.vertices?.destroy();
    this.targets?.destroy();
    delete this.mesh;
    delete this.indices;
    delete this.vertices;
    delete this.targets;
  }
  dispose() {
    this.emptyCube.destroy();
    this.dummy.destroy();
    this.uniform.destroy();
    this.releaseMesh();
    this.post.clear();
  }
}
