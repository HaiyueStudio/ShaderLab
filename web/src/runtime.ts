import {attributes} from './meshInfo.js';
import {cameraFrame} from './cameraTrack.js';
import {cameraPath,type CameraPath} from './sceneStyle.js';
import {engineScene} from './engineScene.js';
import {options} from './sceneStyle.js';
import {loadDetail,loadModelFiles} from './modelLoader.js';
import { parseScene } from './sceneSnapshot.js';
import {targetSpec} from './bufferSpec.js';
import {StudioInput,Spectrum} from './studioInput.js';
import { WebGyroscope } from './gyroscope.js';
import { usesGyro, writeGyro } from '../../shared/dist/domain/gyroscope.js';
import { renderPlan } from './renderPlan.js';
import { hasFeedback } from './exportPlan.js';
import {studioExtra} from './studioExtras.js';
import {environmentMap} from './environment.js';
import {fitGeometry,styledMesh,comparison,readMesh,extraMesh,transformed,defaults,uvGrid,type Transform} from './meshTools.js';
import {mipGenerator,sampledCode,channelSamplers} from './sampling.js';
import {decodeReadback} from '../../shared/dist/domain/inspection.js';
import {PassProfiler} from './gpuProfiler.js';
import {FRAME_BYTES,FRAME_FLOATS,parameterData,type ShaderParameter} from '../../shared/dist/domain/parameters.js';
import { HaiyueEngine, Entity, Camera3D, CartesianTransform3D, SphericalTransform3D, OrbitControl,
  BasicMaterial, PbrMaterial,DirectionalLight,EnvironmentLight, type Geometry3D,Mesh3D, createSphere3D, createBox3D, type Scene } from '@haiyue/engine';
import { createTorus3D } from '@haiyue/engine/geometry';
import { type PassId, type ShaderProject, type ShaderPass, type ShaderDiagnostic, type PreviewMode, type PreviewMesh, LIMITS, CUBE_FACES, usesCurrentFrame, validateProject, cameraFacing } from './model.js';
import { resolveChannelBindings, channelDiagnostic } from './channelBindings.js';
import { linkSnapshot } from './sourceLinker.js';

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
import { SpatialRenderer, spatialPipeline,compileRenderPipeline } from './spatialRenderer.js';
import { spatialMode, type SpatialMode } from './spatialShader.js';
import { sceneUV,sceneHit } from './scenePointer.js';
import { orientPreviewSphere } from '../../shared/dist/domain/previewGeometry.js';

type Texture = { revision?: number; texture: GPUTexture; view: GPUTextureView; width: number; height: number };
type CompiledPass = { spatial:SpatialMode|undefined; bindings: (undefined | {inputs:Texture[];group:GPUBindGroup})[];  samplers:GPUBindGroupEntry[]; channelDimensions: ('2d' | 'cube')[]; channelLayout: GPUBindGroupLayout; pass: ShaderPass; pipeline: GPURenderPipeline; uniform: GPUBuffer; group: GPUBindGroup };
export type PreparedShader = { authored: ShaderProject; gyro: boolean; audio?: StereoSound; soundRenderer?: SoundRenderer; project: ShaderProject; passes: CompiledPass[]; images: Map<string, Texture>; videos: Map<string, VideoSource>; diagnostics: ShaderDiagnostic[]; generation: number };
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
  async soundClip(start:number,duration:number,cancel:()=>boolean){
    const active=this.active;
    if(!active?.soundRenderer)throw Error('Sound pass unavailable');
    return active.soundRenderer.render(Math.round(start*SOUND_RATE),Math.ceil(duration*SOUND_RATE),()=>!cancel()&&!this.dead&&active===this.active);
  }
  private syncSound() {
    if (this.speed===1 && this.playing && this.visible && !document.hidden && !this.failed && !this.dead) this.sound.play(this.time);
    else { this.time = this.sound.position ?? this.time; this.sound.pause(); }
  }
  private parametersData=new Float32Array(32);
  setParameters(parameters:readonly ShaderParameter[]=[]){this.staticInvalid=true;this.dropHistory();this.parametersData=parameterData(parameters);if(this.active)this.active.project.parameters=JSON.parse(JSON.stringify(parameters));this.dirty=true;}
  profiler!:PassProfiler;
  viewed:PassId='image';
  // Isolated inspection can retain Image values before display clamping.
  inspectFloat=false;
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
  renderComparison(t:number,offset:number){
    if(this.frame===0||t+offset<this.time-1e-5)this.reset()
    const delta=this.frame?Math.min(.1,Math.max(0,t+offset-this.time)):0
    this.time=t+offset-delta
    this.render(delta,true)
  }
  async renderMediaFrame(index:number,fps:number,cancel:()=>boolean){
    const active=this.active;
    if(active?.videos.size)await Promise.all([...active.videos.values()].map(source=>source.seekFrame(index/fps,cancel)));
    if(cancel()||this.active!==active)throw Error('Cancelled');
    this.renderExportFrame(index,fps);
  }
  renderExportFrame(index: number, fps: number) {
    this.assertReady();
    this.setPlaying(false);
    if (index === 0) this.reset();
    this.advanceFrame(fps);
  }
  timelineFps=60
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
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 3600 || !Number.isInteger(fps) || fps < 1 || fps > 120)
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
      const reusable=feedback&&!this.exportSize&&!active.gyro&&!this.input.recording&&!this.input.replay&&!this.audio.running&&!this.muted.size&&!active.passes.some(({pass})=>
        pass.channels.some(c=>['camera','video','keyboard'].includes(c.kind))||/\bi(?:Mouse|Date|Audio|Orientation|Accelerometer)\w*/.test(pass.code+active.project.common));
      let first=feedback?0:last;
      if(reusable){
        for(const [index,saved] of this.historyFrames)if(saved.fps===fps&&index<=last&&index>first)first=index;
        if(first){this.checkpoint(first,fps,true);this.frame=first;this.time=(first-1)/fps;}
      }
      const videos = [...active.videos.values()];
      for (let i = first; i <= last; i++) {
        if (cancelled()) return false;
        if (videos.length) {
          await Promise.all(videos.map(source => source.seekFrame(i / fps, cancelled)));
          if (cancelled()) return false;
        }
        if(reusable && i>first && (i===last||i%300===0))this.checkpoint(i,fps,false);
        this.advanceFrame(fps);
        if (feedback && i % 12 === 11) {
          progress?.(i + 1, last + 1);
          await this.engine.device.queue.onSubmittedWorkDone();
        }
      }
      if (cancelled()) return false;
      this.assertReady();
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
  private lens = new Camera3D({ near: 0.05, far: 400, fov: Math.PI / 4 });
  private material = new BasicMaterial({blending:'none',sampler:{addressModeU:'repeat',addressModeV:'repeat',magFilter:'linear',minFilter:'linear'}});
  readonly keyLight=new DirectionalLight({direction:[-.6,-1,-1],intensity:3});
  readonly environment=new EnvironmentLight({intensity:0});
  private panorama: GPUTexture|undefined;
  lightColor='#ffffff';
  maps={base:'image',normal:'none',roughness:'none',emissive:'none'};
  sky:string|ArrayBuffer|undefined;
  modelData:ArrayBuffer|undefined;
  private sceneRevision=0;
  compareModels(){this.chooseMesh('compare',comparison([this.geometries.box,this.geometries.sphere,this.geometries.torus]));}
  path:CameraPath|undefined;
  viewpoint(){return [this.camera.radius,this.camera.theta,this.camera.phi,this.fov];}
  get fov(){return this.lens.fov*180/Math.PI;}
  setView(radius:number,theta:number,phi:number,fov:number){
    if(![radius,theta,phi,fov].every(Number.isFinite))return;
    this.camera.set(Math.max(.05,Math.min(250,radius)),theta,Math.max(.01,Math.min(Math.PI-.01,phi)));
    this.lens.fov=Math.max(15,Math.min(110,fov))*Math.PI/180;
  }
  applySky(source?:ArrayBuffer|string){
    this.setEnvironment(source?environmentMap(this.engine.device,typeof source==='string'?source:new Uint8Array(source)):undefined);
    this.sky=source;
  }
  setEnvironment(texture?:GPUTexture){
    this.sceneRevision++;
    const previous=this.panorama;this.panorama=texture;this.dirty=true;
    this.environment.diffuseTexture=this.environment.specularTexture=texture??null;
    this.environment.intensity=texture?1:0;
    if(previous)this.retire([previous]);
  }
  setLight(color:string,direction:[number,number,number],intensity:number){
    if(!/^#[0-9a-f]{6}$/i.test(color)||!direction.every(Number.isFinite)||Math.hypot(...direction)<.0001||!Number.isFinite(intensity))throw Error('Invalid lighting');
    this.lightColor=color;this.keyLight.color=[parseInt(color.slice(1,3),16)/255,parseInt(color.slice(3,5),16)/255,parseInt(color.slice(5),16)/255];
    this.keyLight.direction=direction;this.keyLight.intensity=Math.max(0,Math.min(100,intensity));
  }
  copyScene(scene:ReturnType<ShaderRuntime['sceneSnapshot']>){
    this.applyScene(scene);this.engine.resizeToDisplaySize(true)
    this.exportTheta=scene.saved.theta
    return scene.saved.theta
  }
  private exportTheta=0;
  private animateView(theta:number){
    if(this.path){
      const v=cameraFrame(this.path,this.time);
      this.setView(v[0]!,v[1]!,v[2]!,v[3]!)
    }else this.camera.theta=theta+this.time*this.spin*Math.PI/180
  }
  get volumeOutput(){return this.spatial==='volume'}
  get spatialOutput(){return !!this.spatial;}
  drawScene(out:HTMLCanvasElement,theta:number){
    if(this.spatial)this.present(this.outputTexture());
    else {
      this.animateView(theta);
      if(this.options.clip>=0)attributes.get(this.mesh.geometry)?.play?.(this.time);
      this.engine.updateActiveScene(this.time*1000,this.delta*1000);
    }
    const g=out.getContext('2d')!
    g.clearRect(0,0,out.width,out.height);g.drawImage(this.canvas,0,0,out.width,out.height)
  }
  gyroCamera=false;
  options=options();
  sceneSnapshot(){
    const {radius,theta,phi}=this.camera;
    const saved=structuredClone({
      version:1,target:[...this.camera.target],gyroCamera:this.gyroCamera,options:this.options,radius,theta,phi,fov:this.fov,path:this.path,maps:this.maps,shape:this.shape,output:this.output,
      uv:this.uv,spin:this.spin,color:this.lightColor,direction:[...this.keyLight.direction] as [number,number,number],
      intensity:this.keyLight.intensity,env:this.environment.intensity,checker:this.checker,
    });
    // Source buffers are immutable. Keep them, never GPU textures, across device loss.
    return {saved,sky:this.sky,model:this.modelData};
  }
  private applyScene({saved,sky,model}:ReturnType<ShaderRuntime['sceneSnapshot']>){
    const mesh=saved.shape==='GLB'&&model?readMesh(model):undefined;
    this.gyroCamera=saved.gyroCamera===true;
    const t=saved.target;
    if(Array.isArray(t)&&t.length===3&&t.every(Number.isFinite))this.camera.setTarget(t[0]!,t[1]!,t[2]!);
    else this.camera.setTarget(0,0,0);
    this.options=options(saved.options);
    this.applySky(sky);
    this.setLight(saved.color,saved.direction,saved.intensity);
    this.setView(saved.radius,saved.theta,saved.phi,saved.fov??45);
    this.spin=saved.spin;
    this.checker=saved.checker===true;
    const path=saved.path;
    this.path=cameraPath(path);
    if(sky)this.environment.intensity=saved.env??1;
    this.modelData=model;
    if(saved.shape==='compare')this.compareModels();
    else if(mesh)this.chooseMesh('GLB',mesh);
    else if(['plane','cylinder','capsule'].includes(saved.shape))this.chooseMesh(saved.shape,extraMesh(saved.shape));
    else if(saved.shape==='sphere'||saved.shape==='box'||saved.shape==='torus')this.setMesh(saved.shape);
    this.transform(saved.uv);this.maps={...saved.maps};this.chooseOutput(saved.output);
  }
  loadedSceneDraft=false;
  sceneReady:Promise<void>=Promise.resolve();
  sceneRequest:{id:string;draft:boolean}|undefined;
  onSceneEdit?:()=>void;
  sceneEdited(){
    this.sceneRevision++;
    this.onSceneEdit?.();
  }
  async saveScene(id:string){
    await studioExtra('scene:'+id,this.sceneSnapshot());
    localStorage.removeItem('shaderlab.scene.'+id);
  }
  private async loadScene(id:string,draft=false){
    this.modelData=undefined;this.gyroCamera=false;this.camera.setTarget(0,0,0);this.checker=false;this.applySky();this.resetCamera();this.setLight('#ffffff',[-.6,-1,-1],3);this.maps={base:'image',normal:'none',roughness:'none',emissive:'none'};
    if(this.canvas.id!=='shader-canvas')return;
    const input=this.input,track=input.track;
    const inputs=studioExtra<StudioInput['track']>('input:'+id).then(saved=>{
      if(saved&&input===this.input&&input.track===track&&!track.length&&!input.recording)input.track=saved;
    }).catch(()=>{});
    const revision=this.sceneRevision;
    try{
      const draftScene=draft?await studioExtra('scene-draft:'+id):undefined;
      const data=draftScene??await studioExtra('scene:'+id);
      if(this.dead||this.active?.project.id!==id||revision!==this.sceneRevision)return;
      const saved=data===undefined?JSON.parse(localStorage.getItem('shaderlab.scene.'+id)??'null'):undefined;
      if(data!==undefined||saved){
        const scene=parseScene(data??{saved},this.active.project.passes.filter(p=>p.enabled).map(p=>p.id));
        if(scene.model){
          const current=()=>!this.dead&&this.active?.project.id===id&&revision===this.sceneRevision;
          const model=await loadModelFiles(scene.model,current);
          if(!model||!current())return;
          if(scene.saved.options?.detail&&!(await loadDetail(model,scene.saved.options.detail,current)))return;
          if(!current())return;
          scene.model=model;
        }
        this.applyScene(scene);
      }
      this.loadedSceneDraft=!!draftScene;
    }catch(e){
      if(!this.dead&&this.active?.project.id===id&&revision===this.sceneRevision)this.onSceneWarning?.('已跳过场景 '+String(e));
    }
    await inputs;
  }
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
  replaceModel(bytes:ArrayBuffer,geometry:Geometry3D){
    this.options={...this.options,clip:-1,detail:0,part:-1,material:-1};
    this.chooseMesh('GLB',geometry);
    this.modelData=bytes;
  }
  chooseMesh(name:string,g:Geometry3D){this.sceneRevision++;
    this.cancelPointer();this.shape=name;this.base=g;this.transform(this.uv);
  }
  transform(options:Transform){
    this.uv={...options};
    if(this.spatial&&options.wire)options={...options,wire:false};
    const base=this.base??this.geometries.sphere;
    this.dirty=true;
    if(this.scene?.render3DSystem)engineScene(this.scene,this.keyLight,this.options);
    this.mesh.geometry=styledMesh(base,options,this.spatial?this.options:{...this.options,face:0},this.mesh.geometry,this.modelTransform);
  }
  uvGeometry(){return this.mesh.geometry}
  private modelTransform?:CartesianTransform3D;
  fitModel(){
    const {target,radius}=fitGeometry(this.mesh.geometry,this.lens.fov,this.engine.width/this.engine.height);
    this.camera.setTarget(target[0]!,target[1]!,target[2]!);
    this.camera.radius=radius;this.path=undefined;this.spin=0;this.dirty=true;
  }
  private mesh!: Mesh3D;
  private geometries = {
    sphere: orientPreviewSphere(createSphere3D({ radius: 1, widthSegments: 64, heightSegments: 40 })),
    box: createBox3D({ width: 1.6, height: 1.6, depth: 1.6 }),
    torus: createTorus3D({ radius: 0.85, tube: 0.32, radialSegments: 32, tubularSegments: 64 }),
  };
  private mips?:ReturnType<typeof mipGenerator>;
  private graph?:BufferPreviews;
  get usesMotion(){return !!this.active?.gyro;}
  private readonly frameData=new Float32Array(FRAME_FLOATS);
  private keyVersion=-1;
  // Assets are shared only with a live, committed shader. A failed or superseded
  // compile releases its own references without destroying the visible preview.
  private readonly imageOwners=new WeakMap<Texture,{urls:readonly string[];count:number}>();
  private retainImage(id:string,urls:readonly string[]){
    const image=this.active?.images.get(id);
    if(!image)return;
    const entry=this.imageOwners.get(image);
    if(!entry||urls.length!==entry.urls.length||!urls.every((url,i)=>url===entry.urls[i]))return;
    entry.count++;
    return image;
  }
  private releaseImage(image:Texture){
    const entry=this.imageOwners.get(image);
    if(!entry)return true; // videos have a separate playback lifetime
    if(--entry.count>0)return false;
    this.imageOwners.delete(image);
    return true;
  }
  private readonly pipelineCache=new Map<string,{pipeline:GPURenderPipeline;channelLayout:GPUBindGroupLayout;messages:ShaderDiagnostic[]}>();
  private readonly presentations=new WeakMap<GPUTextureView,GPUBindGroup>();
  private readonly historyFrames=new Map<number,{fps:number;images:Map<PassId,Texture>}>();
  private dropHistory(){
    for(const entry of this.historyFrames.values())for(const target of entry.images.values())target.texture.destroy();
    this.historyFrames.clear();
  }
  private checkpoint(index:number,fps:number,restore:boolean){
    const passes=this.active!.passes.filter(p=>this.plan.history.has(p.pass.id));
    const bytes=passes.reduce((sum,{pass})=>sum+targetSpec(pass,this.width,this.height,this.bufferFormat).bytes,0);
    const capacity=Math.min(6,Math.floor(67108864/bytes));
    if(!capacity||!index)return;
    let entry=this.historyFrames.get(index);
    if(restore&&entry?.fps!==fps)return;
    if(!entry){
      while(this.historyFrames.size>=capacity){
        const oldest=this.historyFrames.keys().next().value!;
        for(const target of this.historyFrames.get(oldest)!.images.values())target.texture.destroy();
        this.historyFrames.delete(oldest);
      }
      entry={fps,images:new Map()};
      this.historyFrames.set(index,entry);
    }
    entry.fps=fps;
    const encoder=this.engine.device.createCommandEncoder();
    for(const {pass} of passes){
      let saved=entry.images.get(pass.id);
      const spec=targetSpec(pass,this.width,this.height,this.bufferFormat);
      if(!saved){saved=this.texture(spec.width,spec.height,spec.format,'Seek checkpoint');entry.images.set(pass.id,saved);}
      const current=this.targets.get(pass.id)![this.current]!.texture;
      encoder.copyTextureToTexture({texture:restore?saved.texture:current},{texture:restore?current:saved.texture},[spec.width,spec.height]);
    }
    this.engine.device.queue.submit([encoder.finish()]);
  }
  readonly muted=new Set<PassId>();
  graphPreviews(previews:BufferPreview[]){
    this.graph??=new BufferPreviews(this.engine.device,this.engine.format,this.presenter,this.sampler);
    this.graph.set(previews);
  }
  adaptive=false;
  private quality=1;
  private nextAdjust=0;
  get projectId(){return this.active?.project.id}
  get profileKey(){
    return JSON.stringify([this.projectId,this.width,this.height,this.mode,this.shape,this.output,this.engine.msaaSamples,this.bufferFormat,this.active?.passes.map(({pass})=>[pass.id,pass.target,pass.sampling,this.plan.history.has(pass.id)])]);
  }
  get resources(){
    return [...this.allocatedTargets,...this.active?.images.values()??[]].map(({texture:t})=>({label:t.label,width:t.width,height:t.height,format:t.format,bytes:t.width*t.height*t.depthOrArrayLayers*(t.format==='rgba32float'?16:t.format==='rgba16float'?8:4)*(t.mipLevelCount>1?4/3:1)}))
  }
  get textureBytes(){
    const textures=this.allocatedTargets.concat([...this.active?.images.values()??[]]);
    for(const entry of this.historyFrames.values())textures.push(...entry.images.values());
    if (this.linearImage) textures.push(this.linearImage);
    return textures.reduce((sum,{texture:t})=>sum+t.width*t.height*t.depthOrArrayLayers*(t.format==='rgba32float'?16:t.format==='rgba16float'?8:4)*(t.mipLevelCount>1?4/3:1),0);
  }
  input=new StudioInput();
  async saveInput(){
    const id=this.active?.project.id,input=this.input,track=input.track;
    if(!id||this.canvas.id!=='shader-canvas')return;
    await input.flushHits();
    if(input.track===track)await studioExtra('input:'+id,track.length?track:null);
  }
  readonly audio=new Spectrum();
  private signals!:Texture;
  private signalsDirty=true;
  private uploadedAudio=false;
  invalidateInput(){this.dropHistory();this.dirty=true;}
  readonly gyro = new WebGyroscope();
  private spatialRenderer?:SpatialRenderer;
  private spatial:SpatialMode|undefined;
  private active: PreparedShader | undefined;
  private cameraTexture: Texture | undefined;
  private cameraTime = 0;
  private cameraInput = new LiveCamera(openCamera, () => { this.dirty = true; }, message => this.onCameraError?.(message));
  onCameraError: ((message: string) => void) | undefined;
  // The parity lookup may alias one physical target in both slots.
  private allocatedTargets: Texture[] = [];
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
  private plan=renderPlan([], '', false);
  private staticOutput=false;
  private staticInvalid=true;
  private contentRevision=0;
  private mouse = [0, 0, 0, 0];
  private cancelPointer = () => {};
  private releaseAfterFrame = false;
  private pressRendered = false;
  private lifecycle = new AbortController();
  private errorListener: ((event: GPUUncapturedErrorEvent) => void) | undefined;
  onFrame: ((state: ReturnType<ShaderRuntime['status']>) => void) | undefined;
  onSceneWarning?: (message: string) => void;
  onError: ((message: string) => void) | undefined;
  onDeviceLost: (()=>void) | undefined;

  recoveryState() {
    if(!this.active)return;
    // Use the last accepted source, even when the editor contains a compile error.
    const project=structuredClone(this.active.authored);
    if(this.active.project.parameters)project.parameters=structuredClone(this.active.project.parameters);
    project.preview.mode=this.mode;
    return {project, playing:this.playing||this.rewinding, time:this.time, speed:this.speed,
      loop:this.loop, scene:this.sceneSnapshot(), msaa:this.engine.msaaSamples===4, input:this.input, adaptive:this.adaptive};
  }

  async restorePreview(state: NonNullable<ReturnType<ShaderRuntime['recoveryState']>>, cancelled:()=>boolean) {
    this.setVisible(false);
    const prepared=await this.prepare(state.project);
    if(cancelled()){this.releasePrepared(prepared);return;}
    this.commit(prepared,state.scene);
    this.setMSAA(state.msaa);
    this.input=state.input;
    this.input.recording=false;
    this.speed=state.speed;
    this.loop=state.loop;
    this.adaptive=state.adaptive;
    // Limit feedback reconstruction so recovery cannot trigger hours of replay.
    const feedback=hasFeedback(prepared.passes.map(p=>p.pass));
    const restart=state.time>3600 || (feedback && state.time>(prepared.videos.size?2:10));
    await this.seek(restart?0:state.time,60,cancelled);
    if(!cancelled())this.setPlaying(state.playing);
    return restart;
  }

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
    this.frameLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT|GPUShaderStage.VERTEX, buffer: { type: 'uniform', minBindingSize: FRAME_BYTES } }] });
    this.emptyLayout = device.createBindGroupLayout({ entries: [] });
    this.emptyGroup = device.createBindGroup({ layout: this.emptyLayout, entries: [] });
    this.signals=this.texture(512,3,'rgba32float','Studio signals');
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
    this.scene.add(new Entity('Shader material preview').addComponent(this.modelTransform=new CartesianTransform3D()).addComponent(this.mesh));
    this.scene.add(new Entity('Key').addComponent(this.keyLight));
    this.scene.add(new Entity('Environment').addComponent(this.environment));
    this.scene.add(new Entity('Fill').addComponent(new DirectionalLight({direction:[1,.5,.4],intensity:1.5})));
    this.engine.switchScene(null);
    this.bindPointer();
    this.errorListener = event => this.fail(event.error.message);
    device.addEventListener('uncapturederror', this.errorListener);
    let notified=false;
    const lost=()=>{
      if(this.dead||notified)return;
      notified=true;
      this.fail('GPU 设备已断开，代码和工程仍保留。');
      this.onDeviceLost?.();
    };
    this.engine.on('device-lost',lost);
    void device.lost.then(lost);
    this.engine.on('update', ({ detail }) => {
      if (this.dead || this.failed || !this.visible || document.hidden) return;
      try {
        if(this.seeking)return;
        if(this.profiler.enabled&&this.playing)this.profiler.tick(performance.now());
        if(this.mode==='scene'&&!this.path&&this.spin)this.camera.theta+=detail.delta*this.spin*Math.PI/180000;
        if(this.playing&&this.loop&&(this.time>=this.loop.end||this.time<this.loop.start-1/this.timelineFps)){
          void this.seek(this.loop.start, this.timelineFps, undefined, undefined, true).catch(e => this.fail(String(e)));
          return;
        }
        this.render(detail.delta / 1000*this.speed);
      } catch (error) { this.fail(error instanceof Error ? error.message : String(error)); }
    });
    this.engine.run();
  }
  private fail(message: string) { if (this.dead || this.failed) return; this.audio.stop(); this.failure = new Error(message); this.frameRate.reset();this.sound.mute(); this.syncVideos(); this.engine.stop(); this.onError?.(message); }

  soloSlot:number|undefined;
  async prepare(project: ShaderProject): Promise<PreparedShader> {
    if (this.failure) throw this.failure;
    if (this.dead) throw new Error('GPU 预览不可用，请重新加载。');
    const authored = validateProject(project), generation = ++this.generation;
    const gyro = usesGyro(authored)||[authored.common,...authored.passes.map(p=>p.code)].some(code=>/\biGesture\b/.test(code));
    const {snapshot,linked} = await linkSnapshot(authored); if (linked.length) throw new CompileError(linked);
    const checkCurrent=()=>{
      if(this.dead||generation!==this.generation)throw Error('编译已被较新的操作替代。');
    };
    checkCurrent();
    const result: PreparedShader = { authored, gyro, project: snapshot, passes: [], images: new Map(), videos: new Map(), diagnostics: [], generation };
    const device = this.engine.device;
    try {
      for (const pass of snapshot.passes.filter(p => p.enabled)) {
        checkCurrent();
        const targetFormat=this.inspectFloat&&pass.id==='image'?this.bufferFormat:targetSpec(pass,1,1,this.bufferFormat).format;
        if (pass.id !== 'image' && targetFormat==='rgba16float'&&pass.target?.format!=='rgba16float') result.diagnostics.push({
          pass: pass.id, severity: 'warning', line: 1, column: 1,
          message: '当前 GPU 不支持 32 位浮点纹理过滤，Buffer 已使用 16 位兼容模式。依赖精确相机或位置数据的历史帧效果可能出现拖影。',
        });
        const binding = resolveChannelBindings(pass, snapshot.common);
        result.diagnostics.push(...binding.diagnostics);
        if (binding.diagnostics.some(d => d.severity === 'error')) continue;
        const nativeModule=pass.code.startsWith('// @haiyue-hlsl-module');
        if(nativeModule&&pass.sampling?.some(Boolean))result.diagnostics.push({pass:pass.id,line:1,column:1,severity:'warning',message:'HLSL / Slang · 使用默认纹理采样'});
        const samplers=nativeModule?[]:channelSamplers(device,pass);
        const params=this.soloSlot===undefined?snapshot.parameters:snapshot.parameters?.map(p=>p.slot===this.soloSlot?p:{...p,keys:[]});
        const spatial=pass.id==='image'&&!nativeModule&&pass.code.includes('@shaderlab')?spatialMode(pass.code):undefined;
        if(spatial)this.spatialRenderer??=new SpatialRenderer(device,this.engine);
        const wrapped = wrapShader(pass, snapshot.common, params,0,true);
        const code=nativeModule?wrapped.code:sampledCode(wrapped.code,pass);
        const key=JSON.stringify([pass.id,targetFormat,binding.dimensions,pass.sampling,code]);
        const cached=this.pipelineCache.get(key);
        const instance=(pipeline:GPURenderPipeline,channelLayout:GPUBindGroupLayout)=>{
          const uniform = device.createBuffer({ label: 'ShaderEditor.'+pass.id+'.uniform', size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
          result.passes.push({ spatial,bindings:[], samplers, channelDimensions: binding.dimensions, channelLayout, pass, pipeline, uniform, group: device.createBindGroup({ layout: this.frameLayout, entries: [{ binding: 0, resource: { buffer: uniform } }] }) });
        };
        if(cached){result.diagnostics.push(...cached.messages.map(d=>({...d})));instance(cached.pipeline,cached.channelLayout);continue;}
        const before=result.diagnostics.length;
        const channelLayout = device.createBindGroupLayout({ entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
          {binding:9,visibility:GPUShaderStage.FRAGMENT|GPUShaderStage.VERTEX,texture:{sampleType:"unfilterable-float"}},
          ...samplers.map(s=>({binding:s.binding,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering' as const}})),
          ...binding.dimensions.map((dimension, index) => ({ binding: index + 1, visibility: GPUShaderStage.FRAGMENT,
            texture: { sampleType: 'float' as const, viewDimension: dimension } })),
        ] });
        const layout = device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, spatial?this.spatialRenderer!.layout:this.emptyLayout, channelLayout] });
        device.pushErrorScope('validation');
        const module = device.createShaderModule({ label: `ShaderEditor.${pass.id}`, code });
        // Pop synchronously so overlapping authoring requests cannot interleave error scopes.
        const scopedError = device.popErrorScope();
        const info = await module.getCompilationInfo();
        const validation = await scopedError;
        result.diagnostics.push(...info.messages.map(m => ({ ...wrapped.sourceLocation(m.lineNum), severity: m.type,
          message: channelDiagnostic(m.message, pass), column: m.linePos || 1 })));
        if (validation && !info.messages.some(m => m.type === 'error')) result.diagnostics.push({ pass: pass.id, severity: 'error', message: validation.message, line: 1, column: 1 });
        if (validation || info.messages.some(m => m.type === 'error')) continue;
        try {
          const pipeline = await compileRenderPipeline(device,{ label: `ShaderEditor.${pass.id}`, layout,
            ...(spatial?spatialPipeline(module):{vertex:{module,entryPoint:'hy_vertex'}}),
            fragment:{module,entryPoint:'hy_fragment',targets:[{format:spatial==='volume'?'rgba16float':targetFormat}]} });
          if(this.pipelineCache.size>=16)this.pipelineCache.delete(this.pipelineCache.keys().next().value!);
          this.pipelineCache.set(key,{pipeline,channelLayout,messages:result.diagnostics.slice(before).map(d=>({...d}))});
          instance(pipeline,channelLayout);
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
        checkCurrent();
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
        const retained=this.retainImage(asset.id,urls);
        if(retained){
          result.images.set(asset.id,retained);
          pixels+=retained.width*retained.height*urls.length;
          if(pixels>16_777_216)throw Error('已使用纹理的总像素最多 1600 万。');
          continue;
        }
        let texture: Texture | undefined;
        for (let layer = 0; layer < urls.length; layer++) {
          const response = await fetch(urls[layer]!);
          if (!response.ok) throw new Error('无法载入纹理：' + asset.id);
          const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
          try {
            checkCurrent();
            pixels += bitmap.width * bitmap.height;
            if (Math.max(bitmap.width, bitmap.height) > LIMITS.dimension || pixels > 16_777_216) throw new Error('纹理尺寸最多 4096，已使用图片的总像素最多 1600 万。');
            if (cube && (bitmap.width !== bitmap.height || (texture && texture.width !== bitmap.width))) throw new Error('立方体贴图的六个面必须是尺寸相同的正方形。');
            if (!texture) {
              texture = this.texture(bitmap.width, bitmap.height, 'rgba8unorm', asset.id, cube,true);
              this.imageOwners.set(texture,{urls,count:1});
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
  commit(prepared: PreparedShader, recoveredScene?:ReturnType<ShaderRuntime['sceneSnapshot']>) {
    if (this.failure) throw this.failure;
    if (this.dead || prepared.generation !== this.generation) throw new Error('编译结果已过期。');
    this.profiler.reset();
    const previous = this.active;
    if (!previous || cameraFacing(previous.project) !== cameraFacing(prepared.project)) {
      if (this.cameraTexture) this.retire([this.cameraTexture.texture]);
      this.cameraTexture = undefined; this.cameraTime = 0;
    }
    if(previous?.project.id!==prepared.project.id){this.modelData=undefined;if(previous){if(this.input.recording)void this.saveInput().catch(()=>{});this.audio.stop();this.audio.files.clear();this.input=new StudioInput();}this.speed=1;this.timelineFps=60;this.loop=undefined;this.muted.clear();this.adaptive=false;this.quality=1;this.options=options();this.uv={...defaults};this.spin=0;this.chooseOutput('Basic');}
    const graph=prepared.passes.map(p=>p.pass);
    const plan=renderPlan(graph,prepared.project.common,prepared.project.parameters?.some(p=>p.keys?.length)??false);
    // Keep compatible targets across edits. Reset clears their contents before reuse.
    const compatible=this.targets.size===graph.length && graph.every(pass=>{
      const pair=this.targets.get(pass.id);
      const spec=targetSpec(pass,this.width,this.height,this.bufferFormat);
      return pair&&pair[0]!.width===spec.width&&pair[0]!.height===spec.height&&pair[0]!.texture.format===(pass.id==='image'?(this.inspectFloat?this.bufferFormat:'rgba8unorm-srgb'):spec.format)&&(pair[0]!==pair[1])===plan.history.has(pass.id);
    });
    this.plan=plan;
    const wasSpatial=!!this.spatial;
    this.spatial=prepared.passes.find(p=>p.spatial)?.spatial;
    if(!this.spatial)this.spatialRenderer?.releaseMesh();
    if(wasSpatial!==!!this.spatial&&(this.uv.wire||this.options.face||this.options.clip>=0))this.transform(this.uv);
    this.staticOutput=!this.spatial&&plan.reusable.size===graph.length&&!prepared.project.sound.enabled;
    this.active = prepared;prepared.videos.forEach(s=>s.video.playbackRate=this.speed);this.parametersData=parameterData(prepared.project.parameters); this.soundExportDuration = prepared.project.sound.duration;
    this.sound.onError = message => this.onSoundError?.(message);
    this.sound.load(prepared.audio, prepared.soundRenderer ? (start, count, current) => prepared.soundRenderer!.render(start, count, () => current() && !this.dead && this.active === prepared) : undefined); this.sound.setVolume(prepared.project.sound.volume);
    if (previous) this.releasePrepared(previous);
    if(!compatible)this.releaseTargets();
    else this.dropHistory();
    this.reset();
    this.setMode(prepared.project.preview.mode);
    if(previous?.project.id!==prepared.project.id||
      (previous.project.preview.mesh!==prepared.project.preview.mesh&&this.shape!=='GLB'))this.setMesh(prepared.project.preview.mesh);
    const request=this.sceneRequest?.id===prepared.project.id?this.sceneRequest:undefined;
    if(request)this.sceneRequest=undefined;
    if(recoveredScene)this.applyScene(recoveredScene);
    else if((previous?.project.id!==prepared.project.id||request)&&!this.exportSize){
      if(request&&previous?.project.id===prepared.project.id){
        this.options=options();this.uv={...defaults};this.spin=0;this.chooseOutput('Basic');this.setMesh(prepared.project.preview.mesh);
      }
      this.loadedSceneDraft=false;
      this.sceneReady=this.loadScene(prepared.project.id,request?.draft);
    }
  }
  releasePrepared(prepared: PreparedShader) {
    prepared.soundRenderer?.dispose();
    prepared.videos.forEach(source => source.dispose());
    const released=[...prepared.images.values()].filter(image=>this.releaseImage(image));
    prepared.images.clear();
    this.retire([...prepared.passes.map(p => p.uniform), ...released.map(t => t.texture)]);
  }
  invalidate() { ++this.generation; }
  selectPreview(mode:PreviewMode,mesh:PreviewMesh) {
    this.setMode(mode);
    if(mode==='scene'&&this.shape!==mesh){
      this.setMesh(mesh);
      this.sceneEdited();
    }
  }
  setMode(mode: PreviewMode) {
    this.cancelPointer();
    this.presented=undefined;
    this.mode = mode; this.orbit?.dispose(); this.orbit = undefined;
    this.spatialRenderer?.pointer();
    this.dirty=true;
    this.engine.switchScene(mode === 'scene' && !this.spatial ? this.scene : null);
    if (mode === 'scene') this.orbit = new OrbitControl(this.canvas, this.camera, { minRadius: .05, maxRadius: 250 });
  }
  setMesh(mesh: PreviewMesh) {
    if (this.mesh.geometry !== this.geometries[mesh]) this.cancelPointer();
    this.chooseMesh(mesh,this.geometries[mesh]);
  }
  setMSAA(enabled:boolean) {
    const samples=enabled?4:1;
    this.presented=undefined;
    this.dirty=true;
    this.engine.msaaSamples=samples;
    // A scene snapshots its sample count when created; engine defaults alone
    // do not update the view used to record its actual render passes.
    this.scene.renderView.sampleCount=samples;
  }
  resetCamera() { this.path=undefined;this.lens.fov=Math.PI/4;this.camera.set(3.6, 0.45, 1.25).setTarget(0, 0, 0); }
  private syncVideos() {
    const enabled = this.playing && this.visible && !document.hidden && !this.failed && !this.dead;
    this.gyro.configure(enabled && !!this.active?.gyro && !this.exportSize);
    this.active?.videos.forEach(source => source.play(enabled));
    this.cameraInput.configure(this.active ? cameraFacing(this.active.project) : null, enabled);
  }
  setPlaying(value: boolean) { if(this.seeking){this.seekId++;this.seeking=this.rewinding=false;}if(value!==this.playing){this.frameRate.reset();this.profiler?.reset();}this.playing = value; this.syncSound(); this.syncVideos(); }
  setVisible(value: boolean) { if(value!==this.visible){this.frameRate.reset();this.profiler?.reset();}this.visible = value; this.syncSound(); if (!value) { this.audio.stop();this.cancelPointer(); this.keyboard.release(); this.dirty = true; } this.syncVideos(); if (value && !this.failed) this.engine.run(); else this.engine.stop(); }
  setBufferPreviews(projectId: string, previews: readonly BufferPreview[]) { this.bufferPreviewProject = projectId; this.bufferPreviews?.set(previews); }
  reset() { this.staticInvalid=true;this.seekId++;this.seeking=this.rewinding=false;this.frameRate.reset();this.keyboard.reset(); this.input.reset(); this.active?.videos.forEach(source => source.reset()); this.syncVideos(); this.bufferPreviews?.invalidate(); this.time = 0; this.sound.pause(); this.syncSound(); this.frame = 0; this.delta = 0; this.clearTargets(); this.dirty = true; }
  // Offscreen passes can advance immediately; the surface is presented only inside Haiyue's frame loop.
  step() { this.setPlaying(false); this.active?.videos.forEach(source => source.step(1 / this.timelineFps)); this.render(1 / this.timelineFps, true); }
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
    this.profiler.reset();
    this.releaseTargets();
    for(const compiled of this.active!.passes)compiled.bindings.length=0;
    this.width = width; this.height = height;
    for (const { pass } of this.active!.passes) {
      const spec=targetSpec(pass,width,height,this.bufferFormat),format=pass.id==='image'?(this.inspectFloat?this.bufferFormat:'rgba8unorm-srgb'):spec.format;
      const first=this.texture(spec.width,spec.height,format,pass.id+'.ping');
      this.allocatedTargets.push(first);
      let second=first;
      if(this.plan.history.has(pass.id)){
        second=this.texture(spec.width,spec.height,format,pass.id+'.pong');
        this.allocatedTargets.push(second);
      }
      this.targets.set(pass.id,[first,second]);
    }
    this.reset();
  }
  private passBindings(compiled: CompiledPass, next: number) {
    // Textures change only on project/target replacement, camera resize or feedback swap.
    const slot = this.plan.history.size ? next : 0;
    const cached = compiled.bindings[slot];
    if (cached) return cached;
    const inputs = compiled.pass.channels.map((c, index) => {
      switch (c.kind) {
        case 'camera':
          return this.cameraTexture ?? this.fallback;
        case 'keyboard':
          return this.keyboardTexture;
        case 'builtin':
          return this.active!.images.get('builtin:' + c.texture)!;
        case 'image':
        case 'cubemap':
        case 'video':
          return this.active!.images.get(c.assetId)!;
        case 'buffer':
          return this.targets.get(c.pass)![usesCurrentFrame(compiled.pass.id, c.pass) ? next : this.current]!;
        default:
          return compiled.channelDimensions[index] === 'cube' ? this.fallbackCube : this.fallback;
      }
    });
    const group = this.engine.device.createBindGroup({
      layout: compiled.channelLayout,
      entries: [
        { binding: 9, resource: this.signals.view },
        ...compiled.samplers,
        { binding: 0, resource: this.sampler },
        ...inputs.map((input, i) => ({ binding: i + 1, resource: input.view })),
      ],
    });
    return (compiled.bindings[slot] = { inputs, group });
  }
  private sampleSceneTime(){
    if(this.spatial&&this.exportSize)this.animateView(this.exportTheta);
    else if(this.mode==='scene'&&this.path)this.animateView(0);
    if(this.options?.clip>=0&&this.mesh)attributes.get(this.mesh.geometry)?.play?.(this.time);
  }
  private spatialMesh(){return this.mesh.geometry}
  private render(seconds: number, step = false) {
    if (!this.active || this.dead || this.failed) return;
    if(this.input.recording&&this.input.pendingHits.size>=8)return;
    this.resize();
    if(this.spatial&&this.spatialRenderer!.changed(this.camera,this.lens,this.spatialMesh()))this.dirty=true;
    const advance = this.playing || step;
    if (
      advance &&
      !this.profiler.enabled &&
      !this.dirty &&
      this.staticOutput &&
      !this.input.recording &&
      !this.input.replay &&
      !this.audio.running &&
      !this.signalsDirty
    ) {
      this.delta = Math.min(Math.max(seconds, 0), 0.1);
      this.time += this.delta;
      this.sampleSceneTime();
      this.frame++;
      if (!step) this.frameRate.tick(performance.now());
    } else if (advance || this.dirty) {
      this.dataDirty = true;
      this.delta = advance ? Math.min(Math.max(seconds, 0), 0.1) : 0;
      if (this.frame > 0) this.time = this.sound.position ?? this.time + this.delta;
      const device = this.engine.device,
        encoder = device.createCommandEncoder({ label: 'ShaderEditor.frame' });
      this.sampleSceneTime();
      const recording=this.input.recording,priorFrames=this.input.track.length;
      const hit=this.spatial&&!this.input.frozen&&!(this.input.replay&&this.input.track.length)
        ? this.spatialRenderer!.pick(this.camera,this.lens,this.spatialMesh(),this.width/this.height):undefined;
      const sample = this.input.read(this.time, this.mouse, this.gyro, this.keyboard,hit);
      let bass=0;
      if(recording&&!this.input.recording)void this.saveInput().catch(e=>this.onError?.(String(e)));
      if (this.active.gyro || this.audio.running || this.signalsDirty || this.input.replay) {
        this.signalsDirty = this.audio.running || this.active.gyro || this.input.replay;
        const signals = this.audio.update(sample);bass=signals[4096]??0;
        if (this.audio.running || this.uploadedAudio) {
          device.queue.writeTexture({ texture: this.signals.texture }, signals, { bytesPerRow: 8192 }, [512, 3]);
        } else {
          // The sensor values and bands occupy the first three pixels of row 2.
          device.queue.writeTexture(
            { texture: this.signals.texture, origin: [0, 2] },
            signals,
            { offset: 4096 * 4 },
            [4, 1],
          );
        }
        this.uploadedAudio = this.audio.running;
      }
      if (this.keyVersion !== this.keyboard.version) {
        device.queue.writeTexture(
          { texture: this.keyboardTexture.texture },
          this.keyboard.pixels(),
          { bytesPerRow: 256 * 4 },
          [256, 3],
        );
        this.keyVersion = this.keyboard.version;
      }
      const data = this.frameData;
      data[0] = this.width;
      data[1] = this.height;
      data[2] = 1;
      data[3] = this.time;
      data[4] = this.delta;
      data[5] = this.frame;
      data[6] = this.delta > 0 ? 1 / this.delta : 0;
      data[7] = 44100;
      // Normalized pointer coordinates are independent of preview resolution.
      data[8] = sample.mouse[0]! * this.width;
      data[9] = sample.mouse[1]! * this.height;
      data[10] = sample.mouse[2]! * this.width;
      data[11] = sample.mouse[3]! * this.height;
      if (this.plan.needsDate) {
        const date = new Date();
        data[12] = date.getFullYear();
        data[13] = date.getMonth() + 1;
        data[14] = date.getDate();
        data[15] = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000;
      }
      data.set(this.parametersData, 36);
      writeGyro(data, sample.gyro);
      for (const [id, source] of this.active.videos) {
        if (source.video.readyState >= 2 && !source.video.seeking) {
          const target = this.active.images.get(id)!;
          device.queue.copyExternalImageToTexture({ source: source.video }, { texture: target.texture }, [
            target.width,
            target.height,
          ]);
        }
      }
      const camera = this.cameraInput.read();
      if (camera) {
        if (
          !this.cameraTexture ||
          this.cameraTexture.width !== camera.width ||
          this.cameraTexture.height !== camera.height
        ) {
          if (this.cameraTexture) this.retire([this.cameraTexture.texture]);
          for (const compiled of this.active.passes) compiled.bindings.length = 0;
          this.cameraTexture = this.texture(camera.width, camera.height, 'rgba8unorm', 'camera');
        }
        device.queue.copyExternalImageToTexture({ source: camera.video }, { texture: this.cameraTexture.texture }, [
          camera.width,
          camera.height,
        ]);
        this.cameraTime = camera.time;
      }
      const next = 1 - this.current;
      this.profiler.begin();
      for (const compiled of this.active.passes) {
        if (!compiled.spatial && !this.staticInvalid && !this.profiler.enabled && this.plan.reusable.has(compiled.pass.id)) continue;
        const { inputs, group } = this.passBindings(compiled, next);
        for (let i = 0; i < 4; i++) {
          const c = compiled.pass.channels[i]!,
            input = inputs[i]!,
            offset = 16 + i * 4;
          // The fourth lane contains a gyroscope component, shared by all passes.
          data[offset] = c.kind === 'none' ? 0 : input.width;
          data[offset + 1] = c.kind === 'none' ? 0 : input.height;
          data[offset + 2] = c.kind === 'none' ? 0 : 1;
          data[32 + i] =
            c.kind === 'camera'
              ? this.cameraTime
              : c.kind === 'video'
                ? this.active.videos.get(c.assetId)!.video.currentTime
                : c.kind === 'buffer'
                  ? usesCurrentFrame(compiled.pass.id, c.pass)
                    ? this.time
                    : Math.max(0, this.time - this.delta)
                  : 0;
        }
        const target = this.targets.get(compiled.pass.id)![next]!;
        data[0]=target.width;data[1]=target.height;
        for(let i=0;i<4;i++)data[8+i]=sample.mouse[i]!*(i%2?target.height:target.width);
        device.queue.writeBuffer(compiled.uniform, 0, data);
        target.revision = ++this.contentRevision;
        if(compiled.spatial){
          const geometry=this.spatialMesh();
          this.spatialRenderer!.draw(encoder,target,this.inspectFloat?this.bufferFormat:'rgba8unorm',compiled.spatial,
            geometry,this.camera,this.lens,this.shape==='box',
            this.exportSize?64:Math.max(24,Math.round(64*(this.adaptive?this.quality:1))),
            sample.hit,compiled.pipeline,this.options,this.engine.msaaSamples===4,{capture:recording&&this.input.track.length>priorFrames?{frame:this.input.track[priorFrames]!,owner:this.input}:undefined,direction:[...this.keyLight.direction],color:this.lightColor,audio:bass,sky:this.panorama,env:this.environment.intensity,power:this.keyLight.intensity,time:this.time,custom:!['sphere','box'].includes(this.shape),code:compiled.pass.code},(pass,scene,pipeline,count,instance=0)=>{
              pass.setPipeline(pipeline);
              pass.setBindGroup(0,compiled.group);pass.setBindGroup(1,scene);pass.setBindGroup(2,group);
              if(this.muted.has(compiled.pass.id))return;
              if(instance===2)pass.draw(count,1,0,instance);
              else pass.drawIndexed(count,1,0,0,instance)
            },this.profiler.pass(compiled.pass.id));
          this.profiler.endPass(compiled.pass.id);
          continue;
        }
        const pass = encoder.beginRenderPass({
          label: `ShaderEditor.${compiled.pass.id}`,
          ...this.profiler.pass(compiled.pass.id),
          colorAttachments: [{ view: target.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
        });
        pass.setPipeline(compiled.pipeline);
        pass.setBindGroup(0, compiled.group);
        pass.setBindGroup(1, this.emptyGroup);
        pass.setBindGroup(2, group);
        if (!this.muted.has(compiled.pass.id)) pass.draw(3);
        pass.end();
        this.profiler.endPass(compiled.pass.id);
      }
      this.profiler.resolveInto(encoder);
      this.current = next;
      this.presented = undefined;
      if ((this.mode === 'canvas'||this.spatial) && !step) this.present(this.outputTexture(), encoder);
      device.queue.submit([encoder.finish()]);
      this.staticInvalid = false;
      this.profiler.submitted();
      this.frame++;
      if (this.playing && this.visible && !document.hidden && !step) this.frameRate.tick(performance.now());
      this.dirty = this.keyboard.endFrame();
      this.pressRendered = this.mouse[2]! > 0;
      if (this.releaseAfterFrame) this.releaseMouse();
    }
    const output = this.outputTexture();
    if (this.mode === 'canvas'||this.spatial) {
      if (!step && (this.presented !== output.view || this.presentationChanged())) this.present(output);
    } else if (this.output === 'PBR Multi') {
      const map = (id: string, linear = false) => {
        const source = this.targets.get(id as PassId)?.[this.current];
        return source ? (linear ? this.dataTexture(source) : source.texture) : null;
      };
      this.pbr.baseColorTexture = map(this.maps.base);
      this.pbr.normalTexture = map(this.maps.normal, true);
      this.pbr.metallicRoughnessTexture = map(this.maps.roughness, true);
      this.pbr.roughness = 1;
      this.pbr.emissiveTexture = map(this.maps.emissive);
      this.pbr.emissiveFactor = this.pbr.emissiveTexture ? [1, 1, 1] : [0, 0, 0];
    } else if (this.output === 'PBR Base') this.pbr.baseColorTexture = output.texture;
    else if (this.output === 'PBR Normal') this.pbr.normalTexture = this.dataTexture(output);
    else if (this.output === 'PBR Roughness') this.pbr.metallicRoughnessTexture = this.dataTexture(output);
    else if (this.output === 'PBR Emissive') this.pbr.emissiveTexture = output.texture;
    else if (this.output !== 'UV Grid' && this.material.texture !== output.texture)
      this.material.texture = output.texture;
    if (this.visible && !document.hidden)
      this.bufferPreviews?.render(
        (id) =>
          this.active?.project.id === this.bufferPreviewProject ? this.targets.get(id)?.[this.current] : undefined,
        this.frame,
        step,
      );
    if (this.visible) this.graph?.render((id) => this.targets.get(id)?.[this.current], this.frame, step);
    this.onFrame?.(this.status());
  }
  private outputTexture() {
    return (this.targets.get(this.viewed) ?? this.targets.get('image'))![this.current]!;
  }
  private presented: GPUTextureView | undefined;
  private readonly presentationSize = new Float32Array(4);
  private presentationChanged() {
    const size = this.presentationSize;
    return size[0] !== this.engine.width || size[1] !== this.engine.height || size[2] !== Number(this.checker);
  }
  private present(output: Texture, frame?: GPUCommandEncoder) {
    const device = this.engine.device;
    if (this.presentationChanged()) {
      const size = this.presentationSize;
      size[0] = this.engine.width;
      size[1] = this.engine.height;
      size[2] = Number(this.checker);
      device.queue.writeBuffer(this.presentSize, 0, size);
    }
    const group =
      this.presentations.get(output.view) ??
      device.createBindGroup({
        layout: this.presenter.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: output.view },
          { binding: 1, resource: this.sampler },
          { binding: 2, resource: { buffer: this.presentSize } },
        ],
      });
    this.presentations.set(output.view, group);
    const encoder = frame ?? device.createCommandEncoder({ label: 'ShaderEditor.present' });
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: this.engine.getOutputView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] },
      ],
    });
    pass.setPipeline(this.presenter);
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
    if (!frame) device.queue.submit([encoder.finish()]);
    this.presented = output.view;
  }
  private staging: GPUBuffer | undefined;
  async readImage(id: PassId = 'image', preserve = false) {
    this.assertReady();
    const output = this.targets.get(id)?.[this.current];
    if (!output) throw Error('尚无可读取的渲染结果。');
    const format = id==='image'&&!this.inspectFloat?'rgba8unorm':output.texture.format as 'rgba8unorm'|'rgba16float'|'rgba32float',
      bytes = format === 'rgba32float' ? 16 : format === 'rgba16float' ? 8 : 4,
      stride = Math.ceil((output.width * bytes) / 256) * 256,
      device = this.engine.device;
    // A mapped buffer is exclusively owned by this read until unmap. Keep one
    // idle staging buffer for sequential exports, never share in-flight reads.
    const size = stride * output.height;
    const idle = this.staging;
    this.staging = undefined;
    if (idle && idle.size !== size) idle.destroy();
    const buffer =
      idle?.size === size
        ? idle
        : device.createBuffer({
            size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
    try {
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: output.texture }, { buffer, bytesPerRow: stride }, [
        output.width,
        output.height,
      ]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      this.assertReady();
      const result = decodeReadback(
        new Uint8Array(buffer.getMappedRange()),
        stride,
        output.width,
        output.height,
        format,
        preserve,
      );
      buffer.unmap();
      if (this.exportSize && !this.staging && this.targets.get(id)?.includes(output)) this.staging = buffer;
      return result;
    } finally {
      if (this.staging !== buffer) buffer.destroy();
    }
  }
  private clearTargets() {
    if (!this.targets.size) return;
    const encoder = this.engine.device.createCommandEncoder();
    for (const target of this.allocatedTargets)
      encoder
        .beginRenderPass({
          colorAttachments: [{ view: target.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
        })
        .end();
    this.engine.device.queue.submit([encoder.finish()]);
    this.current = 0;
  }
  private releaseTargets() {
    this.presented = undefined;
    this.staging?.destroy();
    this.staging = undefined;
    this.dropHistory();
    this.clearMaterials();
    if (this.output === 'UV Grid' && this.grid) this.material.texture = this.grid;
    this.retire(this.allocatedTargets.map((t) => t.texture));
    this.allocatedTargets.length = 0;
    this.targets.clear();
  }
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
      if (this.input.replay||!this.active?.passes.some(p => p.pass.channels.some(c => c.kind === 'keyboard')) || event.ctrlKey || event.metaKey || event.altKey || event.code === 'Tab') return;
      event.preventDefault(); if (this.keyboard.down(keyboardCode(event))) this.dirty = true;
    }, options);
    window.addEventListener('keyup', event => { if (!this.input.replay&&this.keyboard.up(keyboardCode(event))) this.dirty = true; }, options);
    this.canvas.addEventListener('blur', releaseKeys, options); window.addEventListener('blur', releaseKeys, options);
    this.canvas.addEventListener('dblclick',event=>{
      if(this.mode!=='scene'||this.input.replay||this.uv.wire&&!this.spatial)return;
      const r=this.canvas.getBoundingClientRect();
      const x=(event.clientX-r.left)/r.width,y=1-(event.clientY-r.top)/r.height;
      const picked=this.spatial?this.spatialRenderer?.lastPick(x,y):undefined;
      const hit=picked===undefined?sceneHit(this.mesh.geometry,this.camera,this.lens,this.width/this.height,x,y):picked;
      if(this.shape==='GLB'&&hit?.part!==undefined){
        this.options={...this.options,part:this.options.part===hit.part?-1:hit.part,material:-1};
        this.transform(this.uv);
      }
      this.fitModel();this.sceneEdited();
    },options);
    let pointer = -1, hold: number | undefined;
    let pending: {x: number; y: number; uv: [number, number]} | undefined;
    const hit = (event: PointerEvent): [number, number] | undefined => {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = (event.clientX - r.left) / r.width, y = 1 - (event.clientY - r.top) / r.height;
      if (this.mode === 'scene') {
        if (x < 0 || x > 1 || y < 0 || y > 1) return;
        if(!this.spatial&&this.uv.wire)return;
        if(this.spatial&&this.spatialRenderer?.dynamicPick)return this.spatialRenderer.lastPick(x,y)?.uv??[x,y];
        const uv=sceneUV(this.mesh.geometry, this.camera, this.lens, this.spatial?this.width/this.height:this.engine.width / this.engine.height, x, y);
        if(uv)for(const i of [0,1] as const)if(uv[i]<0||uv[i]>1)uv[i]-=Math.floor(uv[i]);
        return uv;
      }
      return [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))];
    };
    const hover=(event?:PointerEvent)=>{
      if(!this.spatial||event&&!event.isPrimary)return;
      const rect=this.canvas.getBoundingClientRect();
      const x=event?(event.clientX-rect.left)/rect.width:-1,y=event?1-(event.clientY-rect.top)/rect.height:-1;
      this.spatialRenderer!.pointer(x>=0&&x<=1&&y>=0&&y<=1?[x,y]:undefined);
      this.dirty=true;
    };
    this.canvas.addEventListener('pointermove',hover,options);
    this.canvas.addEventListener('pointerdown',hover,options);
    this.canvas.addEventListener('pointerleave',()=>{if(this.spatial){this.spatialRenderer!.leave();this.dirty=true}},options);
    this.canvas.addEventListener('pointercancel',()=>hover(),options);
    this.canvas.addEventListener('pointerup',e=>{
      if(this.spatial&&e.pointerType!=='mouse'&&e.isPrimary){
        this.spatialRenderer!.endTouch(e.pointerId===pointer&&!!(pending||this.mouse[2]!>0&&!this.pressRendered));
        this.dirty=true;
      }
    },options);
    window.addEventListener('blur',()=>hover(),options);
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
    const fingers=new Map<number,PointerEvent>();
    let distance=0,angle=0;
    const gesture=(e:PointerEvent)=>{
      if(e.pointerType==='mouse')return;
      if(e.type==='pointerdown')fingers.set(e.pointerId,e);
      else if(e.type==='pointermove'){if(!fingers.has(e.pointerId))return;fingers.set(e.pointerId,e)}
      else fingers.delete(e.pointerId);
      const [a,b]=fingers.values();
      if(a&&b){
        const x=b.clientX-a.clientX,y=b.clientY-a.clientY,d=Math.hypot(x,y),t=Math.atan2(y,x);
        if(!distance){distance=Math.max(1,d);angle=t}
        this.input.gesture=[d/distance,Math.atan2(Math.sin(t-angle),Math.cos(t-angle)),a.pressure];
      }else{distance=0;this.input.gesture=[1,0,a?.pressure??0]}
      this.dirty=true;
    }
    for(const event of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'] as const)this.canvas.addEventListener(event,gesture,options);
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
    let orbitStart:string|undefined;
    const watchOrbit=()=>{
      if(this.mode==='scene'&&!this.spin&&!this.path)orbitStart=this.viewpoint().join();
    };
    const orbitEnd=()=>{
      const start=orbitStart,id=this.projectId;orbitStart=undefined;
      if(start)requestAnimationFrame(()=>{
        if(!this.dead&&this.projectId===id&&this.mode==='scene'&&!this.spin&&!this.path&&start!==this.viewpoint().join())this.sceneEdited();
      });
    };
    this.canvas.addEventListener('pointerdown',watchOrbit,options);
    this.canvas.addEventListener('pointerup',orbitEnd,options);
    this.canvas.addEventListener('wheel',()=>{watchOrbit();orbitEnd()},{...options,capture:true});
    const up = (event: PointerEvent) => { if (event.pointerId === pointer) finish(event.type !== 'pointerup'); };
    this.canvas.addEventListener('pointerup', up, options); this.canvas.addEventListener('pointercancel', up, options); this.canvas.addEventListener('lostpointercapture', up, options);
    document.addEventListener('visibilitychange', () => { this.presented=undefined;this.frameRate.reset();this.profiler?.reset();if (document.hidden) {this.audio.stop(); releaseKeys();} this.syncSound(); this.syncVideos(); if (document.hidden) this.engine.stop(); else if (this.visible && !this.failed) this.engine.run(); }, options);
  }
  async dispose() {
    if (this.dead) return; this.dead = true; this.lifecycle.abort(); this.onDeviceLost=undefined; this.audio.stop();this.panorama?.destroy();this.signals?.texture.destroy();this.pipelineCache.clear(); this.gyro.configure(false); this.cameraInput.dispose(); if (this.cameraTexture) this.retire([this.cameraTexture.texture]); await this.sound.dispose(); this.invalidate(); this.engine.stop(); this.orbit?.dispose();
    if (this.errorListener) this.gpu?.removeEventListener('uncapturederror', this.errorListener);
    this.spatialRenderer?.dispose();this.graph?.dispose();this.profiler?.dispose();this.bufferPreviews?.dispose(); this.scene?.destroy(); this.releaseTargets(); if (this.active) this.releasePrepared(this.active);
    await this.gpu?.queue.onSubmittedWorkDone().catch(() => {});
    this.keyboardTexture?.texture.destroy(); this.fallback?.texture.destroy(); this.fallbackCube?.texture.destroy(); this.presentSize?.destroy(); this.engine.destroy();
  }
}
