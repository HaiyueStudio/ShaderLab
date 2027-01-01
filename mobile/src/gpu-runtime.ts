import {attributes} from '../../web/src/meshInfo.js';
import {cameraFrame} from '../../web/src/cameraTrack.js';
import {createSceneExport} from './export-scene';
import {engineScene} from '../../web/src/engineScene.js';
import type {PreviewPolicy} from './preview-policy';
import {sceneUV,sceneHit} from '../../web/src/scenePointer.js';
import {channelSamplers,mipGenerator,sampledCode} from '../../web/src/sampling.js';
import {targetSpec} from '../../shared/dist/domain/bufferSpec.js';
import {animationSignature} from '../../shared/dist/domain/automation.js';
import { NO_GYRO, usesGyro, writeGyro } from '../../shared/dist/domain/gyroscope.js';
import { startGyroscope } from './gyroscope';
import {decodeReadback} from '../../shared/dist/domain/inspection.js';
import {orientPreviewSphere} from '../../shared/dist/domain/previewGeometry.js';
import {PassProfiler} from '../../web/src/gpuProfiler.js';
import {FRAME_BYTES,FRAME_FLOATS,parameterData,type ShaderParameter} from '../../shared/dist/domain/parameters.js';
import type {NativeStudio} from './studio';
import {SpatialRenderer,spatialPipeline,compileRenderPipeline} from '../../web/src/spatialRenderer.js';
import {spatialMode,type SpatialMode} from '../../web/src/spatialShader.js';
import {fitGeometry,drawUVGrid,readMesh,styledMesh,extraMesh,comparison} from '../../web/src/meshTools.js';
import {environmentMap} from '../../web/src/environment.js';
import { DirectionalLight,EnvironmentLight,PbrMaterial,HaiyueEngine, Entity, Camera3D, CartesianTransform3D, SphericalTransform3D, OrbitControl, BasicMaterial, Mesh3D, createSphere3D, createBox3D } from '@haiyue/engine';
import { createTorus3D } from '@haiyue/engine/geometry';
import { NativeVideo } from './video';
import { openCamera } from './camera';
import { LiveCamera } from '../../shared/dist/ports/liveCamera.js';
import { ImageAsset } from '@nativescript/canvas';
import { ImageSource, knownFolders, path } from '@nativescript/core';
import { NativeCanvasTextures } from '@haiyue/native/engine';
import { FrameRate } from '../../shared/dist/views/frame-rate.js';
import { validateProject, usesCurrentFrame, CUBE_FACES, cameraFacing, type ShaderProject, type ShaderPass, type BufferId, type PassId, type ShaderDiagnostic, type PreviewMode, type PreviewMesh } from './project';
import { refreshProjectSources } from '../../web/src/sourceProject.js';
import type { HlslTranslator } from '../../web/src/hlslTypes.js';
import type { WgslTranslator } from '../../web/src/sourceCommon.js';
import { resolveChannelBindings } from '../../web/src/channelBindings.js';
import { PRESENT, wrapShader } from '../../web/src/shaders.js';
import { builtinTexture } from '../../shared/dist/domain/builtinTextures.js';
import { KeyboardState } from '../../web/src/keyboardTexture.js';
import { createSoundRenderer, SoundCompileError, type SoundRenderer } from '../../web/src/sound.js';
type Texture = {
    texture: GPUTexture;
    view: GPUTextureView;
    width: number;
    height: number;
};
type Pipeline = {
    spatial?:SpatialMode;
    samplers: GPUBindGroupEntry[];
    pass: ShaderPass;
    pipeline: GPURenderPipeline;
    layout: GPUBindGroupLayout;
    dimensions: ('2d' | 'cube')[];
    uniform: GPUBuffer;
    group: GPUBindGroup;
};
type PipelineCache = { samplers: GPUBindGroupEntry[]; code: string; common: string; dimensions: string; layout: GPUBindGroupLayout; pipeline: GPURenderPipeline; diagnostics: ShaderDiagnostic[] };
type InputBinding = { views: GPUTextureView[]; group: GPUBindGroup };
export type Prepared = {
    gyro: boolean;extended?:boolean;
    generation: number;
    project: ShaderProject;
    passes: Pipeline[];
    images: Map<string, Texture>;
    videos: Map<string, NativeVideo>;
    soundInputs?: Texture[];
    sound?: SoundRenderer;
    diagnostics: ShaderDiagnostic[];
};
export class NativeCompileError extends Error {
    constructor(readonly diagnostics: ShaderDiagnostic[]) { super(diagnostics.map(d => `${d.pass}:${d.line}:${d.column} ${d.message}`).join('\n')); }
}
/** Product-owned shader graph. Rendering, devices, surface presentation and
 * lifecycle belong to @haiyue/native/engine; no browser DOM is installed. */
/** Optional product experiment: reuse the same shader graph on a GUI texture.
 * It never changes the standalone native editor's presentation path. */
export interface EmbeddedShaderPreview {
    size(): {width:number;height:number};
    output(texture:GPUTexture):void;
}
export class NativeShaderRuntime {
  studio?:NativeStudio;
  private signals=new Float32Array(32);
  private clearedSpectrum=true;
  private touchExtent=[1,1];
  azimuth=0;
  audioInput?:import('./spectrum').AudioInput;
  motion=false;
  smoothing=.25;
  private filtered=new Float32Array(12);
  private baseline=new Float32Array(12);
  simulation?:number[];
  calibrate(){this.baseline.set(this.filtered)}
  resetMotion(){this.baseline.fill(0);this.filtered.fill(0)}
  enableMotion(value:boolean){this.motion=value;this.gyro?.stop();this.gyro=undefined;this.resetMotion();this.syncCamera()}
  canListen(){return !this.dead&&this.captureVisible&&this.playing}
  stopAudio(){
    const a=this.audioInput;this.audioInput=undefined;
    if(!a)return;
    try{a.source.stop?.()}catch(e){console.warn('音频输入停止失败',e)}
    if(!this.dead)this.invalidateInput()
  }
  private sampleInputs(time:number){
    const out=this.signals;out.fill(0);
    if(this.motion){
      this.gyro?.motion?.(out);
      for(let i=0;i<11;i++){
        this.filtered[i]+=this.smoothing*(out[i]!-this.filtered[i]!);
        out[i]=this.filtered[i]!-this.baseline[i]!
      }
    }
    if(this.simulation)out.set(this.simulation,4);
    this.studio?.pointer.write(out,this.touchExtent[0]!,this.touchExtent[1]!);
    out[3]=this.pencil===undefined?0:1+this.pencil;out[7]=this.azimuth;
    if(this.audioInput&&!this.studio?.replay&&!this.studio?.frozen){
        const bins=this.audioInput.frame(time,out);
        this.device.queue.writeBuffer(this.gestureBuffer!,144,bins);
        this.clearedSpectrum=false;
    }else if(!this.clearedSpectrum){
        this.device.queue.writeBuffer(this.gestureBuffer!,144,new Float32Array(1024));
        this.clearedSpectrum=true;
    }
    return out
  }
  pencil?:number;
  private gestureBuffer?:GPUBuffer;
  private gestureData=new Float32Array(4);
  private lighting?:EnvironmentLight;
  private pbr?:PbrMaterial;
  private sky?:GPUTexture;
  private skySource?:ArrayBuffer|string;
  private keyLight?:DirectionalLight;
  private shapeCache=new Map<string,ReturnType<typeof readMesh>>();
  private baseMesh(name:PreviewMesh){
    if(this.studio?.useModel!==false&&this.shape)return this.shape;
    const extra=this.studio?.view?.shape;
    if(!extra)return this.geometry[name];
    if(!this.shapeCache.has(extra))this.shapeCache.set(extra,extra==='compare'?comparison([this.geometry.box,this.geometry.sphere,this.geometry.torus]):extraMesh(extra));
    return this.shapeCache.get(extra)!;
  }
    private spatialRenderer?:SpatialRenderer;
    private spatial?:SpatialMode;
    private shape?:ReturnType<typeof readMesh>;
  private modelSource?:ArrayBuffer;
  syncView(){
    const s=this.studio;if(!s||this.mode!=='scene')return;
    const {radius,theta,phi}=this.camera;
    if(s.view&&this.camera.target&&s.view.target.some((v,i)=>v!==this.camera.target[i])){
      s.view.target=Array.from(this.camera.target);s.camera={radius,theta,phi};return true;
    }
    if(s.camera.radius!==radius||s.camera.theta!==theta||s.camera.phi!==phi){s.camera={radius,theta,phi};return true}
  }
  private exportGeometry?:ReturnType<typeof readMesh>;
  get volumeOutput(){return this.spatial==='volume'}
    get spatialOutput(){return !!this.spatial}
  applyStudio(){
    const s=this.studio;if(!s||(!this.mesh&&!this.detached))return;
    const {radius,theta,phi}=s.camera;
    const view=s.view;
    if(view?.target)this.camera.setTarget(view.target[0],view.target[1],view.target[2]);
    (this.lens??this.fallbackLens).fov=(view?.fov??45)*Math.PI/180;
    const shape=s.model===this.modelSource?this.shape:s.model?readMesh(s.model):undefined;
    const source=s.sky??view?.skyPreset;
    if(this.skySource!==source){
      const prev=this.sky;
      this.sky=source?environmentMap(this.device,typeof source==='string'?source:new Uint8Array(source)):undefined;
      this.skySource=source;
      if(prev)this.releaseAfterGpu(()=>prev.destroy());
    }
    if(this.detached){
      this.camera.set(radius,theta,phi);
      this.shape=shape;this.modelSource=s.model;
      const base=this.baseMesh(this.selectedMesh);
      this.exportGeometry=styledMesh(base,this.spatial?{...s.uv,wire:false}:s.uv,view?.options,this.exportGeometry);
      this.dirty=true;
      return;
    }

    this.shape=shape;this.modelSource=s.model;
    this.camera.set(radius,theta,phi);
    const pbr=view?.output?.startsWith('PBR')??!!this.sky;
    if(pbr&&!this.keyLight){
      this.keyLight=new DirectionalLight({direction:[-.6,-1,-1],intensity:3});
      this.scene.add(new Entity('Key').addComponent(this.keyLight));
    }
    if(this.keyLight&&view){
      this.keyLight.direction=view.direction as [number,number,number];
      this.keyLight.intensity=view.intensity;
      this.keyLight.color=[1,3,5].map(i=>parseInt(view.color.slice(i,i+2),16)/255) as [number,number,number];
    }
    if((this.sky||pbr)&&!this.lighting){
      this.lighting=new EnvironmentLight({intensity:0});
      this.scene.add(new Entity('Environment').addComponent(this.lighting));
      this.pbr=new PbrMaterial({metallic:0,roughness:.6});
    }
    if(this.lighting){
      this.lighting.diffuseTexture=this.lighting.specularTexture=this.sky??null;
      this.lighting.intensity=this.sky?s.intensity:0;
    }
    this.syncCamera();
    if(view&&this.scene?.render3DSystem)engineScene(this.scene,this.keyLight,view.options);
    this.mesh.material=pbr?this.pbr!:this.material;
    // Mesh switches do not require recompiling the shader graph.
    this.setMode(this.mode,this.selectedMesh);
    this.dirty=true;
  }
  private parametersData=new Float32Array(32);
  setParameters(parameters:readonly ShaderParameter[]=[]){this.parametersData=parameterData(parameters);if(this.active)this.active.project.parameters=JSON.parse(JSON.stringify(parameters));this.dirty=true;this.requestFrame();}
    profiler!:PassProfiler;
  private offscreenRendering=false;
  private exportSize:{width:number;height:number}|undefined;
  setExportSize(size:{width:number;height:number}|undefined){this.exportSize=size;this.dirty=true;}
  private feedbackSources = new Set<PassId>();
  seek(seconds:number,fps=30){
    this.setPlaying(false);
    this.resetClock();
    const resized=this.resize();
    // Every pass overwrites the next slot. Only prior-frame readers need a clear.
    if(!resized && this.feedbackSources.size){
      const encoder=this.device.createCommandEncoder();
      for(const id of this.feedbackSources){
        const old=this.targets.get(id)?.[this.current];
        if(old)encoder.beginRenderPass({colorAttachments:[{view:old.view,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]}).end();
      }
      this.device.queue.submit([encoder.finish()]);
    }
    this.time=seconds;this.frame=Math.round(seconds*fps)
    this.offscreenRendering=true
    try{this.render(0)}finally{this.offscreenRendering=false;this.requestFrame()}
  }
  renderExportFrame(index:number,fps:number){
    if(index===0||index!==this.frame)this.reset();
    this.drawOffscreen(index===0?0:1/fps,index);
  }
  renderLiveFrame(fps:number){this.drawOffscreen(1/fps);}
  private drawOffscreen(delta:number,index?:number){
    this.setPlaying(false);this.offscreenRendering=true;
    try{this.stepPending=true;this.render(delta,index);}finally{this.offscreenRendering=false;}
  }
    private pendingGpuWork=0;
    get hasPendingGpuWork(){return this.pendingGpuWork>0;}
    private active?: Prepared;
    private readonly pipelineCache = new Map<PassId, PipelineCache>();
    private cameraTexture?: Texture;
    private cameraTime = 0;
    private gyro?: ReturnType<typeof startGyroscope>;
    private captureVisible = true;
    private cameraInput = new LiveCamera(openCamera, () => { this.dirty = true; this.requestFrame(); }, message => this.onCameraError?.(message));
    onCameraError?: (message: string) => void;
    private generation = 0;
    private targets = new Map<PassId, [
        Texture,
        Texture
    ]>();
    private current = 0;
    private width = 0;
    private height = 0;
    private frame = 0;
    private time = 0;
    private dirty = true;
    private stepPending = false;
    private sampler!: GPUSampler;
    private mips?:ReturnType<typeof mipGenerator>;
    private frameLayout!: GPUBindGroupLayout;
    private emptyLayout!: GPUBindGroupLayout;
    private emptyGroup!: GPUBindGroup;
    private presenter!: GPURenderPipeline;
    private presentSize!: GPUBuffer;
    // Bounded ping-pong caches: reused views keep their bindings; resizing or
    // replacing a video/camera texture replaces the corresponding slot.
    private inputBindings = new WeakMap<Pipeline, (InputBinding | undefined)[]>();
    private presentBindings = new WeakMap<GPUTextureView, GPUBindGroup>();
    private readonly uniformData = new Float32Array(FRAME_FLOATS);
    private readonly presentData = new Float32Array(4);
    private readonly noOffsets = new Uint32Array(0);
    private grid?:Texture;
    private gridTexture(){
      if(this.grid)return this.grid.texture;
      const raster=new NativeCanvasTextures(this.device);
      try{
        const canvas=raster.createCanvas2D(512,512),ctx=canvas.getContext('2d');
        if(!ctx)throw Error('无法创建 UV 网格');
        drawUVGrid(ctx);
        const pixels=raster.readAtlasPixels(canvas);
        this.grid=this.texture(512,512,'rgba8unorm-srgb');
        this.device.queue.writeTexture({texture:this.grid.texture},pixels,{bytesPerRow:2048},[512,512]);
        return this.grid.texture;
      }finally{raster.dispose()}
    }
    private black!: Texture;
    private cube!: Texture;
    private keys!: Texture;
    readonly keyboard = new KeyboardState();
    private mouse = [0, 0, 0, 0];
    private lens!:Camera3D;
    private fallbackLens={near:.05,far:400,fov:Math.PI/4};
    private hold?:ReturnType<typeof setTimeout>;
    private pendingHit?:{x:number;y:number;uv:[number,number]};
    private pressPending=false;
    private releaseAfterFrame=false;
    private touchId: number | null = null;
    private camera = new SphericalTransform3D({ radius: 3.6, theta: .45, phi: 1.25 });
    private material = new BasicMaterial({ blending: 'none' });
    private modelTransform?:CartesianTransform3D;
    fitModel(){return fitGeometry(this.mesh.geometry,this.lens.fov,this.engine.width/this.engine.height)}
    private mesh!: Mesh3D;
    private scene!: ReturnType<HaiyueEngine['createScene']>;
    private orbit?: OrbitControl;
    private geometry = {
        sphere: orientPreviewSphere(createSphere3D({ radius: 1, widthSegments: 40, heightSegments: 24 })),
        box: createBox3D({ width: 1.6, height: 1.6, depth: 1.6 }),
        torus: createTorus3D({ radius: .85, tube: .32, radialSegments: 24, tubularSegments: 40 }),
    };
    private dead = false;
    playing = true;
    mode: PreviewMode = 'canvas';
    private selectedMesh: PreviewMesh = 'sphere';
    viewed: PassId = 'image';
    readonly bufferFormat: 'rgba32float' | 'rgba16float';
    onFrame?: () => void;
    private frameRate = new FrameRate();
    /** Baseline switch for controlled experiments; production keeps reuse enabled. */
    optimizeFrameWork = true;
    private keyboardVersion = -1;
    private presentedWidth = -1;
    private presentedHeight = -1;
    private uploadKeyboard() {
        const version = this.keyboard.version;
        if (this.optimizeFrameWork && version === this.keyboardVersion) return false;
        this.device.queue.writeTexture({ texture: this.keys.texture }, this.keyboard.pixels(), { bytesPerRow: 1024 }, [256, 3]);
        this.keyboardVersion = version;
        return true;
    }
    private updatePresentSize() {
        const width = this.engine.width, height = this.engine.height;
        if (this.optimizeFrameWork && width === this.presentedWidth && height === this.presentedHeight) return false;
        this.presentData[0] = width; this.presentData[1] = height;
        this.device.queue.writeBuffer(this.presentSize, 0, this.presentData);
        this.presentedWidth = width; this.presentedHeight = height;
        return true;
    }
    private submitCommands(encoder: GPUCommandEncoder) { this.device.queue.submit([encoder.finish()]);this.profiler.submitted(); }

    constructor(readonly engine: HaiyueEngine, readonly requestFrame: () => void, private readonly orbitTarget: HTMLCanvasElement, private readonly hlsl?: HlslTranslator, private readonly embedded?: EmbeddedShaderPreview, private readonly wgsl?: WgslTranslator) { this.bufferFormat = engine.device.features.has('float32-filterable') ? 'rgba32float' : 'rgba16float'; }
    private get device() { return this.engine.device; }
    private subscribed = false;
    policy?:PreviewPolicy;
    private liveScale=1;
    private readonly onUpdate = ({detail}:{detail:{delta:number}}) => this.render(detail.delta / 1000);
    private watchPass?:PassId;
    private detached=false;
    async isolated<T>(project:ShaderProject,run:(r:NativeShaderRuntime)=>Promise<T>,watchPass?:PassId){
      const r=new NativeShaderRuntime(this.engine,this.requestFrame,this.orbitTarget,this.hlsl,undefined,this.wgsl);
      this.pendingGpuWork++;this.requestFrame();
      try{
        r.detached=true;r.watchPass=watchPass;r.playing=false;r.captureVisible=false;
        if(!await r.initialize()||this.dead)throw Error('预览已关闭');
        await r.compile(project);
        if(this.dead)throw Error('预览已关闭');
        return await run(r);
      }finally{r.dispose();this.pendingGpuWork--;this.requestFrame();}
    }
    async initialize() {
        if (this.dead) return false;
        const d = this.device;
        const createGestureBuffer=()=>d.createBuffer({size:4240,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
        this.profiler=new PassProfiler(d,false); // Native bridge timestamp sampling is opt-in only after device qualification.
        this.sampler = d.createSampler({ minFilter: 'linear', magFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
        this.frameLayout = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT|GPUShaderStage.VERTEX, buffer: { type: 'uniform', minBindingSize: FRAME_BYTES } }] });
        this.emptyLayout = d.createBindGroupLayout({ entries: [] });
        this.emptyGroup = d.createBindGroup({ layout: this.emptyLayout, entries: [] });
        this.black = this.texture(1, 1, 'rgba8unorm');
        d.queue.writeTexture({ texture: this.black.texture }, new Uint8Array([0, 0, 0, 255]), {}, [1, 1]);
        this.cube = this.texture(1, 1, 'rgba8unorm', true);
        for (let z = 0; z < 6; z++)
            d.queue.writeTexture({ texture: this.cube.texture, origin: [0, 0, z] }, new Uint8Array([0, 0, 0, 255]), {}, [1, 1]);
        this.keys = this.texture(256, 3, 'rgba8unorm');
        if(this.detached){this.gestureBuffer=createGestureBuffer();return true;}
        const module = d.createShaderModule({ code: PRESENT });
        const presenter = await d.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'hy_vertex' }, fragment: { module, entryPoint: 'hy_present', targets: [{ format: this.engine.format }] }, primitive: { topology: 'triangle-list' } }).catch(error=>{
            if (this.dead) return null;
            throw error;
        });
        if (this.dead || !presenter) return false;
        this.gestureBuffer=createGestureBuffer();
        this.presenter = presenter;
        this.presentSize = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const camera = new Entity('ShaderLab camera').addComponent(this.camera).addComponent(this.lens=new Camera3D({ near: .05, far: 400, fov: Math.PI / 4 }));
        this.scene = this.engine.createScene({ camera, render3D: { toneMapping: 'none' }, render2D: false, gui: false, view: { clearColor: this.engine.clearColor } });
        this.mesh = new Mesh3D(this.geometry.sphere, this.material);
        this.scene.add(new Entity('ShaderLab material').addComponent(this.modelTransform=new CartesianTransform3D()).addComponent(this.mesh));
        this.engine.switchScene(null);
        this.engine.on('update',this.onUpdate);
        this.subscribed = true;
        return true;
    }
    private texture(width: number, height: number, format: GPUTextureFormat, cube = false, mip=false): Texture {
        // Only BasicMaterial samples the sRGB view. The shader and Canvas use the raw view.
        const display = format === 'rgba8unorm-srgb';
        const texture = this.device.createTexture({ size: [width, height, cube ? 6 : 1], mipLevelCount:mip?1+Math.floor(Math.log2(Math.max(width,height))):1, format, viewFormats: display ? ['rgba8unorm'] : [],
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
        return { texture, view: texture.createView({ format: display ? 'rgba8unorm' : format, dimension: cube ? 'cube' : '2d' }), width, height };
    }
    async uploadImages(sources:string[], mip=false){
        let result:Texture|undefined;
        try{
          for(const [z,url] of sources.entries()){
            const image=await this.image(url);
            result??=this.texture(image.width,image.height,'rgba8unorm',sources.length===6,mip);
            if(result.width!==image.width||result.height!==image.height)throw Error('立方贴图尺寸不一致');
            this.device.queue.writeTexture({texture:result.texture,origin:[0,0,z]},image.pixels,{bytesPerRow:image.width*4},[image.width,image.height]);
            if(result.texture.mipLevelCount>1)(this.mips??=mipGenerator(this.device))(result.texture,z);
          }
          if(!result)throw Error('缺少图片');
          return {...result,cube:sources.length===6,owned:true};
        }catch(e){result?.texture.destroy();throw e;}
    }
    captureSurface?:()=>string;
    orbitFrame(view:{radius:number;theta:number;phi:number},cycle:number){
        this.camera.set(view.radius,view.theta+Math.PI*2*cycle,view.phi);
    }
    async capture(){
        if(this.mode!=='scene'||this.spatial)return this.readImage();
        const url=await new Promise<string>((resolve,reject)=>{
            const clean=()=>{clearTimeout(timer);this.engine.off('after-update',finish)};
            const finish=()=>{clean();try{
                const data=this.captureSurface?.();
                if(!data?.startsWith('data:image/'))throw Error('设备不支持读取场景画面');
                resolve(data)
            }catch(e){reject(e)}};
            const timer=setTimeout(()=>{clean();reject(Error('请先显示预览画布，再截取场景'))},5000);
            this.engine.on('after-update',finish);this.requestFrame()
        });
        return this.image(url)
    }
    async image(source: string): Promise<{
        width: number;
        height: number;
        pixels: Uint8Array;
    }> {
        const image = new ImageAsset();
        if (source.startsWith('data:image/')) {
            const decoded = ImageSource.fromBase64Sync(source.slice(source.indexOf(',') + 1));
            if (!decoded)
                throw Error('无法解码图片');
            if (!image.loadFromNativeSync(decoded.ios ?? decoded.android))
                throw Error('图片原生解码失败');
        }
        else {
            await image.fromFile(source);
        }
        const width = Number(image.width), height = Number(image.height);
        if (!width || !height || Math.max(width, height) > 4096)
            throw Error('无效图片尺寸，最大 4096 像素');
        const raster = new NativeCanvasTextures(this.device);
        try {
            const canvas = raster.createCanvas2D(width,height),ctx=canvas.getContext('2d');
            if(!ctx)throw Error('原生图片读取不可用');
            ctx.drawImage(image as unknown as CanvasImageSource,0,0);
            return {width,height,pixels:raster.readAtlasPixels(canvas).slice()};
        } finally {raster.dispose();}
    }
    async prepare(project: ShaderProject): Promise<Prepared> {
        let snapshot: ShaderProject;
        try { snapshot = validateProject(project); }
        catch (error) {
            // An invalid newer request must still invalidate older prepared work.
            ++this.generation; throw error;
        }
        return this.prepareOwnedSnapshot(snapshot);
    }
    /** Internal ownership hand-off from ShaderApplication's independent,
     * normalized compile snapshot. The caller must not reuse this snapshot.
     * External/imported projects must use prepare(), which validates and copies. */
    async prepareOwnedSnapshot(snapshot:ShaderProject):Promise<Prepared>{
        this.pendingGpuWork++;this.requestFrame();
        try{return await this.prepareSnapshot(snapshot);}finally{this.pendingGpuWork--;this.requestFrame();}
    }
    private async prepareSnapshot(snapshot: ShaderProject): Promise<Prepared> {
        const live=()=>{if(this.dead)throw Error('预览会话已失效。');};
        live();
        const generation = ++this.generation;
        const next: Prepared = { gyro: usesGyro(snapshot),extended:[snapshot.common,...snapshot.passes.map(p=>p.code)].some(code=>/\b(i(?:Accelerometer|Gravity|Orientation|Touches|TouchCount|PencilAzimuth|AudioBands|AudioLevel|Beat|BeatPhase)|audio(?:FFT|Wave))\b/.test(code)), generation, project: snapshot, passes: [], images: new Map(), videos: new Map(), diagnostics: await refreshProjectSources(snapshot, this.hlsl, this.wgsl) };
        live();
        if (next.diagnostics.length)
            throw new NativeCompileError(next.diagnostics);
        try {
            for (const pass of snapshot.passes.filter(p => p.enabled)) {
                const binding = resolveChannelBindings(pass, snapshot.common);
                next.diagnostics.push(...binding.diagnostics);
                if (binding.diagnostics.some(d => d.severity === 'error'))
                    continue;
                const targetFormat=pass.id===this.watchPass?this.bufferFormat:targetSpec(pass,1,1,this.bufferFormat).format;
                if (targetFormat==='rgba16float' && pass.target?.format!=='rgba16float')
                    next.diagnostics.push({ pass: pass.id, severity: 'warning', line: 1, column: 1, message: '设备未启用 32 位浮点过滤，反馈使用 16 位格式。依赖高精度历史数据的效果可能不同。' });
                // Resolution changes need new targets, not another shader module
                // or pipeline. Keep only the latest successful variant per pass.
                const spatial=pass.id==='image'&&pass.code?.includes('@shaderlab')&&!pass.code.startsWith('// @haiyue-hlsl-module')?spatialMode(pass.code):undefined;
                if(spatial)this.spatialRenderer??=new SpatialRenderer(this.device,this.engine);
                const dimensionsKey = JSON.stringify([binding.dimensions,targetFormat,pass.sampling,animationSignature(snapshot.parameters)]), cached = this.pipelineCache.get(pass.id);
                if (cached && cached.code === pass.code && cached.common === snapshot.common && cached.dimensions === dimensionsKey) {
                    next.diagnostics.push(...cached.diagnostics.map(d => ({ ...d })));
                    const uniform = this.device.createBuffer({ size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
                    next.passes.push({ spatial,pass, samplers:cached.samplers, pipeline: cached.pipeline, layout: cached.layout, dimensions: binding.dimensions, uniform, group: this.device.createBindGroup({ layout: this.frameLayout, entries: [{ binding: 0, resource: { buffer: uniform } }] }) });
                    continue;
                }
                const diagnosticStart = next.diagnostics.length;
                const nativeModule=pass.code.startsWith('// @haiyue-hlsl-module');
                const custom=!nativeModule&&pass.sampling?.some(Boolean);
                if(nativeModule&&pass.sampling?.some(Boolean))next.diagnostics.push({pass:pass.id,line:1,column:1,severity:'warning',message:'HLSL / Slang · 使用默认纹理采样'});
                const samplers=custom?channelSamplers(this.device,pass):[];
                const layout = this.device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }, ...binding.dimensions.map((viewDimension, i) => ({ binding: i + 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' as const, viewDimension } })),...samplers.map(({binding})=>({binding,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering' as const}})),{binding:9,visibility:GPUShaderStage.FRAGMENT|GPUShaderStage.VERTEX,buffer:{type:"uniform",minBindingSize:4240}}] });
                const wrapped = wrapShader(pass, snapshot.common, snapshot.parameters,0,"native");
                this.device.pushErrorScope('validation');
                const module = this.device.createShaderModule({ label: 'ShaderLab.' + pass.id, code: custom?sampledCode(wrapped.code,pass):wrapped.code });
                const scope = this.device.popErrorScope();
                const info = await module.getCompilationInfo(), error = await scope;
                live();
                next.diagnostics.push(...info.messages.map(m => ({ ...wrapped.sourceLocation(m.lineNum), column: m.linePos || 1, severity: m.type, message: m.message })));
                if (error && !info.messages.some(m => m.type === 'error'))
                    next.diagnostics.push({ pass: pass.id, severity: 'error', line: 1, column: 1, message: error.message });
                if (error || info.messages.some(m => m.type === 'error'))
                    continue;
                try {
                    const pipeline = await compileRenderPipeline(this.device,{ layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, spatial?this.spatialRenderer!.layout:this.emptyLayout, layout] }),
                     ...(spatial?spatialPipeline(module):{vertex:{module,entryPoint:'hy_vertex'}}),
                     fragment:{module,entryPoint:'hy_fragment',targets:[{format:spatial==='volume'?'rgba16float':targetFormat}]} });
                    live();
                    const uniform = this.device.createBuffer({ size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
                    next.passes.push({ spatial,pass, samplers, pipeline, layout, dimensions: binding.dimensions, uniform, group: this.device.createBindGroup({ layout: this.frameLayout, entries: [{ binding: 0, resource: { buffer: uniform } }] }) });
                    if (!this.dead && generation === this.generation) this.pipelineCache.set(pass.id, { samplers, code: pass.code, common: snapshot.common, dimensions: dimensionsKey, layout, pipeline, diagnostics: next.diagnostics.slice(diagnosticStart).map(d => ({ ...d })) });
                }
                catch (error) {
                    if(this.dead)throw error;
                    next.diagnostics.push({ pass: pass.id, severity: 'error', line: 1, column: 1, message: String(error) });
                }
            }
            if (next.diagnostics.some(d => d.severity === 'error'))
                throw new NativeCompileError(next.diagnostics);
            const enabled = [...snapshot.passes, snapshot.sound].filter(p => p.enabled), channels = enabled.flatMap(p => p.channels);
            const used = new Set(channels.flatMap(c => c.kind === 'image' || c.kind === 'cubemap' || c.kind === 'video' ? [c.assetId] : []));
            const sources = [...snapshot.assets.filter(a => used.has(a.id)), ...new Set(channels.flatMap(c => c.kind === 'builtin' ? [c.texture] : []))].map(source => typeof source === 'string' ? { id: 'builtin:' + source, dataUrl: path.join(knownFolders.currentApp().path, 'assets', builtinTexture(source).file), kind: 'image' as const } : source);
            const mipAssets=new Set(snapshot.passes.filter(p=>p.enabled).flatMap(p=>p.channels.flatMap((c,i)=>
                !p.sampling?.[i]?[]:c.kind==='builtin'?['builtin:'+c.texture]:c.kind==='image'||c.kind==='cubemap'?[c.assetId]:[])));
            for (const source of sources) {
                if (source.kind === 'video') {
                    const video = new NativeVideo(source.dataUrl, source.id + '-' + generation);
                    next.videos.set(source.id, video);
                    this.videoFrame(next, source.id, video, 0);
                    continue;
                }
                const texture=await this.uploadImages(source.kind==='cubemap'?CUBE_FACES.map(face=>source.faces[face]):[source.dataUrl],mipAssets.has(source.id));
                next.images.set(source.id,texture);
                live();
                if(source.kind==='cubemap'&&texture.width!==texture.height)throw Error('立方体贴图需为正方形');
            }
            if (snapshot.sound.enabled) {
                const inputs = this.inputs(next, snapshot.sound, 0, resolveChannelBindings(snapshot.sound, snapshot.common).dimensions);
                next.soundInputs = inputs;
                next.sound = await createSoundRenderer(this.device, snapshot, inputs, this.sampler);
                live();
            }
            return next;
        }
        catch (error) {
            this.release(next,this.dead);
            if (error instanceof SoundCompileError)
                throw new NativeCompileError(error.diagnostics);
            throw error;
        }
    }
    commit(next: Prepared) {
        if (this.dead || next.generation !== this.generation) throw Error('预览会话已失效。');
        const old = this.active;
        if (!old || cameraFacing(old.project) !== cameraFacing(next.project)) {
            if(this.cameraTexture){const texture=this.cameraTexture.texture;this.releaseAfterGpu(()=>texture.destroy());}
            this.cameraTexture = undefined; this.cameraTime = 0;
        }
        this.feedbackSources.clear();
        for(const {pass} of next.passes)for(const channel of pass.channels){
          if(channel.kind==='buffer'&&!usesCurrentFrame(pass.id,channel.pass))this.feedbackSources.add(channel.pass);
        }
        this.spatial=next.passes.find(p=>p.spatial)?.spatial;
        if(!this.spatial)this.spatialRenderer?.releaseMesh();
        this.active = next;this.parametersData=parameterData(next.project.parameters); this.reset(); this.setMode(next.project.preview.mode, next.project.preview.mesh);
        this.syncCamera();
        if (old) this.release(old);
    }
    releasePrepared(next: Prepared) { this.release(next); }
    /** Compatibility entry for GPU regression tools. Editor uses the shared two-phase flow. */
    async compile(project: ShaderProject) {
        const next = await this.prepare(project);
        if (this.dead || next.generation !== this.generation) { this.release(next); return { stale: true, diagnostics: next.diagnostics }; }
        try { this.commit(next); return { stale: false, diagnostics: next.diagnostics }; }
        catch (error) { this.release(next); throw error; }
    }
    private inputs(prepared: Prepared, pass: {
        id: PassId | 'sound';
        channels: ShaderPass['channels'];
    }, next: number, dimensions: ('2d' | 'cube')[]) { return pass.channels.map((c, i) => c.kind === 'camera' ? this.cameraTexture ?? this.black : c.kind === 'keyboard' ? this.keys : c.kind === 'buffer' ? this.targets.get(c.pass)?.[usesCurrentFrame(pass.id as PassId, c.pass) ? next : this.current] ?? this.black : c.kind === 'builtin' ? prepared.images.get('builtin:' + c.texture) ?? this.black : c.kind === 'image' || c.kind === 'cubemap' || c.kind === 'video' ? prepared.images.get(c.assetId) ?? this.black : dimensions[i] === 'cube' ? this.cube : this.black); }
    private bindInputs(compiled: Pipeline, inputs: Texture[], slot: number): GPUBindGroup {
        let slots = this.inputBindings.get(compiled);
        if (!slots) { slots = []; this.inputBindings.set(compiled, slots); }
        const cached = slots[slot];
        if (cached && inputs.every((input, i) => cached.views[i] === input.view)) return cached.group;
        const views = inputs.map(input => input.view);
        const group = this.device.createBindGroup({ layout: compiled.layout, entries: [{ binding: 0, resource: this.sampler }, ...views.map((view, i) => ({ binding: i + 1, resource: view })),...compiled.samplers,{binding:9,resource:{buffer:this.gestureBuffer!}}] });
        slots[slot] = { views, group };
        return group;
    }
    private bindOutput(output: Texture): GPUBindGroup {
        let group = this.presentBindings.get(output.view);
        if (!group) {
            group = this.device.createBindGroup({ layout: this.presenter.getBindGroupLayout(0), entries: [{ binding: 0, resource: output.view }, { binding: 1, resource: this.sampler }, { binding: 2, resource: { buffer: this.presentSize } }] });
            this.presentBindings.set(output.view, group);
        }
        return group;
    }
    private videoFrame(prepared: Prepared, id: string, video: NativeVideo, time: number) {
        const image = video.at(time);
        if (!image)
            return;
        prepared.images.set(id, this.uploadFrame(image, prepared.images.get(id)));
    }
    private uploadFrame(image: ImageAsset, target?: Texture): Texture {
        const width = Number(image.width), height = Number(image.height);
        if (!width || !height || Math.max(width, height) > 4096)
            throw Error('视频帧尺寸无效');
        const raster = new NativeCanvasTextures(this.device);
        try {
            const canvas = raster.createCanvas2D(width, height), ctx = canvas.getContext('2d');
            if (!ctx)
                throw Error('原生视频帧读取不可用');
            ctx.drawImage(image as unknown as CanvasImageSource, 0, 0);
            const pixels = raster.readAtlasPixels(canvas);
            if (!target || target.width !== width || target.height !== height) {
                const old = target;
                target = this.texture(width, height, 'rgba8unorm');
                if (old)
                    this.releaseAfterGpu(()=>old.texture.destroy());
            }
            this.device.queue.writeTexture({ texture: target.texture }, pixels, { bytesPerRow: width * 4 }, [width, height]);
            return target;
        }
        finally {
            raster.dispose();
        }
    }
    private resize() { if (!this.active)
        return; const size = this.exportSize ?? this.embedded?.size() ?? {width:this.engine.width,height:this.engine.height}; if(!this.exportSize&&!this.studio?.recording&&this.playing){
          // Avoid destroying simulation history on transient automatic quality changes.
          if(!this.feedbackSources.size||!this.targets.size||!this.policy?.preserveFeedback)
            this.liveScale=this.policy?.scale??1;
        }
        const mesh=this.studio?.useModel?this.shape:undefined;
        const complexity=mesh?(mesh.positions.length/3*184+(mesh.indices?.length??0)*15):0;
        const ceiling=complexity>80*1048576?.5:complexity>48*1048576?.75:1;
        const scale = this.exportSize ? 1 : Math.min(ceiling,this.liveScale,this.active.project.preview.scale); const factor = this.detached&&this.exportSize?1:Math.min(scale, 1280 / Math.max(size.width, size.height), Math.sqrt(786432 / (size.width * size.height))); const width = Math.max(1, Math.floor(size.width * factor)), height = Math.max(1, Math.floor(size.height * factor)); if (width === this.width && height === this.height && this.targets.size)
        return; this.clearTargets(); this.width = width; this.height = height;
        for (const {pass} of this.active.passes) {
            const spec=targetSpec(pass,width,height,this.bufferFormat);
            const format=pass.id===this.watchPass?this.bufferFormat:pass.id==='image'&&!this.embedded?'rgba8unorm-srgb':spec.format;
            this.targets.set(pass.id, [this.texture(spec.width,spec.height,format),this.texture(spec.width,spec.height,format)]);
        }
        if(!this.policy || this.exportSize || this.feedbackSources.size){
          this.frame=0; this.time=0;
          if(this.studio)this.studio.cursor=-1;
        }
        this.dirty=true;
        return true;
    }
    playRate=1;
    private spatialMesh(){
      const base=this.baseMesh(this.selectedMesh);
      return this.exportGeometry??this.mesh?.geometry??base;
    }
    private render(delta: number, exportIndex?: number) {
        if (!this.active || this.dead)
            return;
        if(this.studio?.recording&&this.studio.pendingHits?.size>=8)return;
        const resized=this.resize();
        if(this.spatial&&this.spatialRenderer!.changed(this.camera,this.lens??this.fallbackLens,this.spatialMesh()))this.dirty=true;
        const step=this.playing&&this.policy&&!this.offscreenRendering
            ?this.policy.tick(delta,!!resized||this.stepPending||!this.frame||this.pressPending||this.releaseAfterFrame):delta;
        const advance = (this.playing && step!==undefined) || this.stepPending;
        this.stepPending = false;
        let pendingEncoder: GPUCommandEncoder | undefined;
        if (advance || (this.dirty&&step!==undefined)) {
            const dt = exportIndex!==undefined ? delta : advance ? Math.min(.1, Math.max(0, step??0))*(this.offscreenRendering?1:this.playRate) : 0;
            if(exportIndex!==undefined) {
                this.frame=exportIndex;
                this.time=exportIndex*delta;
            } else if (this.frame > 0) this.time += dt;
            for (const [id, video] of this.active.videos)
                this.videoFrame(this.active, id, video, this.time);
            const motion=this.studio?.view;
            if(motion&&motion.options.clip>=0){
              const model=this.exportGeometry??this.mesh?.geometry;
              if(model)attributes.get(model)?.play?.(this.time);
            }
            if(motion?.path){
              const v=cameraFrame(motion.path,this.time);
              this.camera.set(v[0],v[1],v[2]);(this.lens??this.fallbackLens).fov=v[3]*Math.PI/180;
            }else if(motion?.spin)this.camera.theta=exportIndex!==undefined?this.studio!.camera.theta+this.time*motion.spin*Math.PI/180:this.camera.theta+dt*motion.spin*Math.PI/180;
            const camera = this.cameraInput.read();
            if (camera) {
                try { this.cameraTexture = this.uploadFrame(camera.image, this.cameraTexture); this.cameraTime = camera.time; }
                finally { camera.release(); }
            }
            const encoder = this.device.createCommandEncoder();
            const sensor=this.gyro?.read()??NO_GYRO;
            if(motion?.gyroCamera&&!this.offscreenRendering&&!motion.path){
              const o=motion.options,axis=o.gyroAxis;
              if(axis!==2)this.camera.theta+=((axis===3?sensor[0]:sensor[1])-this.gyroBias[axis===3?0:1]!)*dt*o.gyroX;
              if(axis!==1)this.camera.phi=Math.min(Math.PI-.02,Math.max(.02,this.camera.phi+((axis===3?sensor[1]:sensor[0])-this.gyroBias[axis===3?1:0]!)*dt*o.gyroY));
            }
            const extra=this.studio&&this.gestureBuffer&&(this.active.extended||this.studio.recording||this.audioInput||this.motion||this.simulation||!this.clearedSpectrum)?this.sampleInputs(this.time):undefined;
            const hit=this.spatial&&!this.studio?.frozen&&!(this.studio?.replay&&this.studio.track.length)
              ?this.spatialRenderer!.pick(this.camera,this.lens??this.fallbackLens,this.spatialMesh(),this.width/this.height):undefined;
            const recorder=this.studio?.recording?this.studio:undefined;
            const priorFrames=recorder?.track?.length??0;
            const sample=this.studio?.sample(this.time,this.mouse.slice(),sensor,this.keyboard,this.offscreenRendering,extra,hit);
            if(this.active.extended&&this.gestureBuffer)this.device.queue.writeBuffer(this.gestureBuffer,16,sample?.signals??this.signals.fill(0));
            this.uploadKeyboard();
            const gyro=sample?.gyro??sensor;
            if(this.gestureBuffer){
                const signal=sample?.gesture??[1,0,0];
                const tilt=sample?.signals?.[3]??(this.pencil===undefined||this.studio?.replay||this.studio?.frozen?0:Math.fround(1+this.pencil))
                if(tilt!==this.gestureData[3]||signal.some((v,i)=>Math.fround(v)!==this.gestureData[i])){
                    this.gestureData[3]=tilt;
                    this.gestureData.set(signal);this.device.queue.writeBuffer(this.gestureBuffer,0,this.gestureData);
                }
            }
            const next = 1 - this.current;this.profiler.begin();
            for (const compiled of this.active.passes) {
                const inputs = this.inputs(this.active, compiled.pass, next, compiled.dimensions), data = this.uniformData;
                data.fill(0);
                const out=this.targets.get(compiled.pass.id)![next]!;
                data.set([out.width,out.height, 1, this.time, dt, this.frame, dt > 0 ? 1 / dt : 0, 44100]);
                for(let j=0;j<4;j++)data[8+j]=sample?sample.mouse[j]!*(j%2?out.height:out.width):this.mouse[j]!*(j%2?out.height:out.width);
                data.set(this.parametersData,36);
                const date = new Date();
                data.set([date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000], 12);
                inputs.forEach((input, i) => { if (compiled.pass.channels[i]!.kind !== 'none')
                    data.set([input.width, input.height, 1, 0], 16 + i * 4); if (compiled.pass.channels[i]!.kind === 'camera') data[32 + i] = this.cameraTime; if (compiled.pass.channels[i]!.kind === 'video')
                    data[32 + i] = this.time % (this.active!.videos.get((compiled.pass.channels[i] as {
                        assetId: string;
                    }).assetId)?.duration ?? 1); if (compiled.pass.channels[i]!.kind === 'buffer')
                    data[32 + i] = usesCurrentFrame(compiled.pass.id, (compiled.pass.channels[i] as {
                        pass: BufferId;
                    }).pass) ? this.time : Math.max(0, this.time - dt); });
                writeGyro(data, gyro);
                this.device.queue.writeBuffer(compiled.uniform, 0, data);
                const group = this.bindInputs(compiled, inputs, next);
                if(compiled.spatial){
                    const geometry=this.spatialMesh();
                    this.spatialRenderer!.draw(encoder,out,this.watchPass==='image'?this.bufferFormat:'rgba8unorm',compiled.spatial,
                      geometry,this.camera,this.lens??this.fallbackLens,this.baseMesh(this.selectedMesh)===this.geometry.box,
                      this.detached?64:Math.max(12,Math.round(40*Math.min(1,this.liveScale,this.policy?.scale??1)*(this.interacting.size&&!this.offscreenRendering ? .55:1))), sample?sample.hit:hit,compiled.pipeline,this.studio?.view?.options,!this.detached&&this.engine?.msaaSamples===4,{capture:recorder&&recorder.track?.length>priorFrames?{frame:recorder.track[priorFrames]!,owner:recorder,changed:()=>recorder.hitRecorded()}:undefined,direction:motion?.direction??[-.6,-1,-1],color:motion?.color??'#ffffff',audio:sample?.signals?.[20]??0,sky:this.sky,env:this.studio?.intensity??1,power:motion?.intensity??3,time:this.time,custom:![this.geometry.box,this.geometry.sphere].includes(this.baseMesh(this.selectedMesh)),code:compiled.pass.code},(pass,scene,pipeline,count,instance=0)=>{
                        pass.setPipeline(pipeline);
                        pass.setBindGroup(0,compiled.group);pass.setBindGroup(1,scene);pass.setBindGroup(2,group);
                        if(instance===2)pass.draw(count,1,0,instance);
                        else pass.drawIndexed(count,1,0,0,instance)
                      },this.profiler.pass(compiled.pass.id));
                    this.profiler.endPass(compiled.pass.id);
                    continue;
                }
                const pass = encoder.beginRenderPass({ ...this.profiler.pass(compiled.pass.id),colorAttachments: [{ view: this.targets.get(compiled.pass.id)![next]!.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
                pass.setPipeline(compiled.pipeline);
                pass.setBindGroup(0, compiled.group, this.noOffsets, 0, 0);
                pass.setBindGroup(1, this.emptyGroup, this.noOffsets, 0, 0);
                pass.setBindGroup(2, group, this.noOffsets, 0, 0);
                pass.draw(3);
                pass.end();this.profiler.endPass(compiled.pass.id);
            }
            this.profiler.resolveInto(encoder);
            // Canvas presentation can follow the graph in the same encoder.
            // Scene/embedded consumers belong to Engine's later submission.
            if (this.optimizeFrameWork && !this.embedded && this.mode === 'canvas') pendingEncoder = encoder;
            else this.submitCommands(encoder);
            this.current = next;
            this.frame++;
            this.dirty = this.keyboard.endFrame();
            this.pressPending=false;
            if(this.releaseAfterFrame){this.releaseMouse();this.invalidateInput();}
        }
        if(this.offscreenRendering){if(pendingEncoder)this.submitCommands(pendingEncoder);const output=this.targets.get('image')?.[this.current];if(output&&this.embedded)this.embedded.output(output.texture);this.onFrame?.();return;}
        const output = this.targets.get(this.viewed)?.[this.current] ?? this.targets.get('image')?.[this.current];
        if (!output) { if (pendingEncoder) this.submitCommands(pendingEncoder); return; }
        if (this.embedded) this.embedded.output(output.texture);
        else if (this.mode === 'scene'&&!this.spatial)
            {
              const v=this.studio?.view;
              this.material.texture=v?.output==='UV Grid'?this.gridTexture():output.texture;
              if(this.pbr&&v){
                const map=(key:keyof typeof v.maps,mode:string)=>{
                  const name=v.output==='PBR Multi'?v.maps[key]:v.output===mode?'image':'none';
                  return this.targets.get(name as PassId)?.[this.current]?.texture??null;
                };
                this.pbr.baseColorTexture=map('base','PBR Base');
                this.pbr.normalTexture=map('normal','PBR Normal');
                this.pbr.metallicRoughnessTexture=map('roughness','PBR Roughness');
                this.pbr.emissiveTexture=map('emissive','PBR Emissive');
              }
            }
        else {
            this.updatePresentSize();
            const group = this.bindOutput(output);
            const encoder = pendingEncoder ?? this.device.createCommandEncoder(), pass = encoder.beginRenderPass({ colorAttachments: [{ view: this.engine.getOutputView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
            pass.setPipeline(this.presenter);
            pass.setBindGroup(0, group, this.noOffsets, 0, 0);
            pass.draw(3);
            pass.end();
            this.submitCommands(encoder);
        }
        if(advance && this.playing && this.captureVisible)this.frameRate.tick(typeof performance==='undefined'?Date.now():performance.now());
        this.onFrame?.();
    }
    setMode(mode: PreviewMode, mesh: PreviewMesh = 'sphere') {
        // Embedded preview belongs to its caller's GUI scene. Compiling a shader
        // must not deactivate that scene as the standalone Canvas route does.
        this.spatialRenderer?.pointer();this.dirty=true;
        if(this.embedded||this.detached){this.selectedMesh=mesh;this.mode='canvas';this.requestFrame();return;}
        if(this.touchId!==null)this.finishTouch(true);
        this.mode = mode;
        this.selectedMesh = mesh;
        this.orbit?.dispose();
        this.orbit = undefined;
        const base=this.baseMesh(mesh),uv=this.studio?.uv;
        this.mesh.geometry=uv?styledMesh(base,this.spatial?{...uv,wire:false}:uv,this.spatial&&this.studio?.view?this.studio.view.options:this.studio?{...this.studio.view.options,face:0}:undefined,this.mesh.geometry,this.modelTransform):base;
        this.engine.switchScene(mode === 'scene'&&!this.spatial ? this.scene : null);
        if (mode === 'scene')
        this.orbit = new OrbitControl(this.orbitTarget, this.camera, { minRadius: .05, maxRadius: 250, enablePan: false }); this.requestFrame(); }
    setMSAA(value:boolean) { const samples=value?4:1;this.engine.msaaSamples=samples;this.scene.renderView.sampleCount=samples;this.dirty=true;this.requestFrame(); }
    private hit(x:number,y:number,w:number,h:number):[number,number]|undefined {
        const u=x/w,v=1-y/h;
        if(this.mode!=='scene')return [Math.max(0,Math.min(1,u)),Math.max(0,Math.min(1,v))];
        if((!this.spatial&&this.studio?.uv.wire)||u<0||u>1||v<0||v>1)return;
        if(this.spatial&&this.spatialRenderer?.dynamicPick)return this.spatialRenderer.lastPick(u,v)?.uv??[u,v];
        const uv=sceneUV(this.mesh.geometry,this.camera,this.lens,this.spatial?this.width/this.height:this.engine.width/this.engine.height,u,v);
        if(uv)for(const i of [0,1] as const)if(uv[i]<0||uv[i]>1)uv[i]-=Math.floor(uv[i]);
        return uv;
    }
    private press([u,v]:[number,number]){
        this.pendingHit=undefined;
        this.mouse=[u,v,Math.max(1e-7,u),Math.max(1e-7,v)];
        this.pressPending=true;this.releaseAfterFrame=false;
        this.invalidateInput();
    }
    private releaseMouse(){
        this.pressPending=this.releaseAfterFrame=false;
        this.mouse[2]=-Math.abs(this.mouse[2]!);
        this.mouse[3]=-Math.abs(this.mouse[3]!);
    }
    private finishTouch(cancel:boolean){
        if(this.hold!==undefined)clearTimeout(this.hold);
        this.hold=undefined;
        if(this.orbit)this.orbit.enableRotate=true;
        if(!cancel&&this.pendingHit)this.press(this.pendingHit.uv);
        if(!cancel&&this.pressPending)this.releaseAfterFrame=true;
        else this.releaseMouse();
        this.pendingHit=undefined;
        this.touchId=null;
        this.invalidateInput();
    }
    private gyroBias=[0,0];
    calibrateCamera(){
      if(!this.gyro)throw Error('请先开启陀螺仪视角并播放');
      const [x,y]=this.gyro.read();
      this.gyroBias=[x,y];
    }
    private interacting=new Set<number>();
    private lastTap?:{x:number;y:number;t:number};
    private pinch?:{center:readonly [number,number];angle:number};
    touch(action:string,id:number,x:number,y:number,w:number,h:number){
        if(action==='down')this.interacting.add(id);
        if(action==='up'||action==='cancel')this.interacting.delete(id);
        if(this.spatial&&(this.touchId===null||this.touchId===id)){
          if(action==='up'||action==='cancel'){
            this.spatialRenderer!.endTouch(action==='up'&&this.touchId===id&&!!(this.pendingHit||this.pressPending));
          }else if(w>0&&h>0)this.spatialRenderer!.pointer([x/w,1-y/h]);
          this.invalidateInput();
        }
        if(this.studio){
            this.touchExtent=[w,h];this.studio.pointer.update(action,id,x,y);
            const center=this.studio.pointer.center?.();
            if(center&&this.mode==='scene'&&this.camera.target&&h>0){
              const angle=this.studio.pointer.gesture[1],last=this.pinch;
              if(last){
                const scale=2*this.camera.radius*Math.tan(this.lens.fov/2)/h;
                const dx=(last.center[0]-center[0])*scale,dy=(center[1]-last.center[1])*scale;
                const m=this.camera.localMatrix,t=this.camera.target;
                this.camera.setTarget(t[0]+dx*m[0]+dy*m[4],t[1]+dx*m[1]+dy*m[5],t[2]+dx*m[2]+dy*m[6]);
                this.camera.theta+=angle-last.angle;
              }
              this.pinch={center,angle};
            }else this.pinch=undefined;
            this.invalidateInput();
            if(action==='up'&&this.syncView())this.studio.changed();
        }
        if(action==='up'||action==='cancel'){
            if(action==='up'&&this.touchId===id&&this.pendingHit&&this.mode==='scene'&&this.studio?.view&&w&&h){
              const now=Date.now(),old=this.lastTap;
              this.lastTap={x,y,t:now};
              if(old&&now-old.t<300&&Math.hypot(x-old.x,y-old.y)<22){
                this.lastTap=undefined;this.finishTouch(true);
                const s=this.studio,v=s.view;
                const picked=this.spatial?this.spatialRenderer?.lastPick(x/w,1-y/h):undefined;
                const hit=picked===undefined?sceneHit(this.mesh.geometry,this.camera,this.lens,this.width/this.height,x/w,1-y/h):picked;
                if(hit?.part!==undefined&&s.useModel&&s.model){
                  v.options={...v.options,part:v.options.part===hit.part?-1:hit.part,material:-1};
                  this.setMode(this.mode,this.selectedMesh);
                }
                const fit=this.fitModel();
                s.view={...v,target:fit.target,path:undefined,spin:0};s.camera={...s.camera,radius:fit.radius};
                this.applyStudio();s.changed();return;
              }
            }
            if(this.touchId===id)this.finishTouch(action==='cancel');
            return;
        }
        if(w<=0||h<=0)return;
        if(action==='down'){
            if(this.touchId!==null){if(this.orbit)this.finishTouch(true);return;}
            const uv=this.hit(x,y,w,h);
            if(!uv)return;
            this.touchId=id;
            if(!this.orbit){this.press(uv);return;}
            // A short tap and a held drag target the material. A quick drag orbits.
            this.orbit.enableRotate=false;
            if(this.pencil!==undefined){this.press(uv);return}
            this.pendingHit={x,y,uv};
            this.hold=setTimeout(()=>{if(this.pendingHit)this.press(this.pendingHit.uv);},180);
        }else if(this.touchId===id){
            if(this.pendingHit){
                if(Math.hypot(x-this.pendingHit.x,y-this.pendingHit.y)>4)this.finishTouch(true);
                return;
            }
            if(this.mouse[2]!<=0)return;
            const uv=this.hit(x,y,w,h);
            if(uv)[this.mouse[0],this.mouse[1]]=uv;
            else this.releaseMouse();
            this.invalidateInput();
        }
    }
    invalidateInput(){this.dirty=true;this.requestFrame();}
    releaseInput() {this.interacting.clear();this.lastTap=undefined;this.pinch=undefined; this.spatialRenderer?.pointer();this.playRate=1;this.pencil=undefined;this.studio?.pointer.clear(); this.finishTouch(true); this.keyboard.release(); this.dirty = true; }
    trimCaches(){this.spatialRenderer?.releaseMesh();this.shapeCache.clear();this.dirty=true;this.pipelineCache.clear();this.inputBindings=new WeakMap();this.presentBindings=new WeakMap();this.policy?.pressure(Date.now());}
    private syncCamera() {
        const enabled = this.playing && this.captureVisible && !this.dead;
        this.cameraInput.configure(this.active ? cameraFacing(this.active.project) : null, enabled);
        if (enabled && (this.motion||this.active?.gyro||this.studio?.recording||this.studio?.view?.gyroCamera) && !this.offscreenRendering) {
            try { this.gyro ??= startGyroscope(this.motion); }
            catch { /* No motion access. The frame keeps its zero vector. */ }
        } else {
            this.gyro?.stop();
            this.gyro = undefined;
        }
    }
    setCaptureVisible(value: boolean) { if(value!==this.captureVisible)this.frameRate.reset();this.captureVisible = value;if(!value&&this.audioInput?.source.stop)this.stopAudio(); this.syncCamera(); }
    setPlaying(value: boolean) { if(value!==this.playing){this.frameRate.reset();this.policy?.reset();}this.playing = value;if(!value&&this.audioInput?.source.stop)this.stopAudio(); this.syncCamera(); this.requestFrame(); }
    step() { this.setPlaying(false); this.stepPending = true; this.requestFrame(); }
    private resetClock(){
      if(this.studio)this.studio.cursor=-1;
      this.frameRate.reset();this.frame=0;this.time=0;this.keyboard.reset();this.dirty=true;
    }
    reset() { this.resetClock(); this.clearTargets(); this.requestFrame(); }
    private releaseAfterGpu(release:()=>void) {
        void this.device.queue.onSubmittedWorkDone().then(release,release).catch(error=>console.warn('ShaderLab GPU cleanup:',error));
    }
    private clearTargets(immediate = false) { this.inputBindings = new WeakMap(); this.presentBindings = new WeakMap(); const old = [...this.targets.values()].flat().map(t => t.texture); this.targets.clear(); const release = () => old.forEach(t => t.destroy()); if (immediate) release(); else this.releaseAfterGpu(release); }
    private release(prepared: Prepared, immediate = false) { prepared.sound?.dispose(); for (const video of prepared.videos.values())
        video.dispose(); const buffers = prepared.passes.map(p => p.uniform), textures = [...prepared.images.values()].map(t => t.texture); const release = () => { buffers.forEach(b => b.destroy()); textures.forEach(t => t.destroy()); }; if (immediate) release(); else this.releaseAfterGpu(release); }
    status() { return { ready: !!this.active, frame: this.frame, time: this.time, fps: this.frameRate.value, width: this.width, height: this.height, playing: this.playing, mode: this.mode, bufferFormat: this.bufferFormat,
        capture: { active: this.cameraInput.active, width: this.cameraTexture?.width ?? 0, height: this.cameraTexture?.height ?? 0, time: this.cameraTime } }; }
    async sound(start: number, count: number) { if (!this.active?.sound)
        throw Error('请启用并编译 Sound'); const p = this.active; p.soundInputs?.splice(0, 4, ...this.inputs(p, p.project.sound, this.current, resolveChannelBindings(p.project.sound, p.project.common).dimensions)); return p.sound!.render(start, count, () => !this.dead && this.active === p); }
    /** A deterministic first frame for practice judging; the host keeps owning presentation. */
    renderStill() { this.setPlaying(false);this.offscreenRendering=true;try{this.reset();this.render(0);}finally{this.offscreenRendering=false;} }
    private sceneExport?:ReturnType<typeof createSceneExport>;
    async readExportFrame(fps:number,transparent=false){
      if(this.spatial)return this.readImage();
      const s=this.studio;
      if(!this.detached||!s||!this.exportGeometry)throw Error('3D 场景快照缺失');
      this.sceneExport??=createSceneExport(this.engine,this.width,this.height,this.exportGeometry,this.camera,s.view,this.sky,s.intensity,transparent);
      const texture=this.sceneExport.draw(this.time,1/fps,this.fallbackLens.fov,name=>name==='grid'?this.gridTexture():this.targets.get(name as PassId)?.[this.current]?.texture??null);
      return this.readTexture(texture);
    }
    async readTexture(texture:GPUTexture){
        return this.readOutput({width:texture.width,height:texture.height,texture},'rgba8unorm');
    }
    async readImage(id:PassId='image') {
        const output=this.targets.get(id)?.[this.current];if(!output)throw Error('尚无渲染结果');
        return this.readOutput(output,id==='image'&&id!==this.watchPass?'rgba8unorm':output.texture.format as 'rgba8unorm'|'rgba16float'|'rgba32float');
    }
    private async readOutput(output:Pick<Texture,'texture'|'width'|'height'>,format:'rgba8unorm'|'rgba16float'|'rgba32float'){
        const bytes=format==='rgba32float'?16:format==='rgba16float'?8:4,stride=Math.ceil(output.width*bytes/256)*256;
        const buffer=this.device.createBuffer({size:stride*output.height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
        this.pendingGpuWork++;this.requestFrame();
        try{const encoder=this.device.createCommandEncoder();encoder.copyTextureToBuffer({texture:output.texture},{buffer,bytesPerRow:stride},[output.width,output.height]);this.device.queue.submit([encoder.finish()]);await buffer.mapAsync(GPUMapMode.READ);const result=decodeReadback(new Uint8Array(buffer.getMappedRange()),stride,output.width,output.height,format,format!=="rgba8unorm");buffer.unmap();return result;}finally{buffer.destroy();this.pendingGpuWork--;this.requestFrame();}
    }
    dispose() {
        if (this.dead) return;
        if(this.hold!==undefined)clearTimeout(this.hold);
        this.dead = true;this.stopAudio(); ++this.generation; this.orbit?.dispose();
        if(this.subscribed){this.engine.off('update',this.onUpdate);this.subscribed=false;}
        // Host destroys the device immediately after this hook. Do not enqueue
        // a queue fence whose deferred callback would run on a destroyed device.
        // WebGPU resource destruction preserves already submitted GPU work.
        this.sceneExport?.dispose();this.spatialRenderer?.dispose();this.clearTargets(true);
        if (this.active) this.release(this.active, true);
        this.active = undefined; this.pipelineCache.clear();
        this.gyro?.stop(); this.gyro = undefined; this.cameraInput.dispose(); this.cameraTexture?.texture.destroy(); this.cameraTexture = undefined;
        for (const t of [this.black, this.cube, this.keys,this.grid]) t?.texture.destroy();
        this.gestureBuffer?.destroy();this.sky?.destroy();this.profiler?.dispose();this.presentSize?.destroy(); this.scene?.destroy();
        this.onFrame = undefined; this.onCameraError = undefined;
    }
}
