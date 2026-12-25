import test from 'node:test';import assert from 'node:assert/strict';
import {BUILTIN_CREATIONS} from '../../shared/dist/domain/creationSeeds.js';
import {validateCreation,creationBundle,parseCreationBundle,filterCreations,insertCreationFunction,instantiateTemplate,applyCreationPreset} from '../../shared/dist/domain/creationLibrary.js';
import {CreationLibrary} from '../../shared/dist/application/creation-library.js';
import {ShaderApplication} from '../../shared/dist/application/application.js';
import {engineExportIssues,utf8Bytes} from '../../shared/dist/domain/engineExport.js';
const env={ids:{next:()=>crypto.randomUUID()},clock:{nowISO:()=>new Date().toISOString()}},snippet=()=>structuredClone(BUILTIN_CREATIONS.find(v=>v.id==='builtin-circle')),template=()=>structuredClone(BUILTIN_CREATIONS.find(v=>v.id==='builtin-glow'));
const backend=()=>{const data=new Map();return{data,run:async fn=>{const staged=new Map(data);const result=await fn({get:async k=>structuredClone(staged.get(k)),keys:async()=>[...staged.keys()],set:async(k,v)=>{staged.set(k,structuredClone(v));},remove:async k=>{staged.delete(k);}});data.clear();for(const [k,v]of staged)data.set(k,v);return result;}};};
test('curated functions, effect templates and presets roundtrip; malformed bundles are rejected',()=>{const bundle=creationBundle(BUILTIN_CREATIONS);assert.deepEqual(parseCreationBundle(bundle).items,BUILTIN_CREATIONS);assert.equal(BUILTIN_CREATIONS.length,12);for(const i of BUILTIN_CREATIONS)validateCreation(i);assert.throws(()=>validateCreation({...snippet(),id:1}));assert.throws(()=>validateCreation({...snippet(),sources:{javascript:'alert(1)'}}));assert.throws(()=>validateCreation({...snippet(),sources:{wgsl:'fn mainImage(p:vec2f)->vec4f{return vec4f(1.0);}'}}));assert.throws(()=>parseCreationBundle(JSON.stringify({format:'haiyue-shader-library',version:2,items:[]})));assert.throws(()=>creationBundle([snippet(),snippet()]));});
test('template use forks assets, code and parameter defaults without mutating the saved template',()=>{const item=template(),p=instantiateTemplate(item,'instance','2026-10-26T04:00:00Z');p.parameters[0].value=2;p.passes[4].code+='\n// edit';assert.equal(item.project.parameters[0].value,1);assert.equal(p.id,'instance');assert.equal(item.project.passes[4].code.includes('// edit'),false);});
test('function insertion preserves authored language, detects real definitions and is one undo',()=>{for(const lang of ['wgsl','glsl','hlsl']){const source=lang==='wgsl'?'fn mainImage(p:vec2f)->vec4f{return vec4f(slCircle(p,1.0));}':lang==='glsl'?'void mainImage(out vec4 c,in vec2 p){c=vec4(slCircle(p,1.0));}':'float4 mainImage(float2 p){return float4(slCircle(p,1.0),0,0,1);}';const app=new ShaderApplication(env);app.setSource('image',source,lang);const next=insertCreationFunction(source,snippet(),lang);app.setSource('image',next,lang);assert.throws(()=>insertCreationFunction(next,snippet(),lang),/Name already/);app.undoSource();assert.equal(app.state.project.editorLanguages.image,lang);assert.equal(lang==='wgsl'?app.state.project.passes[4].code:app.state.project.passes[4][lang],source);app.dispose();}});
test('function insertion preserves language directives before global declarations',()=>{const glsl='#version 300 es\n#extension GL_OES_standard_derivatives : enable\nprecision highp float;\nvoid mainImage(out vec4 c,in vec2 p){c=vec4(1.0);}';const g=insertCreationFunction(glsl,snippet(),'glsl');assert.ok(g.startsWith('#version 300 es\n#extension'));assert.ok(g.indexOf('precision highp float;')<g.indexOf('float slCircle'));const wgsl='// device feature\nenable f16;\ndiagnostic(off, derivative_uniformity);\nfn mainImage(p:vec2f)->vec4f{return vec4f(1.0);}';const w=insertCreationFunction(wgsl,snippet(),'wgsl');assert.ok(w.indexOf('diagnostic(')<w.indexOf('fn slCircle'));});
test('preset matches semantic parameters across slots and refuses ambiguous/range/type mismatches atomically',()=>{const preset=structuredClone(BUILTIN_CREATIONS.find(v=>v.id==='builtin-calm')),current=template().project.parameters.map((v,i)=>({...v,slot:7-i})),next=applyCreationPreset(current,preset);assert.equal(next[0].slot,7);assert.equal(next[0].value,.3);assert.equal(current[0].value,1);assert.equal(next[1].value,'#619eff');assert.throws(()=>applyCreationPreset([{...current[0],max:.2,value:.1,initial:.1},current[1]],preset),/out of range/);assert.throws(()=>applyCreationPreset([{...current[0],name:'Other'},current[1]],preset),/mismatch/);assert.throws(()=>applyCreationPreset([...current,{...current[0],slot:5}],preset),/mismatch/);assert.deepEqual(applyCreationPreset([],preset),preset.parameters);});
test('reusable library persists favorites, filters and removal across restarts without touching project records',async()=>{const b=backend();b.data.set('record:precious',{saved:true});const store=new CreationLibrary(b,env.ids.next),item={...snippet(),id:'mine',name:'波纹 🌊',favorite:true};await store.save(item);const restart=new CreationLibrary(b,env.ids.next);assert.equal(filterCreations(await restart.list(),'function','波纹',true)[0].id,'mine');const built=snippet();await store.save({...built,favorite:true});assert.equal((await restart.list()).find(v=>v.id===built.id).favorite,true);await restart.remove('mine');assert.equal((await store.list()).some(v=>v.id==='mine'),false);await assert.rejects(()=>store.remove(built.id));assert.deepEqual(b.data.get('record:precious'),{saved:true});});
test('library import preserves conflicting local assets and validates the whole bundle before writing',async()=>{const b=backend(),store=new CreationLibrary(b,()=> 'imported'),item={...snippet(),id:'mine'};await store.save(item);const before=structuredClone([...b.data]);await assert.rejects(()=>store.import(JSON.stringify({format:'haiyue-shader-library',version:1,items:[{...item,id:'good'},{...item,id:'bad',kind:'unknown'}]})));assert.deepEqual([...b.data],before);const stats=await store.import(creationBundle([{...item,name:'Remote circle'}]));assert.deepEqual(stats,{added:1,skipped:0,conflicts:1});assert.equal((await store.list()).find(v=>v.id==='mine').name,item.name);assert.match((await store.list()).find(v=>v.id==='imported').name,/Imported/);assert.equal((await store.import(await store.export())).added,0);});
test('engine preflight names unsupported active inputs and ignores disabled passes; UTF8 works on Native',()=>{const p=template().project;p.passes[0].channels[0]={kind:'camera',facing:'user'};assert.deepEqual(engineExportIssues(p),[]);p.passes[4].channels[2]={kind:'keyboard'};p.sound.enabled=true;assert.match(engineExportIssues(p).join('\n'),/Sound/);assert.match(engineExportIssues(p).join('\n'),/image · iChannel2/);assert.deepEqual(utf8Bytes('海 🌊 λ'),new TextEncoder().encode('海 🌊 λ'));});
test('export UTF-8 matches TextEncoder for all Unicode widths, malformed surrogates and large media strings',()=>{
 const encoder=new TextEncoder();
 for(const source of ['', '\0\x7f\u0080\u07ff\u0800\uffff\u{10000}\u{10ffff}', '\ud800', '\udc00', 'a\ud800b\udc00🌊', 'data:image/png;base64,'+'ABCD海🌊'.repeat(200_000)]){
  assert.deepEqual(utf8Bytes(source),encoder.encode(source));
 }
});

test('damaged entries are isolated, reserved and only discarded if still invalid', async()=>{
  const b=backend(), lib=new CreationLibrary(b,()=> 'alternate');
  b.data.set('creation:item:broken',{});
  b.data.set('creation:item:wrong',snippet());
  const report=await lib.inspect();
  assert.deepEqual(report.unreadable,['broken','wrong']);
  assert.equal(report.items.length,BUILTIN_CREATIONS.length);
  const asset={...snippet(),id:'custom'};
  await lib.save(asset);
  await assert.rejects(lib.save({...asset,id:'broken'}),/Unreadable/);
  const result=await lib.import(creationBundle([{...asset,id:'broken'}]));
  assert.equal(result.conflicts,1);
  assert.deepEqual(b.data.get('creation:item:broken'),{});
  assert.deepEqual(parseCreationBundle(await lib.export()).items.map(x=>x.id),['custom','alternate']);
  b.data.set('creation:item:wrong',{...asset,id:'wrong'});
  await lib.discardUnreadable(report.unreadable);
  assert.equal(b.data.has('creation:item:broken'),false);
  assert.equal(b.data.has('creation:item:wrong'),true);
  const failing=new CreationLibrary({run:fn=>fn({keys:async()=>['creation:item:io'],get:async()=>{throw Error('read error');}})},env.ids.next);
  await assert.rejects(failing.list(),/read error/);
});

test('200 custom assets and built-in favorites roundtrip without consuming each other’s quota', async()=>{
  const b=backend(), lib=new CreationLibrary(b,env.ids.next);
  const items=Array.from({length:201},(_,i)=>({...snippet(),id:'test-'+i}));
  assert.equal((await lib.import(creationBundle(items.slice(0,188)))).added,188);
  assert.equal((await lib.import(creationBundle(items.slice(0,189)))).added,1);
  await lib.import(creationBundle(items.slice(189,199)));
  await lib.save(items[199]);
  await lib.save({...snippet(),favorite:true});
  const packed=await lib.export();
  assert.equal(parseCreationBundle(packed).items.length,200);
  const other=new CreationLibrary(backend(),env.ids.next);
  assert.equal((await other.import(packed)).added,200);
  assert.equal((await other.list()).find(v=>v.id===snippet().id).favorite,true);
  assert.equal((await other.import(creationBundle(BUILTIN_CREATIONS))).added,0);
  assert.equal(await other.export(),packed);
  await assert.rejects(lib.save(items[200]),/200/);
  await assert.rejects(lib.import(creationBundle([items[200]])),/200/);
  assert.equal(await lib.export(),packed);
  assert.throws(()=>creationBundle(items));
  assert.throws(()=>creationBundle([],['wrong']));
});
