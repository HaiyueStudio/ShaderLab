import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createSlang from '../../vendor/slang-2026.19/slang-wasm.js';
import {createHlslTranslator} from '../dist/hlsl.js';
import {translateWgsl} from '../dist/wgsl.js';
import {createProject, passOf} from '../dist/model.js';
import {createEnginePackage} from '../dist/enginePackage.js';
import {effectArchive, portableExportIssues} from '../../shared/dist/domain/engineExport.js';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const builtin = async () => png;
const hlsl = createHlslTranslator(() => createSlang({
  wasmBinary:readFileSync(new URL('../../vendor/slang-2026.19/slang-wasm.wasm', import.meta.url))
}));
function fixture() {
  const project = createProject('测试效果');
  project.id = 'engine-test';
  project.common = 'fn paint(uv:vec2f)->vec4f { return channel0(uv) * iParams[2]; }';
  project.assets = [{id:'user-image',name:'image',dataUrl:png},{id:'unused',name:'unused',dataUrl:png}];
  project.parameters = [{slot:2,name:'Tint',kind:'color',value:'#ff8040',initial:'#000000'}];
  project.parameterPresets = [{name:'Dark',values:{2:'#000000'}}];
  const pass = passOf(project,'image');
  pass.code = 'fn mainImage(p:vec2f)->vec4f { return paint(p/iResolution.xy); }';
  pass.channels = [{kind:'image',assetId:'user-image'},{kind:'builtin',texture:'noise-small'},{kind:'image',assetId:'user-image'},{kind:'none'}];
  return project;
}

test('all targets package editable source, linked shader, channel bindings, binary images and parameters', async () => {
  const project = fixture();
  const original = structuredClone(project);
  for (const [target,prefix,entry] of [
    ['three','','effect.mjs'], ['godot','shaderlab/sl-engine-test/','effect.tscn'],
    ['unity','Assets/shaderlab/sl-engine-test/','Effect.shader'],
    ['playcanvas','','effect.mjs'], ['babylon','','effect.mjs']
  ]) {
    const {files, manifest} = await createEnginePackage(project,hlsl,translateWgsl,builtin,target);
    assert.deepEqual(project, original);
    assert.deepEqual(JSON.parse(files['project.hyshader']), original);
    assert.equal(manifest.target,target);
    assert.deepEqual(manifest.channels,['textures/texture-0.png','textures/texture-1.png','textures/texture-0.png',null]);
    assert.deepEqual(manifest.parameterVectors[2],[1,Math.fround(128/255),Math.fround(64/255),1]);
    assert.deepEqual(manifest.presets,original.parameterPresets);
    assert.equal(Object.keys(files).filter(name=>name.includes('/texture-')).length,2);
    assert.deepEqual(files[prefix+manifest.channels[0]], new Uint8Array(Buffer.from(png.split(',')[1],'base64')));
    assert.ok(files[prefix+entry]);
    assert.ok(files['README.md']);
    if (target === 'unity') {
      assert.match(files[prefix+'Effect.hlsl'],/float4 mainImage\b/);
      assert.match(files[prefix+'Effect.shader'],/UniversalPipeline/);
    } else {
      assert.match(files[prefix+manifest.shader],/void mainImage\b/);
      assert.match(files[prefix+manifest.shader],/\biChannel0\b/);
      if (target === 'godot') assert.match(files[prefix+manifest.shader],/shader_type canvas_item/);
      if (target === 'playcanvas' || target === 'babylon') {
        assert.match(files['index.html'],/loadShaderLabEffect/);
        assert.match(files[manifest.shader], target === 'playcanvas'
          ? /mainImage\(slColor, gl_FragCoord\.xy\)/ : /mainImage\(gl_FragColor, gl_FragCoord\.xy\)/);
      }
    }
  }
});

test('portable export uses the active GLSL, HLSL, TypeScript and Slang source instead of its WGSL draft', async () => {
  for (const [language,source] of [
    ['glsl','void mainImage(out vec4 c,in vec2 p){c=vec4(.125,.25,.5,1.); }'],
    ['hlsl','float4 mainImage(float2 p){return float4(.125,.25,.5,1.); }'],
    ['slang','float4 mainImage(float2 p){return float4(.125,.25,.5,1.); }'],
    ['typescript','export function mainImage(p: vec2f): vec4f { return vec4f(0.125, 0.25, 0.5, 1.0); }']
  ]) {
    const project=createProject(language);
    const pass=passOf(project,'image');
    pass.code='fn mainImage(p:vec2f)->vec4f{return vec4f(0.875);}';
    pass[language]=source;
    project.editorLanguages={image:language};
    for (const target of ['three','godot','unity','playcanvas','babylon']) {
      const {files}=await createEnginePackage(project,hlsl,translateWgsl,builtin,target);
      const shader=Object.entries(files).find(([file])=>/\.glsl$|\.gdshader$|Effect\.hlsl$/.test(file))[1];
      assert.match(shader,/0\.125/);
      assert.doesNotMatch(shader,/0\.875/);
    }
  }
});

test('unrepresentable passes and inputs are rejected before compilation or asset reads', async () => {
  const project=fixture();
  passOf(project,'buffer-a').enabled=true;
  passOf(project,'image').channels[0]={kind:'buffer',pass:'buffer-a'};
  passOf(project,'image').channels[1]={kind:'camera',facing:'user'};
  project.assets[0].dataUrl=png.replace('png','webp');
  project.sound.enabled=true;
  assert.deepEqual(portableExportIssues(project,'unity').map(issue=>issue.location),
    ['Buffer A','Image · iChannel0','Image · iChannel1','Image · iChannel2','Sound']);
  const fail=async()=>{throw Error('compiler should not run');};
  await assert.rejects(createEnginePackage(project,fail,fail,fail,'unity'),/iChannel2: Use PNG or JPEG/);
});

test('engine ZIP bytes preserve both typed arrays and text', () => {
  const zip=Buffer.from(effectArchive({'texture.png':new Uint8Array([0,128,255]),'project.hyshader':'雪'}));
  const entries=[];
  for (let offset=0;zip.readUInt32LE(offset)===0x04034b50;) {
    const length=zip.readUInt32LE(offset+18);
    const start=offset+30+zip.readUInt16LE(offset+26)+zip.readUInt16LE(offset+28);
    entries.push(zip.subarray(start,start+length));
    offset=start+length;
  }
  assert.deepEqual(entries,[Buffer.from([0,128,255]),Buffer.from('雪')]);
});
