import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAnimation,createAnimationShaderParseOptions,decodeHyaDataUri,ANIMATION_SHADER_EFFECT_EXTENSION_ID} from '@haiyue/animation-spec';
import {createEngineManifest} from '../dist/enginePackage.js';
import {createHyaAsset} from '../dist/hyaPackage.js';
import {translateWgsl} from '../dist/wgsl.js';
import {BUILTIN_CREATIONS} from '../../shared/dist/domain/creationSeeds.js';
import {hyaExportOptions,hyaFilename} from '../../shared/dist/domain/hyaExport.js';
const project=()=>structuredClone(BUILTIN_CREATIONS.find(value=>value.id==='builtin-gradient').project);
const unexpected=async()=>{throw Error('Unexpected compiler or builtin request');};
const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';

test('HYA carries live WGSL, eight-slot parameter definitions/presets, feedback and original editable source',async()=>{
  const p=project();p.name='海浪 / Shader';p.passes[0].enabled=true;p.passes[0].code='fn mainImage(p:vec2f)->vec4f{return channel0(p/iResolution.xy)+vec4f(0.1,0.0,0.0,0.0);}';p.passes[0].channels[0]={kind:'buffer',pass:'buffer-a'};p.passes[4].channels[0]={kind:'buffer',pass:'buffer-a'};
  const before=structuredClone(p),manifest=await createEngineManifest(p,unexpected,translateWgsl,unexpected);
  const asset=createHyaAsset(p,manifest,{width:64,height:32,duration:10,loop:false});
  assert.match(asset.filename,/海浪 - Shader\.hya$/);assert.equal(asset.mimeType,'application/vnd.haiyue.animation');
  assert.equal(new DataView(asset.bytes.buffer).getUint16(4,true),3);
  const parsed=parseAnimation(asset.bytes.buffer,createAnimationShaderParseOptions()),component=parsed.nodes[0].components[0];
  assert.deepEqual(parsed.extensionsRequired,[ANIMATION_SHADER_EFFECT_EXTENSION_ID]);assert.equal(parsed.endBehavior,'hold');assert.equal(parsed.duration,10);
  assert.deepEqual(component.size,[64,32]);assert.deepEqual(component.parameters,p.parameters);assert.deepEqual(component.presets,p.parameterPresets??[]);
  assert.deepEqual(component.passes.map(pass=>pass.id),['buffer-a','image']);assert.equal(component.passes[0].channels[0].pass,'buffer-a');
  assert.match(component.passes[1].wgsl,/@fragment/);assert.match(component.passes[1].wgsl,/iParams/);
  const source=decodeHyaDataUri(parsed.resources.find(resource=>resource.id==='shaderlab-project').uri);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(source.bytes)),p);assert.deepEqual(p,before);
  assert.deepEqual(asset.bytes,createHyaAsset(p,manifest,{width:64,height:32,duration:10,loop:false}).bytes);
});
test('HYA embeds only active static resources and preserves cube face order with stable texture IDs',async()=>{
  const p=project();p.assets=[{id:'custom_cube',name:'立方体纹理',kind:'cubemap',faces:Object.fromEntries(['px','nx','py','ny','pz','nz'].map(face=>[face,pixel]))},{id:'unused',name:'Unused',dataUrl:pixel}];
  p.passes[4].channels[0]={kind:'cubemap',assetId:'custom_cube'};p.passes[4].code='fn mainImage(p:vec2f)->vec4f{return channel0(vec3f(1.0,0.0,0.0));}';
  const manifest=await createEngineManifest(p,unexpected,translateWgsl,unexpected),asset=createHyaAsset(p,manifest);
  const parsed=parseAnimation(asset.bytes.buffer,createAnimationShaderParseOptions()),component=parsed.nodes[0].components[0];
  assert.equal(component.textures.length,1);assert.equal(component.textures[0].dimension,'cube');assert.equal(component.textures[0].resources.length,6);
  assert.equal(component.passes[0].channels[0].texture,component.textures[0].id);
  for(const id of component.textures[0].resources)assert.equal(parsed.resources.find(resource=>resource.id===id).uri,pixel);
  assert.equal(parsed.resources.filter(resource=>resource.type==='image').length,6);
});
test('HYA exports and round trips 2048 square without a separate total-pixel restriction',async()=>{
  const p=project(),manifest=await createEngineManifest(p,unexpected,translateWgsl,unexpected);
  for(const [width,height] of [[2048,2048],[2048,1024],[1536,1536]]){
    const asset=createHyaAsset(p,manifest,{width,height});
    const parsed=parseAnimation(asset.bytes.buffer,createAnimationShaderParseOptions());
    assert.deepEqual([parsed.canvas.width,parsed.canvas.height],[width,height]);
    assert.deepEqual(parsed.nodes[0].components[0].size,[width,height]);
  }
});
test('invalid HYA render settings and Windows-reserved filenames are handled',()=>{
  for(const input of [{width:0},{width:2049},{height:2049},{width:1.5},{height:NaN},{duration:0},{duration:Infinity},{loop:1},{unlimited:1}])assert.throws(()=>hyaExportOptions(input));
  assert.equal(hyaFilename('CON'),'ShaderLab-CON.hya');assert.equal(hyaFilename('...'),'ShaderLab-effect.hya');
});
test('unlimited HYA uses a continuous clock rather than a duration cap or a resetting loop',async()=>{
 const p=project(),manifest=await createEngineManifest(p,unexpected,translateWgsl,unexpected);
 const options=hyaExportOptions({unlimited:true,duration:NaN,loop:true});
 assert.equal(options.unlimited,true);assert.equal(options.loop,false);assert.equal(options.duration,60);
 const asset=createHyaAsset(p,manifest,{unlimited:true,duration:1,loop:true});
 const parsed=parseAnimation(asset.bytes.buffer,createAnimationShaderParseOptions());
 assert.equal(parsed.endBehavior,'continue');assert.equal(parsed.duration,60);assert.ok(Number.isFinite(parsed.duration));
 assert.deepEqual(asset.bytes,createHyaAsset(p,manifest,{unlimited:true,duration:3600,loop:false}).bytes);
 assert.equal(hyaExportOptions().unlimited,false);
});
