/* Vendored @haiyue/extensions 0.3.0 · animation/AnimationShaderEffect.ts
MIT License

Copyright (c) 2026 Haiyue Engine contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
import {
  validateAnimationShaderEffect, validateAnimationShaderValue,
  type AnimationShaderEffectComponent, type AnimationShaderParameter, type AnimationShaderPass,
  type AnimationShaderValue, type AnimationImageResource,
} from '@haiyue/animation-spec';

interface Texture {texture: GPUTexture; view: GPUTextureView; width: number; height: number}
interface Pass extends AnimationShaderPass {
  pipeline: GPURenderPipeline; uniform: GPUBuffer; group: GPUBindGroup;
  layout: GPUBindGroupLayout; targets: [Texture, Texture];
}
export interface AnimationShaderTexture {
  texture: GPUTexture; width: number; height: number; cube?: boolean; owned?: boolean;
}
export interface AnimationShaderEffectOptions {
  device: GPUDevice;
  /** Native hosts inject their image upload port. Returned textures use this device. */
  loadTexture?(device: GPUDevice, resources: readonly AnimationImageResource[], signal: AbortSignal): Promise<AnimationShaderTexture>;
  onTexture?(texture: GPUTexture): void;
  /** Host-provided device angular velocity in radians per second. Defaults to zero. */
  readGyro?(): readonly [number,number,number];
  signal?: AbortSignal;
}
/** Instance-owned offscreen GPU program; no authoring tool, eval, image frames or compiler. */
export class AnimationShaderEffect {
  readonly ready: Promise<void>;
  readonly parameters: AnimationShaderParameter[];
  readonly width: number; readonly height: number;
  time = 0; frame = 0; error: unknown = null;
  private readonly gpu = new Set<GPUBuffer | GPUTexture>();
  private readonly passes: Pass[] = [];
  private readonly images = new Map<string, Texture>();
  private readonly abort = new AbortController();
  private readonly unlisten: () => void;
  private initialized = false; private dead = false; private current = 0; private lastTime = -1;
  private mouse = [0, 0, 0, 0];
  private sampler!: GPUSampler; private empty!: GPUBindGroup;
  private black!: Texture; private blackCube!: Texture;
  constructor(readonly source: AnimationShaderEffectComponent, resources: readonly AnimationImageResource[], private readonly options: AnimationShaderEffectOptions) {
    validateAnimationShaderEffect(source);
    this.source = JSON.parse(JSON.stringify(source)) as AnimationShaderEffectComponent;
    [this.width, this.height] = source.size;
    const limit = Math.min(2048, options.device.limits.maxTextureDimension2D);
    if (this.width > limit || this.height > limit) throw new RangeError('Shader effect exceeds the device texture limit.');
    this.parameters = source.parameters.map(parameter => ({...parameter}));
    const abort = () => this.destroy();
    options.signal?.addEventListener('abort', abort, {once: true});
    this.unlisten = () => options.signal?.removeEventListener('abort', abort);
    if (options.signal?.aborted) this.destroy();
    this.ready = this.initialize(resources).catch(error => {this.error = error; this.destroy(); throw error;});
    // A host may observe error/state before awaiting ready; initialization failures stay handled.
    void this.ready.catch(() => {});
  }
  get destroyed(): boolean { return this.dead; }
  get texture(): GPUTexture | null { return this.passes.find(pass => pass.id === 'image')?.targets[this.current]?.texture ?? null; }
  get pending(): boolean { return !this.dead && !this.initialized; }
  private live(): void { if (this.dead) throw new Error('Shader effect has been disposed.'); }
  private textureTarget(width: number, height: number, format: GPUTextureFormat, layers = 1): Texture {
    const texture = this.options.device.createTexture({size: [width, height, layers], format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST});
    this.gpu.add(texture);
    return {texture, view: texture.createView({dimension: layers === 6 ? 'cube' : '2d'}), width, height};
  }
  private async initialize(resources: readonly AnimationImageResource[]): Promise<void> {
    this.live();
    const device = this.options.device;
    this.sampler = device.createSampler({magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat'});
    const uniformLayout = device.createBindGroupLayout({entries: [{binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {type: 'uniform', minBindingSize: 272}}]});
    const emptyLayout = device.createBindGroupLayout({entries: []});
    this.empty = device.createBindGroup({layout: emptyLayout, entries: []});
    this.black = this.textureTarget(1, 1, 'rgba8unorm'); this.blackCube = this.textureTarget(1, 1, 'rgba8unorm', 6);
    for (const [target, count] of [[this.black, 1], [this.blackCube, 6]] as const)
      for (let face = 0; face < count; face++) device.queue.writeTexture({texture: target.texture, origin: [0, 0, face]}, new Uint8Array([0, 0, 0, 255]), {bytesPerRow: 4}, [1, 1]);
    for (const texture of this.source.textures) {
      this.live();
      const faces = texture.resources.map(id => {
        const resource = resources.find(candidate => candidate.id === id);
        if (!resource) throw new ReferenceError('Missing shader image resource: ' + id);
        return resource;
      });
      const image = await (this.options.loadTexture ?? loadShaderImages)(device, faces, this.abort.signal);
      const invalid = !image?.texture || !Number.isInteger(image.width) || !Number.isInteger(image.height)
        || image.width < 1 || image.height < 1 || image.width > 4096 || image.height > 4096
        || !!image.cube !== (texture.dimension === 'cube') || image.cube && image.width !== image.height;
      if (this.dead || invalid) {
        if (image?.owned !== false) image?.texture?.destroy();
        this.live(); throw new TypeError('Invalid shader texture upload: ' + texture.id);
      }
      if (image.owned !== false) this.gpu.add(image.texture);
      this.images.set(texture.id, {...image, view: image.texture.createView({dimension: texture.dimension})});
    }
    for (const spec of this.source.passes) {
      this.live();
      const layout = device.createBindGroupLayout({entries: [{binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {type: 'filtering'}},
        ...spec.dimensions.map((viewDimension, index) => ({binding: index + 1, visibility: GPUShaderStage.FRAGMENT, texture: {sampleType: 'float' as const, viewDimension}}))]});
      const module = device.createShaderModule({label: 'HYA shader:' + spec.id, code: spec.wgsl});
      const messages = (await module.getCompilationInfo()).messages.filter(message => message.type === 'error');
      if (messages.length) throw new Error(spec.id + ': ' + messages.map(message => message.message).join('\n'));
      this.live();
      const format = spec.id === 'image' ? 'rgba8unorm' : 'rgba16float';
      const pipeline = await device.createRenderPipelineAsync({layout: device.createPipelineLayout({bindGroupLayouts: [uniformLayout, emptyLayout, layout]}),
        vertex: {module, entryPoint: 'hy_vertex'}, fragment: {module, entryPoint: 'hy_fragment', targets: [{format}]}, primitive: {topology: 'triangle-list'}});
      this.live();
      const uniform = device.createBuffer({size: 272, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
      this.gpu.add(uniform);
      const targets: [Texture, Texture] = [this.textureTarget(this.width, this.height, format), this.textureTarget(this.width, this.height, format)];
      this.passes.push({...spec, layout, pipeline, uniform, targets, group: device.createBindGroup({layout: uniformLayout, entries: [{binding: 0, resource: {buffer: uniform}}]})});
    }
    this.initialized = true; this.reset(); this.apply(this.time);
  }
  setParameter(slot: number, value: AnimationShaderValue): void {
    this.live();
    const parameter = this.parameters.find(candidate => candidate.slot === slot);
    if (!parameter || !validateAnimationShaderValue(parameter, value)) throw new RangeError('Invalid shader parameter slot or value.');
    parameter.value = value; this.renderCurrent();
  }
  applyPreset(name: string): void {
    this.live();
    const preset = this.source.presets.find(candidate => candidate.name === name);
    if (!preset) throw new ReferenceError('Unknown shader preset: ' + name);
    for (const [slot, value] of Object.entries(preset.values)) this.parameters.find(parameter => parameter.slot === Number(slot))!.value = value;
    this.renderCurrent();
  }
  setMouse(x: number, y: number, clickX = 0, clickY = 0): void {
    this.stageMouse(x,y,clickX,clickY); this.renderCurrent();
  }
  /** Stage the input for the next clock update without advancing feedback. */
  stageMouse(x:number,y:number,clickX=0,clickY=0){
    this.live();
    if (![x, y, clickX, clickY].every(Number.isFinite)) throw new RangeError('Invalid shader mouse coordinates.');
    this.mouse = [x, y, clickX, clickY];
  }
  reset(): void {
    this.live(); this.frame = 0; this.current = 0; this.lastTime = -1;
    if (!this.initialized) return;
    const encoder = this.options.device.createCommandEncoder();
    for (const pass of this.passes) for (const target of pass.targets) {
      const render = encoder.beginRenderPass({colorAttachments: [{view: target.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0]}]}); render.end();
    }
    this.options.device.queue.submit([encoder.finish()]);
  }
  /** Absolute composition seconds; backward seeks and loops reset feedback. */
  apply(time: number): void {
    this.live();
    if (!Number.isFinite(time) || time < 0) throw new RangeError('Invalid shader time.');
    this.time = time;
    if (!this.initialized || time === this.lastTime) return;
    if (time < this.lastTime) this.reset();
    this.renderCurrent();
  }
  private renderCurrent(): void {
    if (!this.initialized || this.dead) return;
    const delta = this.lastTime < 0 ? 0 : Math.min(.1, Math.max(0, this.time - this.lastTime));
    const device = this.options.device, encoder = device.createCommandEncoder(), next = 1 - this.current;
    const parameters = new Float32Array(32), date = new Date();
    const motion = this.options.readGyro?.();
    const gyro = motion?.length === 3 && motion.every(Number.isFinite) ? motion : undefined;
    for (const parameter of this.parameters) {
      if (parameter.kind === 'color') {
        const rgb = parseInt(String(parameter.value).slice(1), 16);
        parameters.set([(rgb >> 16 & 255) / 255, (rgb >> 8 & 255) / 255, (rgb & 255) / 255, 1], parameter.slot * 4);
      } else parameters[parameter.slot * 4] = Number(parameter.value);
    }
    for (const [index, pass] of this.passes.entries()) {
      const data = new Float32Array(68);
      data.set([this.width, this.height, 1, this.time, delta, this.frame, delta ? 1 / delta : 0, 44100]);
      data.set(this.mouse, 8);
      data.set([date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000], 12);
      data.set(parameters, 36);
      const inputs = pass.channels.map((channel, i): Texture => {
        if (channel.kind === 'buffer') {
          const source = this.passes.find(candidate => candidate.id === channel.pass)!;
          const current = this.passes.indexOf(source) < index;
          data[32 + i] = current ? this.time : Math.max(0, this.time - delta);
          return source.targets[current ? next : this.current]!;
        }
        return channel.kind === 'texture' ? this.images.get(channel.texture)! : pass.dimensions[i] === 'cube' ? this.blackCube : this.black;
      });
      inputs.forEach((image, i) => {if (pass.channels[i]!.kind !== 'none') data.set([image.width, image.height, 1, 0], 16 + i * 4);});
      if (gyro) { data[19] = gyro[0]; data[23] = gyro[1]; data[27] = gyro[2]; }
      device.queue.writeBuffer(pass.uniform, 0, data);
      const channels = device.createBindGroup({layout: pass.layout, entries: [{binding: 0, resource: this.sampler}, ...inputs.map((image, i) => ({binding: i + 1, resource: image.view}))]});
      const render = encoder.beginRenderPass({colorAttachments: [{view: pass.targets[next]!.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0]}]});
      render.setPipeline(pass.pipeline); render.setBindGroup(0, pass.group); render.setBindGroup(1, this.empty); render.setBindGroup(2, channels); render.draw(3); render.end();
    }
    device.queue.submit([encoder.finish()]); this.current = next; this.frame++; this.lastTime = this.time;
    this.options.onTexture?.(this.texture!);
  }
  destroy(): void {
    if (this.dead) return;
    this.dead = true; this.initialized = false; this.abort.abort(); this.unlisten();
    for (const resource of this.gpu) resource.destroy();
    this.gpu.clear(); this.images.clear(); this.passes.length = 0;
  }
}
async function loadShaderImages(device: GPUDevice, resources: readonly AnimationImageResource[], signal: AbortSignal): Promise<AnimationShaderTexture> {
  if (typeof createImageBitmap !== 'function') throw new Error('This host must provide AnimationShaderEffectOptions.loadTexture.');
  const images: ImageBitmap[] = []; let texture: GPUTexture | undefined;
  try {
    for (const resource of resources) {
      // Standalone shader resources are bounded, embedded images. Network images need a host port.
      if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(resource.uri) || resource.uri.length > 12 * 1024 * 1024)
        throw new Error('Shader images must be embedded PNG/JPEG/WebP within 8 MiB or use a host loader.');
      const response = await fetch(resource.uri, {signal});
      images.push(await createImageBitmap(await response.blob(), {premultiplyAlpha: 'none', colorSpaceConversion: 'none'}));
    }
    if (signal.aborted) throw signal.reason;
    const {width, height} = images[0]!;
    if (width < 1 || height < 1 || width > 4096 || height > 4096 || images.some(image => image.width !== width || image.height !== height) || images.length === 6 && width !== height)
      throw new RangeError('Invalid shader image dimensions.');
    texture = device.createTexture({size: [width, height, images.length], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT});
    for (const [index, image] of images.entries()) device.queue.copyExternalImageToTexture({source: image}, {texture, origin: [0, 0, index]}, [width, height]);
    return {texture, width, height, cube: images.length === 6};
  } catch (error) { texture?.destroy(); throw error; }
  finally { for (const image of images) image.close(); }
}
