import { WebGyroscope } from './gyroscope.js';
import { usesGyro, writeGyro } from '../../shared/dist/domain/gyroscope.js';
import { hasFeedback } from './exportPlan.js';
import {transformed,defaults,uvGrid,type Transform} from './meshTools.js';
import {mipGenerator,sampledCode} from './sampling.js';
import {decodeReadback} from '../../shared/dist/domain/inspection.js';
import {PassProfiler} from './gpuProfiler.js';
import {FRAME_BYTES,FRAME_FLOATS,parameterData,type ShaderParameter} from '../../shared/dist/domain/parameters.js';
import { HaiyueEngine, Entity, Camera3D, CartesianTransform3D, SphericalTransform3D, OrbitControl,
  BasicMaterial, PbrMaterial,DirectionalLight, type Geometry3D,Mesh3D, createSphere3D, createBox3D, type Scene } from '@haiyue/engine';
import { createTorus3D } from '@haiyue/engine/geometry';
import { type PassId, type ShaderProject, type ShaderPass, type ShaderDiagnostic, type PreviewMode, type PreviewMesh, LIMITS, CUBE_FACES, usesCurrentFrame, validateProject, cameraFacing } from './model.js';
import { resolveChannelBindings, channelDiagnostic } from './channelBindings.js';
import { refreshProjectSources } from './sourceProject.js';
import { translateHlsl } from './hlsl.js';
import { translateWgsl } from './wgsl.js';
import { FrameRate } from '../../shared/dist/views/frame-rate.js';
import { builtinTexture } from './builtinTextures.js';
import { KeyboardState, keyboardCode } from './keyboardTexture.js';
import { VideoSource } from './videoTexture.js';
import { openCamera } from './cameraTexture.js';
import { LiveCamera } from '../../shared/dist/ports/liveCamera.js';
import { PRESENT, wrapShader } from './shaders.js';
import { shaderGpuProvider, feedbackFormat } from './gpuPrecision.js';
import { createSoundRenderer, SOUND_BLOCK, SOUND_RATE, SoundCompileError, encodeWave, type StereoSound, type SoundRenderer } from './sound.js';
import { SoundPlayer } from './soundPlayer.js';
import { BufferPreviews, type BufferPreview } from './bufferPreviews.js';
import { sceneUV } from './scenePointer.js';
import { orientPreviewSphere } from '../../shared/dist/domain/previewGeometry.js';

type Texture = { texture: GPUTexture; view: GPUTextureView; width: number; height: number };
type CompiledPass = { samplers:GPUBindGroupEntry[]; channelDimensions: ('2d' | 'cube')[]; channelLayout: GPUBindGroupLayout; pass: ShaderPass; pipeline: GPURenderPipeline; uniform: GPUBuffer; group: GPUBindGroup };
export type PreparedShader = { gyro: boolean; audio?: StereoSound; soundRenderer?: SoundRenderer; project: ShaderProject; passes: CompiledPass[]; images: Map<string, Texture>; videos: Map<string, VideoSource>; diagnostics: ShaderDiagnostic[]; generation: number };
export class CompileError extends Error { constructor(readonly diagnostics: ShaderDiagnostic[]) { super(diagnostics.map(d => `${d.pass}:${d.line} ${d.message}`).join('\n')); } }

/** All GPU work shares Haiyue's device, surface, lifecycle and scene renderer. */
export class ShaderRuntime {
  readonly engine: HaiyueEngine;
  private sound = new SoundPlayer();
  private soundExportDuration = 60;
  onSoundProgress: ((fraction: number) => void) | undefined;
  onSoundError: ((message: string) => void) | undefined;
  async setSoundAudible(enabled: boolean) {
    if (!enabled) { this.time = this.sound.position ?? this.time; this.sound.mute(); return; }
    await this.sound.unlock(); this.syncSound();
  }
  setSoundVolume(value: number) { this.sound.setVolume(value); }
  setSoundExportDuration(value: number) { this.soundExportDuration = value; }
  async exportSound(duration = this.soundExportDuration) {
    const active = this.active;
    if (!active?.soundRenderer || duration === undefined) throw new Error('请先启用 Sound 并运行合成。');
    if (!Number.isFinite(duration) || duration < 1 || duration > 120) throw new Error('WAV 导出时长需为 1–120 秒。');
    const audio = await active.soundRenderer.render(0, Math.ceil(duration * SOUND_RATE), () => !this.dead && this.active === active);
    return encodeWave(audio);
  }
  private syncSound() {
    if (this.speed===1 && this.playing && this.visible && !document.hidden && !this.failed && !this.dead) this.sound.play(this.time);
    else { this.time = this.sound.position ?? this.time; this.sound.pause(); }
  }
  private parametersData=new Float32Array(32);
  setParameters(parameters:readonly ShaderParameter[]=[]){this.parametersData=parameterData(parameters);if(this.active)this.active.project.parameters=JSON.parse(JSON.stringify(parameters));this.dirty=true;}
  profiler!:PassProfiler;
  viewed:PassId='image';
  private exportSize:{width:number;height:number}|undefined;
  setExportSize(size:{width:number;height:number}|undefined){
    if(size&&(![size.width,size.height].every(n=>Number.isInteger(n)&&n>=1&&n<=4096)||size.width*size.height>8388608))throw Error('1–4096 px · ≤ 8 MP');
    this.exportSize=size;this.dirty=true;}
  assertReady() {
    if (this.failure) throw this.failure;
    if (!this.active || this.dead) throw Error('GPU 渲染未就绪。');
  }
  private advanceFrame(fps: number) {
    this.assertReady();
    const before = this.frame;
    this.render(1 / fps, true);
    this.assertReady();
    if (this.frame !== before + 1) throw Error('GPU 未生成新帧。');
  }
  renderExportFrame(index: number, fps: number) {
    this.assertReady();
    this.setPlaying(false);
    if (index === 0) this.reset();
    this.advanceFrame(fps);
  }
  private playbackRate=1;
  get speed(){return this.playbackRate;}
  set speed(value:number){
    this.playbackRate=value;
    this.active?.videos.forEach(source=>source.video.playbackRate=value);
    this.syncSound();
  }
  loop: {start:number;end:number}|undefined;
  private seekId=0;
  private seeking=false;
  private rewinding = false;
  async seek(seconds: number, fps = 60, cancel = () => false,
             progress?: (done: number, total: number) => void, resume = false) {
    this.assertReady();
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 3600 || !Number.isInteger(fps) || fps < 1 || fps > 60)
      throw Error('Seek: 0–3600 s');
    const active = this.active!;
    const feedback = hasFeedback(active.passes.map(p => p.pass));
    const last = Math.round(seconds * fps);
    this.setPlaying(false);
    this.resize();
    this.reset();
    this.seeking = true;
    this.rewinding = resume;
    const token = ++this.seekId;
    const cancelled = () => this.dead || this.active !== active || token !== this.seekId || cancel();
    try {
      if (!feedback) {
        this.frame = last;
        this.time = Math.max(0, (last - 1) / fps);
      }
      for (let i = feedback ? 0 : last; i <= last; i++) {
        if (cancelled()) return false;
        this.advanceFrame(fps);
        if (feedback && i % 12 === 11) {
          progress?.(i + 1, last + 1);
          await this.engine.device.queue.onSubmittedWorkDone();
        }
      }
      if (cancelled()) return false;
      this.assertReady();
      active.videos.forEach(s => s.video.currentTime = seconds % s.video.duration);
      if (resume) this.setPlaying(true);
      return true;
    } finally {
      if (token === this.seekId) this.seeking = this.rewinding = false;
    }
  }
  private scene!: Scene;
  private gpu: GPUDevice | undefined;
  private orbit: OrbitControl | undefined;
  private camera = new SphericalTransform3D({ radius: 3.6, theta: 0.45, phi: 1.25 });
  private lens = new Camera3D({ near: 0.05, far: 100, fov: Math.PI / 4 });
  private material = new BasicMaterial({blending:'none',sampler:{addressModeU:'repeat',addressModeV:'repeat',magFilter:'linear',minFilter:'linear'}});
  private pbr=new PbrMaterial({metallic:0,roughness:.6});
  shape='sphere';
  output='Basic';
  spin=0;
  checker=false;
  private grid?:HTMLCanvasElement;
  private base?:Geometry3D;
  uv={...defaults};
  chooseOutput(name:string){
    this.output=name;
    this.mesh.material=name.startsWith('PBR')?this.pbr:this.material;
    this.clearMaterials();
    if(name==='UV Grid')this.material.texture=this.grid??=uvGrid();
    this.pbr.emissiveFactor=name==='PBR Emissive'?[1,1,1]:[0,0,0];
    this.pbr.roughness=name==='PBR Roughness'?1:.6;
  }
  // Haiyue creates a default view from the texture. Data channels must bypass
  // the display texture's sRGB decoding, without resetting the feedback chain.
  private linearImage: Texture | undefined;
  private dataDirty = true;
  private dataTexture(output: Texture) {
    if (output.texture.format !== 'rgba8unorm-srgb') return output.texture;
    const copy = this.dataDirty || !this.linearImage;
    const target = this.linearImage ??= this.texture(output.width, output.height, 'rgba8unorm', 'Image.data');
    if (copy) {
      const device = this.engine.device;
      const encoder = device.createCommandEncoder({label: 'Image.data'});
      encoder.copyTextureToTexture({texture: output.texture}, {texture: target.texture}, [output.width, output.height]);
      device.queue.submit([encoder.finish()]);
      this.dataDirty = false;
    }
    return target.texture;
  }
  private clearMaterials(){
    if (this.linearImage) {
      this.retire([this.linearImage.texture]);
      this.linearImage = undefined;
    }
    this.pbr.baseColorTexture=this.pbr.normalTexture=this.pbr.metallicRoughnessTexture=this.pbr.emissiveTexture=null;
    this.material.texture=null;
  }
  chooseMesh(name:string,g:Geometry3D){
    this.cancelPointer();this.shape=name;this.base=g;this.transform(this.uv);
  }
  transform(options:Transform){
    this.uv={...options};
    const base=this.base??this.geometries.sphere;
    this.mesh.geometry=Object.keys(defaults).every(k=>options[k as keyof Transform]===defaults[k as keyof Transform])?base:transformed(base,options);
  }
  private mesh!: Mesh3D;
  private geometries = {
    sphere: orientPreviewSphere(createSphere3D({ radius: 1, widthSegments: 64, heightSegments: 40 })),
    box: createBox3D({ width: 1.6, height: 1.6, depth: 1.6 }),
    torus: createTorus3D({ radius: 0.85, tube: 0.32, radialSegments: 32, tubularSegments: 64 }),
  };
  private mips?:ReturnType<typeof mipGenerator>;
  private graph?:BufferPreviews;
  readonly muted=new Set<PassId>();
  graphPreviews(previews:BufferPreview[]){
    this.graph??=new BufferPreviews(this.engine.device,this.engine.format,this.presenter,this.sampler);
    this.graph.set(previews);
  }
  adaptive=false;
  private quality=1;
  private nextAdjust=0;
  get textureBytes(){
    const textures=[...this.targets.values()].flat().concat([...this.active?.images.values()??[]]);
    if (this.linearImage) textures.push(this.linearImage);
    return textures.reduce((sum,{texture:t})=>sum+t.width*t.height*t.depthOrArrayLayers*(t.format==='rgba32float'?16:t.format==='rgba16float'?8:4)*(t.mipLevelCount>1?4/3:1),0);
  }
  readonly gyro = new WebGyroscope();
  private active: PreparedShader | undefined;
  private cameraTexture: Texture | undefined;
  private cameraTime = 0;
  private cameraInput = new LiveCamera(openCamera, () => { this.dirty = true; }, message => this.onCameraError?.(message));
  onCameraError: ((message: string) => void) | undefined;
  private targets = new Map<PassId, [Texture, Texture]>();
  private current = 0;
  private sampler!: GPUSampler;
  private bufferFormat: 'rgba32float' | 'rgba16float' = 'rgba16float';
  private frameLayout!: GPUBindGroupLayout;
  private emptyLayout!: GPUBindGroupLayout;
  private emptyGroup!: GPUBindGroup;
  private keyboard = new KeyboardState();
  private keyboardTexture!: Texture;
  private fallback!: Texture;
  private fallbackCube!: Texture;
  private presenter!: GPURenderPipeline;
  private presentSize!: GPUBuffer;
  private bufferPreviews: BufferPreviews | undefined;
  private bufferPreviewProject = '';
  private mode: PreviewMode = 'canvas';
  private playing = true;
  private visible = true;
  private dead = false;
  private failure?: Error;
  private get failed() { return !!this.failure; }
  private generation = 0;
  private frame = 0;
  private frameRate = new FrameRate();
  private time = 0;
  private delta = 0;
  private width = 0;
  private height = 0;
  private dirty = true;
  private mouse = [0, 0, 0, 0];
  private cancelPointer = () => {};
  private releaseAfterFrame = false;
  private pressRendered = false;
  private lifecycle = new AbortController();
  private errorListener: ((event: GPUUncapturedErrorEvent) => void) | undefined;
  onFrame: ((state: ReturnType<ShaderRuntime['status']>) => void) | undefined;
  onError: ((message: string) => void) | undefined;

  constructor(readonly canvas: HTMLCanvasElement, private readonly sizing: 'auto' | 'manual' = 'auto') {
    this.engine = new HaiyueEngine({ ...(navigator.gpu ? { gpu: shaderGpuProvider(navigator.gpu) } : {}), canvas, msaaSamples: 1, devicePixelRatio: 1, recoverDeviceLost: false,
      clearColor: { r: 0.018, g: 0.024, b: 0.032, a: 1 } });
  }
  async initialize() {
    await this.engine.init();
    const device = this.engine.device;
    this.gpu = device;
    this.profiler=new PassProfiler(device);
    this.bufferFormat = feedbackFormat(device.features);
    this.sampler = device.createSampler({ label: 'ShaderEditor.channelSampler', minFilter: 'linear', magFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
    this.frameLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform', minBindingSize: FRAME_BYTES } }] });
    this.emptyLayout = device.createBindGroupLayout({ entries: [] });
    this.emptyGroup = device.createBindGroup({ layout: this.emptyLayout, entries: [] });
    this.keyboardTexture = this.texture(256, 3, 'rgba8unorm', 'keyboard');
    this.fallback = this.texture(1, 1, 'rgba8unorm', 'empty');
    device.queue.writeTexture({ texture: this.fallback.texture }, new Uint8Array([0, 0, 0, 255]), {}, [1, 1]);
    this.fallbackCube = this.texture(1, 1, 'rgba8unorm', 'emptyCube', true);
    for (let layer = 0; layer < 6; layer++) device.queue.writeTexture({ texture: this.fallbackCube.texture, origin: [0, 0, layer] }, new Uint8Array([0, 0, 0, 255]), {}, [1, 1]);
    const module = device.createShaderModule({ label: 'ShaderEditor.present', code: PRESENT });
    this.presenter = await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'hy_vertex' }, fragment: { module, entryPoint: 'hy_present', targets: [{ format: this.engine.format }] }, primitive: { topology: 'triangle-list' } });
    this.bufferPreviews = new BufferPreviews(device, this.engine.format, this.presenter, this.sampler);
    this.presentSize = device.createBuffer({ label: 'ShaderEditor.presentSize', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const cameraEntity = new Entity('Shader camera').addComponent(this.camera).addComponent(this.lens);
    this.scene = this.engine.createScene({ camera: cameraEntity, render3D: { toneMapping: 'none' }, render2D: false, gui: false, view: { clearColor: this.engine.clearColor } });
    this.mesh = new Mesh3D(this.geometries.sphere, this.material);
    this.scene.add(new Entity('Shader material preview').addComponent(new CartesianTransform3D()).addComponent(this.mesh));
    this.scene.add(new Entity('Key').addComponent(new DirectionalLight({direction:[-.6,-1,-1],intensity:3})));
    this.scene.add(new Entity('Fill').addComponent(new DirectionalLight({direction:[1,.5,.4],intensity:1.5})));
    this.engine.switchScene(null);
    this.bindPointer();
    this.errorListener = event => this.fail(event.error.message);
    device.addEventListener('uncapturederror', this.errorListener);
    this.engine.on('device-lost', () => this.fail('GPU 设备已断开。代码和工程仍保留，请重新加载页面以恢复预览。'));
    this.engine.on('update', ({ detail }) => {
      if (this.dead || this.failed || !this.visible || document.hidden) return;
      try {
        if(this.seeking)return;
        if(this.mode==='scene'&&this.spin)this.camera.theta+=detail.delta*this.spin*Math.PI/180000;
        if(this.playing&&this.loop&&(this.time>=this.loop.end||this.time<this.loop.start-1/60)){
          void this.seek(this.loop.start, 60, undefined, undefined, true).catch(e => this.fail(String(e)));
          return;
        }
        this.render(detail.delta / 1000*this.speed);
      } catch (error) { this.fail(error instanceof Error ? error.message : String(error)); }
    });
    this.engine.run();
  }
  private fail(message: string) { if (this.dead || this.failed) return; this.failure = new Error(message); this.frameRate.reset();this.sound.mute(); this.syncVideos(); this.engine.stop(); this.onError?.(message); }

  async prepare(project: ShaderProject): Promise<PreparedShader> {
    if (this.failure) throw this.failure;
    if (this.dead) throw new Error('GPU 预览不可用，请重新加载。');
    const snapshot = validateProject(project), generation = ++this.generation;
    const gyro = usesGyro(snapshot);
    const linked = await refreshProjectSources(snapshot, translateHlsl, translateWgsl); if (linked.length) throw new CompileError(linked);
    const result: PreparedShader = { gyro, project: snapshot, passes: [], images: new Map(), videos: new Map(), diagnostics: [], generation };
    const device = this.engine.device;
    try {
      for (const pass of snapshot.passes.filter(p => p.enabled)) {
        if (pass.id !== 'image' && this.bufferFormat === 'rgba16float') result.diagnostics.push({
          pass: pass.id, severity: 'warning', line: 1, column: 1,
          message: '当前 GPU 不支持 32 位浮点纹理过滤，Buffer 已使用 16 位兼容模式。依赖精确相机或位置数据的历史帧效果可能出现拖影。',
        });
        const binding = resolveChannelBindings(pass, snapshot.common);
        result.diagnostics.push(...binding.diagnostics);
        if (binding.diagnostics.some(d => d.severity === 'error')) continue;
        const nativeModule=pass.code.startsWith('// @haiyue-hlsl-module');
        if(nativeModule&&pass.sampling?.some(Boolean))result.diagnostics.push({pass:pass.id,line:1,column:1,severity:'warning',message:'HLSL / Slang · 使用默认纹理采样'});
        const samplers=nativeModule?[]:pass.sampling?.flatMap((s,i)=>s?[{binding:5+i,resource:device.createSampler({magFilter:s.filter,minFilter:s.filter,mipmapFilter:s.filter,addressModeU:s.wrap,addressModeV:s.wrap,lodMinClamp:s.lod,lodMaxClamp:12})}]:[])??[];
        const channelLayout = device.createBindGroupLayout({ entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
          ...samplers.map(s=>({binding:s.binding,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering' as const}})),
          ...binding.dimensions.map((dimension, index) => ({ binding: index + 1, visibility: GPUShaderStage.FRAGMENT,
            texture: { sampleType: 'float' as const, viewDimension: dimension } })),
        ] });
        const layout = device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.emptyLayout, channelLayout] });
        const wrapped = wrapShader(pass, snapshot.common, snapshot.parameters);
        device.pushErrorScope('validation');
        const module = device.createShaderModule({ label: `ShaderEditor.${pass.id}`, code: nativeModule?wrapped.code:sampledCode(wrapped.code,pass) });
        // Pop synchronously so overlapping authoring requests cannot interleave error scopes.
        const scopedError = device.popErrorScope();
        const info = await module.getCompilationInfo();
        const validation = await scopedError;
        result.diagnostics.push(...info.messages.map(m => ({ ...wrapped.sourceLocation(m.lineNum), severity: m.type,
          message: channelDiagnostic(m.message, pass), column: m.linePos || 1 })));
        if (validation && !info.messages.some(m => m.type === 'error')) result.diagnostics.push({ pass: pass.id, severity: 'error', message: validation.message, line: 1, column: 1 });
        if (validation || info.messages.some(m => m.type === 'error')) continue;
        try {
          const pipeline = await device.createRenderPipelineAsync({ label: `ShaderEditor.${pass.id}`, layout,
            vertex: { module, entryPoint: 'hy_vertex' }, fragment: { module, entryPoint: 'hy_fragment', targets: [{ format: pass.id === 'image' ? 'rgba8unorm' : this.bufferFormat }] }, primitive: { topology: 'triangle-list' } });
          const uniform = device.createBuffer({ label: `ShaderEditor.${pass.id}.uniform`, size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
          result.passes.push({ samplers, channelDimensions: binding.dimensions, channelLayout, pass, pipeline, uniform, group: device.createBindGroup({ layout: this.frameLayout, entries: [{ binding: 0, resource: { buffer: uniform } }] }) });
        } catch (error) {
          result.diagnostics.push({ pass: pass.id, severity: 'error', message: String(error), line: 1, column: 1 });
        }
      }
      // A syntax error in Common is seen by every enabled pipeline; show it once.
      const seenCommon = new Set<string>();
      result.diagnostics = result.diagnostics.filter(d => {
        if (d.pass !== 'common') return true;
        const key = JSON.stringify([d.severity, d.line, d.column, d.message]);
        if (seenCommon.has(key)) return false; seenCommon.add(key); return true;
      });
      if (result.diagnostics.some(d => d.severity === 'error')) throw new CompileError(result.diagnostics);
      const enabled = [...snapshot.passes, snapshot.sound].filter(p => p.enabled);
      const used = new Set(enabled.flatMap(p => p.channels.flatMap(c => c.kind === 'image' || c.kind === 'cubemap' || c.kind === 'video' ? [c.assetId] : [])));
      let pixels = 0;
      const builtins = new Set(enabled.flatMap(p => p.channels.flatMap(c => c.kind === 'builtin' ? [c.texture] : [])));
      const sources = [...snapshot.assets.filter(a => used.has(a.id)), ...[...builtins].map(id => ({ id: 'builtin:' + id, kind: 'image' as const, dataUrl: builtinTexture(id).url }))];
      for (const asset of sources) {
        if (asset.kind === 'video') {
          const source = await VideoSource.load(await (await fetch(asset.dataUrl)).blob());
          result.videos.set(asset.id, source);
          pixels += source.video.videoWidth * source.video.videoHeight;
          if (pixels > 16_777_216) throw new Error('已使用纹理的总像素最多 1600 万。');
          const texture = this.texture(source.video.videoWidth, source.video.videoHeight, 'rgba8unorm', asset.id);
          result.images.set(asset.id, texture);
          source.video.addEventListener('seeked', () => { if (this.active === result) this.dirty = true; });
          device.queue.copyExternalImageToTexture({ source: source.video }, { texture: texture.texture }, [texture.width, texture.height]);
          continue;
        }
        const cube = asset.kind === 'cubemap';
        const urls = cube ? CUBE_FACES.map(face => asset.faces[face]) : [asset.dataUrl];
        let texture: Texture | undefined;
        for (let layer = 0; layer < urls.length; layer++) {
          const response = await fetch(urls[layer]!);
          if (!response.ok) throw new Error('无法载入纹理：' + asset.id);
          const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
          try {
            pixels += bitmap.width * bitmap.height;
            if (Math.max(bitmap.width, bitmap.height) > LIMITS.dimension || pixels > 16_777_216) throw new Error('纹理尺寸最多 4096，已使用图片的总像素最多 1600 万。');
            if (cube && (bitmap.width !== bitmap.height || (texture && texture.width !== bitmap.width))) throw new Error('立方体贴图的六个面必须是尺寸相同的正方形。');
            if (!texture) {
              texture = this.texture(bitmap.width, bitmap.height, 'rgba8unorm', asset.id, cube,true);
              result.images.set(asset.id, texture);
            }
            device.queue.copyExternalImageToTexture({ source: bitmap }, { texture: texture.texture, origin: [0, 0, layer] }, [bitmap.width, bitmap.height]);
            if(texture.texture.mipLevelCount>1)(this.mips??=mipGenerator(device))(texture.texture,layer);
          } finally { bitmap.close(); }
        }
      }
      if (snapshot.sound.enabled) {
        const dimensions = resolveChannelBindings(snapshot.sound, snapshot.common).dimensions;
        const inputs = snapshot.sound.channels.map((c, i) => c.kind === 'builtin' ? result.images.get('builtin:' + c.texture)! : c.kind === 'image' || c.kind === 'cubemap' ? result.images.get(c.assetId)! : dimensions[i] === 'cube' ? this.fallbackCube : this.fallback);
        try {
          const sound = await createSoundRenderer(device, snapshot, inputs, this.sampler);
          result.soundRenderer = sound;
          result.audio = await sound.render(0, SOUND_BLOCK * 2, () => !this.dead && generation === this.generation, fraction => { if (generation === this.generation) this.onSoundProgress?.(fraction); });
          result.diagnostics.push(...sound.diagnostics);
        } catch (error) { if (error instanceof SoundCompileError) throw new CompileError(error.diagnostics); throw error; }
      }
      if (this.dead || generation !== this.generation) throw new Error('编译已被较新的操作替代。');
      return result;
    } catch (error) { this.releasePrepared(result); throw error; }
  }
  commit(prepared: PreparedShader) {
    if (this.failure) throw this.failure;
    if (this.dead || prepared.generation !== this.generation) throw new Error('编译结果已过期。');
    const previous = this.active;
    if (!previous || cameraFacing(previous.project) !== cameraFacing(prepared.project)) {
      if (this.cameraTexture) this.retire([this.cameraTexture.texture]);
      this.cameraTexture = undefined; this.cameraTime = 0;
    }
    if(previous?.project.id!==prepared.project.id){this.speed=1;this.loop=undefined;this.muted.clear();this.adaptive=false;this.quality=1;this.uv={...defaults};this.spin=0;this.chooseOutput('Basic');}
    this.active = prepared;prepared.videos.forEach(s=>s.video.playbackRate=this.speed);this.parametersData=parameterData(prepared.project.parameters); this.soundExportDuration = prepared.project.sound.duration;
    this.sound.onError = message => this.onSoundError?.(message);
    this.sound.load(prepared.audio, prepared.soundRenderer ? (start, count, current) => prepared.soundRenderer!.render(start, count, () => current() && !this.dead && this.active === prepared) : undefined); this.sound.setVolume(prepared.project.sound.volume);
    if (previous) this.releasePrepared(previous);
    this.releaseTargets();
    this.reset();
    this.setMode(prepared.project.preview.mode);
    if(previous?.project.id!==prepared.project.id||previous.project.preview.mesh!==prepared.project.preview.mesh)this.setMesh(prepared.project.preview.mesh);
  }
  releasePrepared(prepared: PreparedShader) {
    prepared.soundRenderer?.dispose();
    prepared.videos.forEach(source => source.dispose());
    this.retire([...prepared.passes.map(p => p.uniform), ...[...prepared.images.values()].map(t => t.texture)]);
  }
  invalidate() { ++this.generation; }
  setMode(mode: PreviewMode) {
    this.cancelPointer();
    this.mode = mode; this.orbit?.dispose(); this.orbit = undefined;
    this.engine.switchScene(mode === 'scene' ? this.scene : null);
    if (mode === 'scene') this.orbit = new OrbitControl(this.canvas, this.camera, { minRadius: 1.8, maxRadius: 12 });
  }
  setMesh(mesh: PreviewMesh) {
    if (this.mesh.geometry !== this.geometries[mesh]) this.cancelPointer();
    this.chooseMesh(mesh,this.geometries[mesh]);
  }
  setMSAA(enabled:boolean) {
    const samples=enabled?4:1;
    this.engine.msaaSamples=samples;
    // A scene snapshots its sample count when created; engine defaults alone
    // do not update the view used to record its actual render passes.
    this.scene.renderView.sampleCount=samples;
  }
  resetCamera() { this.camera.set(3.6, 0.45, 1.25).setTarget(0, 0, 0); }
  private syncVideos() {
    const enabled = this.playing && this.visible && !document.hidden && !this.failed && !this.dead;
    this.gyro.configure(enabled && !!this.active?.gyro && !this.exportSize);
    this.active?.videos.forEach(source => source.play(enabled));
    this.cameraInput.configure(this.active ? cameraFacing(this.active.project) : null, enabled);
  }
  setPlaying(value: boolean) { if(this.seeking){this.seekId++;this.seeking=this.rewinding=false;}if(value!==this.playing)this.frameRate.reset();this.playing = value; this.syncSound(); this.syncVideos(); }
  setVisible(value: boolean) { if(value!==this.visible)this.frameRate.reset();this.visible = value; this.syncSound(); if (!value) { this.cancelPointer(); this.keyboard.release(); this.dirty = true; } this.syncVideos(); if (value && !this.failed) this.engine.run(); else this.engine.stop(); }
  setBufferPreviews(projectId: string, previews: readonly BufferPreview[]) { this.bufferPreviewProject = projectId; this.bufferPreviews?.set(previews); }
  reset() { this.seekId++;this.seeking=this.rewinding=false;this.frameRate.reset();this.keyboard.reset(); this.active?.videos.forEach(source => source.reset()); this.syncVideos(); this.bufferPreviews?.invalidate(); this.time = 0; this.sound.pause(); this.syncSound(); this.frame = 0; this.delta = 0; this.clearTargets(); this.dirty = true; }
  // Offscreen passes can advance immediately; the surface is presented only inside Haiyue's frame loop.
  step() { this.setPlaying(false); this.active?.videos.forEach(source => source.step(1 / 60)); this.render(1 / 60, true); }
  status() { return { ready: Boolean(this.active) && !this.failed, frame: this.frame, time: this.time, fps: this.frameRate.value, msaaSamples:this.engine.msaaSamples, playing: this.playing || this.rewinding, width: this.width, height: this.height, mode: this.mode, sound: { ready: !!this.active?.audio, audible: this.sound.armed, playing: this.sound.playing, continuous: true, bufferedUntil: this.sound.bufferedUntil, exportDuration: this.soundExportDuration, sampleRate: SOUND_RATE }, bufferFormat: this.bufferFormat, camera: { theta: this.camera.theta, phi: this.camera.phi, radius: this.camera.radius } }; }
  private texture(width: number, height: number, format: GPUTextureFormat, label: string, cube = false,mip=false): Texture {
    // Image contains display RGB. Render and present its raw bytes, but let the
    // material's default sRGB view decode them before the scene encodes for display.
    const display = format === 'rgba8unorm-srgb';
    const texture = this.engine.device.createTexture({ label: `ShaderEditor.${label}`, size: [width, height, cube ? 6 : 1], mipLevelCount:mip?1+Math.floor(Math.log2(Math.max(width,height))):1,format, viewFormats: display ? ['rgba8unorm'] : [],
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
    return { texture, view: texture.createView({ format: display ? 'rgba8unorm' : format, dimension: cube ? 'cube' : '2d' }), width, height };
  }
  private resize() {
    if (this.sizing === 'auto') this.engine.resizeToDisplaySize();
    if(this.adaptive&&this.playing&&!this.exportSize&&performance.now()>this.nextAdjust){
      const fps=this.frameRate.value;
      if(fps>0)this.quality=Math.max(.5,Math.min(1,this.quality+(fps<27?-.125:fps>54?.125:0)));
      this.nextAdjust=performance.now()+3000;
    }
    const scale = this.active!.project.preview.scale*(this.adaptive?this.quality:1);
    const w = this.exportSize?.width ?? Math.max(1, this.engine.width * scale), h = this.exportSize?.height ?? Math.max(1, this.engine.height * scale);
    const cap = this.exportSize ? 1 : Math.min(1, 2048 / Math.max(w, h), Math.sqrt(1_048_576 / (w * h)));
    const width = Math.max(1, Math.floor(w * cap)), height = Math.max(1, Math.floor(h * cap));
    if (width === this.width && height === this.height && this.targets.size) return;
    this.releaseTargets(); this.width = width; this.height = height;
    for (const { pass } of this.active!.passes) {
      const format = pass.id === 'image' ? 'rgba8unorm-srgb' : this.bufferFormat;
      this.targets.set(pass.id, [this.texture(width, height, format, `${pass.id}.ping`), this.texture(width, height, format, `${pass.id}.pong`)]);
    }
    this.reset();
  }
  private render(seconds: number, step = false) {
    if (!this.active || this.dead || this.failed) return;
    this.resize();
    const advance = this.playing || step;
    if (advance || this.dirty) {
      this.dataDirty = true;
      this.delta = advance ? Math.min(Math.max(seconds, 0), 0.1) : 0;
      if (this.frame > 0) this.time = this.sound.position ?? (this.time + this.delta);
      const device = this.engine.device, encoder = device.createCommandEncoder({ label: 'ShaderEditor.frame' });
      device.queue.writeTexture({ texture: this.keyboardTexture.texture }, this.keyboard.pixels(), { bytesPerRow: 256 * 4 }, [256, 3]);
      const gyro = this.gyro.read();
      for (const [id, source] of this.active.videos) {
        if (source.video.readyState >= 2 && !source.video.seeking) {
          const target = this.active.images.get(id)!;
          device.queue.copyExternalImageToTexture({ source: source.video }, { texture: target.texture }, [target.width, target.height]);
        }
      }
      const camera = this.cameraInput.read();
      if (camera) {
        if (!this.cameraTexture || this.cameraTexture.width !== camera.width || this.cameraTexture.height !== camera.height) {
          if (this.cameraTexture) this.retire([this.cameraTexture.texture]);
          this.cameraTexture = this.texture(camera.width, camera.height, 'rgba8unorm', 'camera');
        }
        device.queue.copyExternalImageToTexture({ source: camera.video }, { texture: this.cameraTexture.texture }, [camera.width, camera.height]);
        this.cameraTime = camera.time;
      }
      const next = 1 - this.current;this.profiler.begin();
      for (const compiled of this.active.passes) {
        const inputs = compiled.pass.channels.map((c, index) => c.kind === 'camera' ? this.cameraTexture ?? this.fallback : c.kind === 'keyboard' ? this.keyboardTexture : c.kind === 'builtin' ? this.active!.images.get('builtin:' + c.texture)! : c.kind === 'image' || c.kind === 'cubemap' || c.kind === 'video' ? this.active!.images.get(c.assetId)! : c.kind === 'buffer'
          ? this.targets.get(c.pass)![usesCurrentFrame(compiled.pass.id, c.pass) ? next : this.current]! : compiled.channelDimensions[index] === 'cube' ? this.fallbackCube : this.fallback);
        const data = new Float32Array(FRAME_FLOATS);
        data.set([this.width, this.height, 1, this.time, this.delta, this.frame, this.delta > 0 ? 1 / this.delta : 0, 44100]);
        // Keep normalized input stable across preview resolution and layout changes.
        data[8] = this.mouse[0]! * this.width;
        data[9] = this.mouse[1]! * this.height;
        data[10] = this.mouse[2]! * this.width;
        data[11] = this.mouse[3]! * this.height;
        data.set(this.parametersData,36);
        const date = new Date();
        data.set([date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000], 12);
        inputs.forEach((input, i) => {
          if (compiled.pass.channels[i]!.kind !== 'none') data.set([input.width, input.height, 1, 0], 16 + i * 4);
          const c = compiled.pass.channels[i]!;
          data[32 + i] = c.kind === 'camera' ? this.cameraTime : c.kind === 'video' ? this.active!.videos.get(c.assetId)!.video.currentTime : c.kind === 'buffer' ? (usesCurrentFrame(compiled.pass.id, c.pass) ? this.time : Math.max(0, this.time - this.delta)) : 0;
        });
        writeGyro(data, gyro);
        device.queue.writeBuffer(compiled.uniform, 0, data);
        const group = device.createBindGroup({ layout: compiled.channelLayout, entries: [...compiled.samplers,{ binding: 0, resource: this.sampler }, ...inputs.map((input, i) => ({ binding: i + 1, resource: input.view }))] });
        const pass = encoder.beginRenderPass({ label: `ShaderEditor.${compiled.pass.id}`, ...this.profiler.pass(compiled.pass.id), colorAttachments: [{ view: this.targets.get(compiled.pass.id)![next]!.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
        pass.setPipeline(compiled.pipeline); pass.setBindGroup(0, compiled.group); pass.setBindGroup(1, this.emptyGroup); pass.setBindGroup(2, group); if(!this.muted.has(compiled.pass.id))pass.draw(3); pass.end();this.profiler.endPass(compiled.pass.id);
      }
      this.profiler.resolveInto(encoder);device.queue.submit([encoder.finish()]);this.profiler.submitted(); this.current = next; this.frame++; if(this.playing && this.visible && !document.hidden && !step)this.frameRate.tick(performance.now()); this.dirty = this.keyboard.endFrame();
      this.pressRendered = this.mouse[2]! > 0;
      if (this.releaseAfterFrame) this.releaseMouse();
    }
    const output = (this.targets.get(this.viewed)??this.targets.get('image'))![this.current]!;
    if (this.mode === 'canvas') { if (!step) this.present(output); }
    else if(this.output==='PBR Base')this.pbr.baseColorTexture=output.texture;
    else if(this.output==='PBR Normal')this.pbr.normalTexture=this.dataTexture(output);
    else if(this.output==='PBR Roughness')this.pbr.metallicRoughnessTexture=this.dataTexture(output);
    else if(this.output==='PBR Emissive')this.pbr.emissiveTexture=output.texture;
    else if(this.output!=='UV Grid'&&this.material.texture!==output.texture)this.material.texture=output.texture;
    if (this.visible && !document.hidden) this.bufferPreviews?.render(
      id => this.active?.project.id === this.bufferPreviewProject ? this.targets.get(id)?.[this.current] : undefined, this.frame, step);
    if(this.visible)this.graph?.render(id=>this.targets.get(id)?.[this.current],this.frame,step);
    this.onFrame?.(this.status());
  }
  private present(output: Texture) {
    const device = this.engine.device;
    device.queue.writeBuffer(this.presentSize, 0, new Float32Array([this.engine.width, this.engine.height, Number(this.checker), 0]));
    const group = device.createBindGroup({ layout: this.presenter.getBindGroupLayout(0), entries: [
      { binding: 0, resource: output.view }, { binding: 1, resource: this.sampler }, { binding: 2, resource: { buffer: this.presentSize } }] });
    const encoder = device.createCommandEncoder({ label: 'ShaderEditor.present' });
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: this.engine.getOutputView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    pass.setPipeline(this.presenter); pass.setBindGroup(0, group); pass.draw(3); pass.end(); device.queue.submit([encoder.finish()]);
  }
  async readImage(id:PassId='image', preserve=false) {
    this.assertReady();
    const output=this.targets.get(id)?.[this.current];if(!output)throw Error('尚无可读取的渲染结果。');
    const format=id==='image'?'rgba8unorm':this.bufferFormat,bytes=format==='rgba32float'?16:format==='rgba16float'?8:4,stride=Math.ceil(output.width*bytes/256)*256,device=this.engine.device;
    const buffer=device.createBuffer({size:stride*output.height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    try{const encoder=device.createCommandEncoder();encoder.copyTextureToBuffer({texture:output.texture},{buffer,bytesPerRow:stride},[output.width,output.height]);device.queue.submit([encoder.finish()]);await buffer.mapAsync(GPUMapMode.READ);this.assertReady();const result=decodeReadback(new Uint8Array(buffer.getMappedRange()),stride,output.width,output.height,format,preserve);buffer.unmap();return result;}finally{buffer.destroy();}
  }
  private clearTargets() {
    if (!this.targets.size) return;
    const encoder = this.engine.device.createCommandEncoder();
    for (const pair of this.targets.values()) for (const target of pair) encoder.beginRenderPass({ colorAttachments: [{ view: target.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] }).end();
    this.engine.device.queue.submit([encoder.finish()]); this.current = 0;
  }
  private releaseTargets() { this.clearMaterials();if(this.output==='UV Grid'&&this.grid)this.material.texture=this.grid; this.retire([...this.targets.values()].flatMap(pair => pair.map(t => t.texture))); this.targets.clear(); }
  private retire(resources: (GPUBuffer | GPUTexture)[]) {
    if (!resources.length) return;
    void (this.gpu?.queue.onSubmittedWorkDone() ?? Promise.resolve()).catch(() => {}).then(() => resources.forEach(r => r.destroy()));
  }
  private releaseMouse() {
    this.releaseAfterFrame = false;
    this.mouse[2] = -Math.abs(this.mouse[2]!);
    this.mouse[3] = -Math.abs(this.mouse[3]!);
    this.dirty = true;
  }
  private bindPointer() {
    const options = { signal: this.lifecycle.signal };
    this.canvas.tabIndex = 0;
    const releaseKeys = () => { this.keyboard.release(); this.dirty = true; };
    this.canvas.addEventListener('keydown', event => {
      if (!this.active?.passes.some(p => p.pass.channels.some(c => c.kind === 'keyboard')) || event.ctrlKey || event.metaKey || event.altKey || event.code === 'Tab') return;
      event.preventDefault(); if (this.keyboard.down(keyboardCode(event))) this.dirty = true;
    }, options);
    window.addEventListener('keyup', event => { if (this.keyboard.up(keyboardCode(event))) this.dirty = true; }, options);
    this.canvas.addEventListener('blur', releaseKeys, options); window.addEventListener('blur', releaseKeys, options);
    let pointer = -1, hold: number | undefined;
    let pending: {x: number; y: number; uv: [number, number]} | undefined;
    const hit = (event: PointerEvent): [number, number] | undefined => {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = (event.clientX - r.left) / r.width, y = (r.bottom - event.clientY) / r.height;
      if (this.mode === 'scene') {
        if (x < 0 || x > 1 || y < 0 || y > 1) return;
        if(this.uv.wire)return;
        const uv=sceneUV(this.mesh.geometry, this.camera, this.lens, this.engine.width / this.engine.height, x, y);
        if(uv)for(const i of [0,1] as const)if(uv[i]<0||uv[i]>1)uv[i]-=Math.floor(uv[i]);
        return uv;
      }
      return [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))];
    };
    const press = ([x, y]: [number, number]) => {
      pending = undefined;
      this.mouse = [x, y, Math.max(1e-7, x), Math.max(1e-7, y)];
      this.releaseAfterFrame = this.pressRendered = false;
      this.dirty = true;
    };
    const finish = (cancel: boolean) => {
      clearTimeout(hold);
      if (this.orbit) this.orbit.enableRotate = true;
      if (!cancel && pending) press(pending.uv);
      if (this.mouse[2]! > 0) {
        // Even a down/up pair between GPU frames must reach the shader once.
        if (!cancel && !this.pressRendered) this.releaseAfterFrame = true;
        else this.releaseMouse();
      }
      pointer = -1;
      pending = undefined;
    };
    this.cancelPointer = () => finish(true);
    window.addEventListener('blur', this.cancelPointer, options);
    this.lifecycle.signal.addEventListener('abort', this.cancelPointer, {once: true});
    this.canvas.addEventListener('pointerdown', event => {
      if (pointer !== -1) { finish(true); return; }
      if (event.button !== 0 || !event.isPrimary) return;
      this.canvas.focus({ preventScroll: true });
      const uv = hit(event);
      if (!uv) return;
      pointer = event.pointerId;
      this.canvas.setPointerCapture(pointer);
      if (this.orbit) this.orbit.enableRotate = false;
      if (!this.orbit || event.shiftKey) { press(uv); return; }
      // A normal drag orbits without touching shader feedback. A steady press
      // or Shift+drag instead owns the material until this pointer is released.
      pending = {x: event.clientX, y: event.clientY, uv};
      hold = window.setTimeout(() => { if (pending) press(pending.uv); }, 180);
    }, options);
    this.canvas.addEventListener('pointermove', event => {
      if (event.pointerId !== pointer) return;
      if (pending) {
        if (Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 4) finish(true);
        return;
      }
      // Leaving the silhouette releases the shader but must not turn the rest
      // of this same drag into an unexpected camera rotation.
      if (this.mouse[2]! <= 0) return;
      const uv = hit(event);
      if (!uv) { this.releaseMouse(); return; }
      [this.mouse[0], this.mouse[1]] = uv;
      this.dirty = true;
    }, options);
    const up = (event: PointerEvent) => { if (event.pointerId === pointer) finish(event.type !== 'pointerup'); };
    this.canvas.addEventListener('pointerup', up, options); this.canvas.addEventListener('pointercancel', up, options); this.canvas.addEventListener('lostpointercapture', up, options);
    document.addEventListener('visibilitychange', () => { this.frameRate.reset();if (document.hidden) releaseKeys(); this.syncSound(); this.syncVideos(); if (document.hidden) this.engine.stop(); else if (this.visible && !this.failed) this.engine.run(); }, options);
  }
  async dispose() {
    if (this.dead) return; this.dead = true; this.gyro.configure(false); this.cameraInput.dispose(); if (this.cameraTexture) this.retire([this.cameraTexture.texture]); await this.sound.dispose(); this.invalidate(); this.engine.stop(); this.lifecycle.abort(); this.orbit?.dispose();
    if (this.errorListener) this.gpu?.removeEventListener('uncapturederror', this.errorListener);
    this.graph?.dispose();this.profiler?.dispose();this.bufferPreviews?.dispose(); this.scene?.destroy(); this.releaseTargets(); if (this.active) this.releasePrepared(this.active);
    await this.gpu?.queue.onSubmittedWorkDone().catch(() => {});
    this.keyboardTexture?.texture.destroy(); this.fallback?.texture.destroy(); this.fallbackCube?.texture.destroy(); this.presentSize?.destroy(); this.engine.destroy();
  }
}
