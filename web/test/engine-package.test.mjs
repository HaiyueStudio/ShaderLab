import test from 'node:test';import assert from 'node:assert/strict';
import {createEngineManifest,createEnginePackage} from '../dist/enginePackage.js';
import {translateWgsl} from '../dist/wgsl.js';
import {BUILTIN_CREATIONS} from '../../shared/dist/domain/creationSeeds.js';
import {effectArchive} from '../../shared/dist/domain/engineExport.js';
const project=()=>structuredClone(BUILTIN_CREATIONS.find(v=>v.id==='builtin-glow').project),unneeded=async()=>{throw Error('unexpected compiler / texture call');};
test('Haiyue export rejects invalid runtime WGSL before reading textures',async()=>{
  const p=project();
  p.passes[4].code='fn mainImage(p:vec2f)->vec4f { return missingFunction(p); }';
  p.passes[4].channels[0]={kind:'builtin',texture:'noise-small'};
  await assert.rejects(createEnginePackage(p,unneeded,translateWgsl,unneeded),/image:1:.*missingFunction/s);
});
test('engine package preserves original sources and embeds only active dependencies with collision-free builtins',async()=>{const p=project(),data='data:image/png;base64,AAAA';p.assets=[{id:'builtin-noise-small',name:'Mine',dataUrl:data},{id:'unused',name:'Unused',dataUrl:data}];p.passes[4].channels=[{kind:'image',assetId:'builtin-noise-small'},{kind:'builtin',texture:'noise-small'},{kind:'none'},{kind:'none'}];const original=structuredClone(p),pack=await createEnginePackage(p,unneeded,translateWgsl,async()=>data);assert.deepEqual(p,original);assert.deepEqual(pack.manifest.assets.map(v=>v.id),['builtin-noise-small','builtin-noise-small-copy']);assert.equal(pack.manifest.passes[0].channels[1].assetId,'builtin-noise-small-copy');assert.match(pack.files['effect.mjs'],/from '@haiyue\/engine\/ecs'/);assert.match(pack.files['shaders/image.wgsl'],/@fragment/);assert.deepEqual(JSON.parse(pack.files['project.hyshader']),p);assert.equal(new DataView(effectArchive(pack.files).buffer).getUint32(0,true),0x04034b50);});
test('GLSL effects export linked WGSL; invalid source and live input fail before emitting a partial package',async()=>{const p=project();p.passes[4].glsl='void mainImage(out vec4 c,in vec2 p){ c=vec4(iParams[0].x,0.0,0.0,1.0); }';p.editorLanguages={image:'glsl'};const pack=await createEnginePackage(p,unneeded,translateWgsl,unneeded);assert.match(pack.manifest.passes[0].wgsl,/@fragment/);assert.match(JSON.parse(pack.files['project.hyshader']).passes[4].glsl,/void mainImage/);p.passes[4].glsl='invalid !';await assert.rejects(()=>createEnginePackage(p,unneeded,translateWgsl,unneeded));p.passes[4].channels[3]={kind:'camera',facing:'user'};await assert.rejects(()=>createEnginePackage(p,unneeded,translateWgsl,unneeded),/iChannel3/);});
test('manifest-only export matches the ZIP ABI without serializing project or manifest files',async()=>{
 const p=project(),before=structuredClone(p),data='data:image/png;base64,AAAA';
 p.passes[4].channels[0]={kind:'builtin',texture:'noise-small'};
 const expected=(await createEnginePackage(p,unneeded,translateWgsl,async()=>data)).manifest;
 const stringify=JSON.stringify;
 let actual;
 try{
  JSON.stringify=function(value,...args){
   if(value?.format==='haiyue-shader'||value?.format==='haiyue-shader-effect')throw Error('Unexpected archive serialization');
   return stringify(value,...args);
  };
  actual=await createEngineManifest(p,unneeded,translateWgsl,async()=>data);
 }finally{JSON.stringify=stringify;}
 assert.deepEqual(actual,expected);
 p.passes[4].channels[0]={kind:'none'};
 assert.deepEqual(p,before);
 await assert.rejects(createEngineManifest({...p,id:''},unneeded,translateWgsl,unneeded),/工程 ID/);
 p.passes[4].code='fn mainImage(p:vec2f)->vec4f{return missingFunction(p);}';
 await assert.rejects(createEngineManifest(p,unneeded,translateWgsl,unneeded),/missingFunction/);
});
