import {PASS_LABELS,validateProject,type ShaderProject,type Channel} from './model.js';
import {ENGINE_RUNTIME_SOURCE} from './engineRuntimeSource.js';
import {FrameArchive} from './sharing.js';
import {utf8Length} from './values.js';
export interface EffectPass{id:string;wgsl:string;dimensions:('2d'|'cube')[];channels:Channel[]}
export interface EffectManifest{format:'haiyue-shader-effect';version:1;name:string;parameters:NonNullable<ShaderProject['parameters']>;presets:NonNullable<ShaderProject['parameterPresets']>;assets:ShaderProject['assets'];passes:EffectPass[]}
export const ENGINE_TARGETS = ['haiyue', 'three', 'unity', 'godot', 'playcanvas', 'babylon'] as const;
export type EngineTarget = typeof ENGINE_TARGETS[number];
export type PortableTarget = Exclude<EngineTarget, 'haiyue'>;
export const ENGINE_TARGET_NAMES: Record<EngineTarget, string> = {
  haiyue: 'Haiyue', three: 'Three.js · WebGL 2', unity: 'Unity 6 · URP', godot: 'Godot 4',
  playcanvas: 'PlayCanvas · WebGL 2', babylon: 'Babylon.js · WebGL 2'
};

export function portableExportIssues(project: Readonly<ShaderProject>, target: PortableTarget) {
  const issues: {location: string; reason: 'pass' | 'input' | 'webp'; input?: string}[] = [];
  for (const pass of [...project.passes, project.sound]) {
    if (!pass.enabled) continue;
    if (pass.id !== 'image') issues.push({location: PASS_LABELS[pass.id], reason: 'pass'});
    pass.channels.forEach((channel, index) => {
      const location = PASS_LABELS[pass.id] + ' · iChannel' + index;
      if (channel.kind === 'image') {
        const asset = project.assets.find(value => value.id === channel.assetId);
        if (target === 'unity' && asset?.kind !== 'cubemap' && asset?.dataUrl.startsWith('data:image/webp;')) {
          issues.push({location, reason: 'webp'});
        }
      } else if (channel.kind !== 'none' && channel.kind !== 'builtin') {
        issues.push({location, reason: 'input', input: channel.kind});
      }
    });
  }
  return issues;
}

export function engineExportIssues(project:Readonly<ShaderProject>){const issues:string[]=[];
if(project.passes.some(p=>p.id==='image'&&/^[ \t]*\/\/[ \t]*@shaderlab[ \t]+(surface|volume)\b/m.test(p.code)))issues.push('Surface / Volume 需要三维场景，当前引擎效果与 HYA 仅支持平面着色。请导出完整工程或视频。 / Export a project bundle or video for spatial shaders.');
if(project.sound.enabled)issues.push('Sound：效果组件仅输出纹理，请先关闭声音 / Disable Sound; effect components output textures.');for(const p of project.passes.filter(v=>v.enabled))for(const [i,c] of p.channels.entries())if(['camera','video','keyboard'].includes(c.kind))issues.push(p.id+' · iChannel'+i+'：'+c.kind+' 需要宿主实时输入，请先替换为静态纹理 / Replace live input with a static texture.');return issues;}
export function effectModule(manifest:EffectManifest){return 'export const effectManifest = '+JSON.stringify(manifest,null,2)+';\n'+ENGINE_RUNTIME_SOURCE;}
/** Native has no TextEncoder; allocate the final byte buffer without a number[] copy. */
export function utf8Bytes(text:string){
 const result=new Uint8Array(utf8Length(text));let at=0;
 for(const character of text){
  let n=character.codePointAt(0)!;
  if(n>=0xd800&&n<=0xdfff)n=0xfffd;
  if(n<128)result[at++]=n;
  else if(n<2048){result[at++]=192|(n>>6);result[at++]=128|(n&63);}
  else if(n<65536){result[at++]=224|(n>>12);result[at++]=128|((n>>6)&63);result[at++]=128|(n&63);}
  else{result[at++]=240|(n>>18);result[at++]=128|((n>>12)&63);result[at++]=128|((n>>6)&63);result[at++]=128|(n&63);}
 }
 return result;
}
export function engineExportFiles(project:ShaderProject,manifest:EffectManifest){validateProject(project);const issues=engineExportIssues(project);if(issues.length)throw Error(issues.join('\n'));const files:Record<string,string>={
 'effect.mjs':effectModule(manifest),'effect.d.mts':`import {Component} from '@haiyue/engine/ecs';
export interface EffectOptions {width?:number;height?:number;onTexture?:(texture:GPUTexture,effect:ShaderEffect)=>void;loadTexture?:(device:GPUDevice,asset:unknown)=>Promise<{texture:GPUTexture;width:number;height:number;cube?:boolean;owned?:boolean}>}
export declare class ShaderEffect extends Component {private constructor();static create(engine:{device:GPUDevice;width:number;height:number},options?:EffectOptions):Promise<ShaderEffect>;readonly texture:GPUTexture;readonly parameters:Array<{slot:number;name:string;value:number|string|boolean}>;playing:boolean;time:number;frame:number;render(deltaSeconds?:number):void;resize(width:number,height:number):void;setParameter(slot:number,value:number|string|boolean):void;applyPreset(name:string):void;setMouse(x:number,y:number,clickX?:number,clickY?:number):void;reset():void;destroy():void}
export declare const effectManifest:unknown;`,
 'project.hyshader':JSON.stringify(project,null,2),'manifest.json':JSON.stringify(manifest,null,2),
 'README.md':`# ${project.name}\n\nRequires @haiyue/engine 0.2.0 and WebGPU. No ShaderLab or shader compiler dependency.\n\n\`\`\`js\nimport {ShaderEffect} from './effect.mjs';\n// engine is an initialized HaiyueEngine (or Native engine).\nconst effect = await ShaderEffect.create(engine, {\n  width: 512, height: 512,\n  onTexture(texture) { material.texture = texture; }\n});\nentity.addComponent(effect); // ECS onUpdate advances animation (milliseconds).\n// Alternatively call effect.render(deltaSeconds) in your update hook; use one owner.\n${manifest.parameters[0]?'effect.setParameter('+manifest.parameters[0].slot+', '+JSON.stringify(manifest.parameters[0].value)+'); // use slots and ranges from manifest.json':'// No custom parameter slots in this effect.'}\neffect.resize(1024, 512);\n// On removal: detach from entity, then release GPU resources.\nentity.removeComponent(effect);\neffect.destroy();\n\`\`\`\n\nOutput is a sampleable rgba8unorm texture, with top-left origin. onTexture runs after each render because feedback swaps two textures. Do not retain a stale texture; update BasicMaterial.texture in this callback. Render systems must run after the effect update. No screen surface is acquired.\n\nImage and Buffer A–D, Common, static images/cubemaps/built-ins and all 8 parameter slots are included. Earlier Buffer inputs use this frame; self/forward inputs use the previous frame. Buffers use filterable rgba16float (precision differs from a Web runtime using rgba32float). Resize/reset clears history. Canvas/scene mesh, MSAA and camera controls belong to the host; this component outputs the authored 2D texture.\n\nBrowser images load automatically. Native hosts provide options.loadTexture(device, asset), returning {texture,width,height,cube,owned}; owned defaults to true and resources are released on destroy. Textures must use this engine's device and be sampleable. Camera, video, keyboard and Sound require host integrations and are rejected before export.\n\nTime/delta passed to render are seconds, clamped to 0.1 seconds per step. ECS onUpdate translates Haiyue milliseconds. setMouse uses bottom-left pixel coordinates. playing controls ECS updates; render() is an explicit manual step.\n\nOn GPU device loss, destroy the component and recreate it after the engine is restored. create() rejects shader/upload failures and releases acquired resources. Original editable sources are preserved in project.hyshader.\n`
 };for(const pass of manifest.passes)files['shaders/'+pass.id+'.wgsl']=pass.wgsl;return files;}
export function effectArchive(files:Record<string,string|Uint8Array>){const archive=new FrameArchive();for(const [name,source]of Object.entries(files))archive.add(name,typeof source==='string'?utf8Bytes(source):source);return archive.finish();}
