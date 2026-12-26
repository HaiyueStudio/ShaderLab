import {hyaSampling} from './hyaSampling.js'
import {engineExportIssues,engineExportFiles,type EffectManifest,type EngineTarget} from '../../shared/dist/domain/engineExport.js';
import {validateProject,type ShaderProject} from './model.js';
import {refreshProjectSources} from './sourceProject.js';
import {wrapShader} from './shaders.js';
import {resolveChannelBindings} from './channelBindings.js';
import type {HlslTranslator} from './hlslTypes.js';
import type {WgslTranslator} from './sourceCommon.js';
/** Convert a detached snapshot; authored language variants and drafts remain intact. */
export async function createEnginePackage(project:ShaderProject,hlsl:HlslTranslator,wgsl:WgslTranslator,builtin:(id:string)=>Promise<string>,target:EngineTarget='haiyue'){
 if(target!=='haiyue'){
   const {createPortableEnginePackage}=await import('./portableEnginePackage.js');
   return createPortableEnginePackage(project,target,hlsl,wgsl,builtin);
 }
 const original=validateProject(project),manifest=await compileEffectManifest(original,hlsl,wgsl,builtin);
 return{manifest,files:engineExportFiles(original,manifest)};
}
/** Compile the shared Haiyue ABI without serializing ZIP-only modules or editable sources. */
export async function createEngineManifest(project:ShaderProject,hlsl:HlslTranslator,wgsl:WgslTranslator,builtin:(id:string)=>Promise<string>,startTime=0):Promise<EffectManifest>{
 if(!Number.isFinite(startTime)||startTime<0||startTime>3600)throw Error('Invalid start time');
 return compileEffectManifest(validateProject(project),hlsl,wgsl,builtin,startTime,true);
}
async function compileEffectManifest(original:ShaderProject,hlsl:HlslTranslator,wgsl:WgslTranslator,builtin:(id:string)=>Promise<string>,startTime=0,hya=false):Promise<EffectManifest>{
 const issues=engineExportIssues(original);if(issues.length)throw Error(issues.join('\n'));
 const snapshot=validateProject(original),diagnostics=await refreshProjectSources(snapshot,hlsl,wgsl,startTime);if(diagnostics.length)throw Error(diagnostics.map(v=>v.pass+': '+v.message).join('\n'));
 const passes=snapshot.passes.filter(v=>v.enabled),used=new Set(passes.flatMap(p=>p.channels.flatMap(c=>c.kind==='image'||c.kind==='cubemap'?[c.assetId]:[])));
 const manifest:EffectManifest={format:'haiyue-shader-effect',version:1,name:original.name,parameters:original.parameters??[],presets:original.parameterPresets??[],assets:snapshot.assets.filter(v=>used.has(v.id)),passes:[]};
 const validated=[];
 for(const pass of passes){
   const binding=resolveChannelBindings(pass,snapshot.common);
   if(binding.diagnostics.some(d=>d.severity==='error'))throw Error(binding.diagnostics.map(d=>d.message).join('\n'));
   const wrapped=wrapShader(pass,snapshot.common,snapshot.parameters,startTime),module=hya?hyaSampling(wrapped.code,pass,binding.dimensions):wrapped.code,checked=await wgsl(module,{validateModule:true});
   if(checked.code===null)throw Error(checked.diagnostics.map(d=>{
     const location=wrapped.sourceLocation(d.line);return `${location.pass}:${location.line}:${d.column} ${d.message}`;
   }).join('\n'));
   validated.push({pass,binding,wgsl:module});
 }
 const builtinIds=new Map<string,string>();for(const id of new Set(passes.flatMap(p=>p.channels.flatMap(c=>c.kind==='builtin'?[c.texture]:[])))){let assetId='builtin-'+id;while(manifest.assets.some(v=>v.id===assetId))assetId+='-copy';builtinIds.set(id,assetId);manifest.assets.push({id:assetId,name:id,kind:'image',dataUrl:await builtin(id)});}
 for(const {pass,binding,wgsl} of validated)manifest.passes.push({id:pass.id,wgsl,dimensions:binding.dimensions,channels:pass.channels.map(c=>c.kind==='builtin'?{kind:'image',assetId:builtinIds.get(c.texture)!}:c)});
 return manifest;
}
