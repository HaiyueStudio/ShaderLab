import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {build} from 'esbuild';
import {runEditorBrowserScenario} from '../../scripts/editor-e2e/browserDriver.mjs';
import {parseAnimation,createAnimationShaderParseOptions} from '@haiyue/animation-spec';
import {createEngineManifest} from '../dist/enginePackage.js';
import {createHyaAsset} from '../dist/hyaPackage.js';
import {translateWgsl} from '../dist/wgsl.js';
import {BUILTIN_CREATIONS} from '../../shared/dist/domain/creationSeeds.js';
const root=resolve(import.meta.dirname,'../..'),out=resolve(root,'artifacts/hya-export',String(Date.now()));mkdirSync(out,{recursive:true});
const base=()=>structuredClone(BUILTIN_CREATIONS.find(item=>item.id==='builtin-gradient').project);
const p=base();p.name='Realtime HYA';p.parameters=[{slot:0,name:'Strength',kind:'float',min:0,max:1,step:.01,value:.25,initial:.25},{slot:1,name:'Color',kind:'color',value:'#00ff00',initial:'#00ff00'}];p.parameterPresets=[{name:'Full',values:{0:1}}];p.passes[4].code='fn mainImage(p:vec2f)->vec4f{return vec4f(iParams[0].x,iTime*0.1,iParams[1].g,1.0);}';
const unexpected=async()=>{throw Error('Unexpected translator or builtin texture');};
const fixture=async(name,project)=>{const manifest=await createEngineManifest(project,unexpected,translateWgsl,unexpected),asset=createHyaAsset(project,manifest,{width:32,height:16,duration:2,loop:false});writeFileSync(resolve(out,name+'.hya'),asset.bytes);};
const feedback=structuredClone(p);feedback.passes[0].enabled=true;feedback.passes[0].code='fn mainImage(p:vec2f)->vec4f{return channel0(p/iResolution.xy)+vec4f(0.1,0.0,0.0,0.0);}';feedback.passes[0].channels[0]={kind:'buffer',pass:'buffer-a'};feedback.passes[4].channels[0]={kind:'buffer',pass:'buffer-a'};feedback.passes[4].code='fn mainImage(p:vec2f)->vec4f{return vec4f(channel0(p/iResolution.xy).r,iParams[0].x,0.0,1.0);}';await fixture('feedback',feedback);
const cube=structuredClone(p),pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';cube.assets=[{id:'cube',name:'Cube',kind:'cubemap',faces:Object.fromEntries(['px','nx','py','ny','pz','nz'].map(face=>[face,pixel]))}];cube.passes[4].channels[0]={kind:'cubemap',assetId:'cube'};cube.passes[4].code='fn mainImage(p:vec2f)->vec4f{return channel0(vec3f(1.0,0.0,0.0));}';await fixture('cube',cube);
const motion=structuredClone(p);
motion.passes[4].code='fn mainImage(p:vec2f)->vec4f{return vec4f(iGyro,1.);}';
await fixture('motion',motion);
const engineRoot=process.env.HAIYUE_ENGINE_ROOT;
if(engineRoot)await build({stdin:{sourcefile:'hya-runtime-check.mjs',resolveDir:resolve(engineRoot),contents:`
import {parseAnimation} from '@haiyue/animation-spec';
import {createAnimationShaderEffects,AnimationShaderEffect,Animation2DComponent,Animation2DSystem,Animation2DRenderSystem} from '@haiyue/extensions/animation';
import {HaiyueEngine,Entity,Camera2D,World} from '@haiyue/engine';
export async function verify(folder){
 const canvas=document.createElement('canvas');canvas.width=128;canvas.height=64;canvas.style.cssText='width:320px;height:160px;position:fixed;right:0;bottom:0;z-index:100000';document.body.append(canvas);
 const engine=new HaiyueEngine({canvas,renderProfile:'simple',timestampQuery:false});await engine.init();const errors=[];engine.device.addEventListener('uncapturederror',event=>errors.push(event.error.message));
 const shaders=createAnimationShaderEffects({device:engine.device,onError:error=>errors.push(String(error))});
 const load=async name=>parseAnimation(await(await fetch(folder+'/'+name+'.hya')).arrayBuffer(),shaders.parse);
 const read=async texture=>{const b=engine.device.createBuffer({size:256,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});try{const encoder=engine.device.createCommandEncoder();encoder.copyTextureToBuffer({texture},{buffer:b,bytesPerRow:256},[1,1]);engine.device.queue.submit([encoder.finish()]);await b.mapAsync(GPUMapMode.READ);const pixel=Array.from(new Uint8Array(b.getMappedRange()).slice(0,4));b.unmap();return pixel;}finally{b.destroy();}};
 const animationDoc=await load('Realtime HYA'),animation=new Animation2DComponent(animationDoc,{autoplay:false,runtimeExtensions:shaders.runtimeExtensions});
 const testWorld=new World(),testOwner=new Entity().addComponent(animation);testWorld.addSystem(new Animation2DSystem());testWorld.addEntity(testOwner);testWorld.update(0,0);const effect=[...shaders.instances][0];await effect.ready;
 const initial=await read(effect.texture);effect.setParameter(0,.75);const parameter=await read(effect.texture);animation.seek(1);testWorld.update(0,0);const timed=await read(effect.texture);effect.applyPreset('Full');const preset=await read(effect.texture);testWorld.removeEntity(testOwner);testWorld.destroy();
 const cameraEntity=new Entity().addComponent(new Camera2D({width:128,height:64,designWidth:32,designHeight:16,viewportMode:'fit'}));
 const scene=engine.createScene({camera:{type:'2d',entity:cameraEntity},render3D:false,render2D:false,gui:false});
 scene.addSystem(new Animation2DSystem(),false);const renderer=new Animation2DRenderSystem(engine,cameraEntity,{loadOp:'clear'});scene.addSystem(renderer);
 const owner=new Entity().addComponent(new Animation2DComponent(animationDoc,{autoplay:false,runtimeExtensions:shaders.runtimeExtensions}));scene.add(owner);
 engine.switchScene(scene);await scene.warmupPipelines();engine.run();const deadline=performance.now()+10000;while(renderer.stats.visualCount<1){if(performance.now()>deadline)throw Error('Shader visual was not drawn');await new Promise(resolve=>requestAnimationFrame(resolve));}await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));engine.stop();await engine.device.queue.onSubmittedWorkDone();
 let feedback,cube,continuous;
 try{
  const movement=await load('motion');
  let gyro=[.25,.5,.75];
  const motion=new AnimationShaderEffect(movement.nodes[0].components[0],[],{device:engine.device,readGyro:()=>gyro});
  try{
    await motion.ready;const values=await read(motion.texture);
    if([64,128,191].some((n,i)=>Math.abs(n-values[i])>1))throw Error('Missing gyro '+values);
    gyro=[0,0,0];motion.apply(1/60);
    if((await read(motion.texture)).slice(0,3).some(Boolean))throw Error('Stale gyro');
  }finally{motion.destroy();}
  const continuousWorld=new World(),previousEffects=new Set(shaders.instances),continuousDoc=await load('Continuous HYA');
  const continuousPlayer=new Animation2DComponent(continuousDoc,{runtimeExtensions:shaders.runtimeExtensions}),continuousOwner=new Entity().addComponent(continuousPlayer);
  continuousWorld.addSystem(new Animation2DSystem());continuousWorld.addEntity(continuousOwner);
  try{
   continuousWorld.update(0,0);const continuousEffect=[...shaders.instances].find(item=>!previousEffects.has(item));await continuousEffect.ready;
   const first=await read(continuousEffect.texture);continuousWorld.update(59950,59950);const before=await read(continuousEffect.texture),frameBefore=continuousEffect.frame;
   continuousWorld.update(60050,100);const after=await read(continuousEffect.texture),time=continuousEffect.time,frameAfter=continuousEffect.frame;
   const visible=!continuousOwner.children[0].children[0].disabled,playing=continuousPlayer.playing,completed=continuousPlayer.completed;
   continuousPlayer.pause();continuousWorld.update(61050,1000);const paused=await read(continuousEffect.texture),pausedTime=continuousEffect.time;
   continuousPlayer.setSpeed(2).play();continuousWorld.update(61150,100);const resumedTime=continuousEffect.time;
   continuousPlayer.seek(0);continuousWorld.update(61150,0);const reset=await read(continuousEffect.texture);
   continuous={first,before,after,time,frameBefore,frameAfter,visible,playing,completed,paused,pausedTime,resumedTime,reset};
  }finally{continuousWorld.destroy();}
  const doc=await load('feedback');feedback=new AnimationShaderEffect(doc.nodes[0].components[0],doc.resources.filter(r=>r.type==='image'),{device:engine.device});await feedback.ready;const first=await read(feedback.texture);feedback.apply(1/30);const second=await read(feedback.texture);feedback.apply(0);const reset=await read(feedback.texture);const cubeDoc=await load('cube');cube=new AnimationShaderEffect(cubeDoc.nodes[0].components[0],cubeDoc.resources.filter(r=>r.type==='image'),{device:engine.device});await cube.ready;const cubePixel=await read(cube.texture);await engine.device.queue.onSubmittedWorkDone();scene.remove(owner);return{initial,parameter,timed,preset,first,second,reset,cubePixel,continuous,rendered:renderer.stats.visualCount,instancesAfterRemoval:shaders.instances.size,errors};
 }finally{feedback?.destroy();cube?.destroy();shaders.dispose();engine.destroy();canvas.remove();}
}
`},bundle:true,format:'esm',outfile:resolve(out,'runtime-check.mjs'),logLevel:'silent'});

const route='web/app-dist/index.html#editor',folder='/'+relative(root,out).replaceAll('\\','/');
const report=await runEditorBrowserScenario({root,route,downloadDirectory:out,failureScreenshotPath:resolve(out,'failure.png'),timeoutMs:120000,
 readinessExpression:'window.shaderEditor?.getStatus()?.ready && shaderEditor.getApplicationState().compile.status==="ready"',
 scenario:async({evaluate,click,waitFor,cdp,assertNoBrowserErrors})=>{
  await evaluate('shaderEditor.open('+JSON.stringify(p)+')');
  const before=await evaluate('JSON.stringify(shaderEditor.getProject())');
  await click('document.getElementById("quick-export")');await click('document.getElementById("quick-export-hya")');
  await waitFor(()=>evaluate('document.getElementById("hya-export")?.open'),'HYA export panel');
  await evaluate('document.getElementById("hya-export-width").value="8192"');await click('document.getElementById("hya-export-download")');
  await waitFor(()=>evaluate('document.querySelector("#hya-export .recovery-error").textContent.includes("2048")'),'invalid size error');
  assert.ok(!readdirSync(out).includes('Realtime HYA.hya'));
  await evaluate('document.getElementById("hya-export-width").value="2048";document.getElementById("hya-export-height").value="2048";document.getElementById("hya-export-duration").value="2";document.getElementById("hya-export-loop").checked=false;');
  await click('document.getElementById("hya-export-download")');await waitFor(()=>readdirSync(out).includes('Realtime HYA.hya'),'standalone HYA download');
  await waitFor(()=>evaluate('document.querySelector("#hya-export .recovery-error").textContent.includes("HYA")&&!document.getElementById("hya-export-download").disabled'),'export completed');
  assert.equal(await evaluate('JSON.stringify(shaderEditor.getProject())'),before);
  const bytes=readFileSync(resolve(out,'Realtime HYA.hya')),parsed=parseAnimation(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),createAnimationShaderParseOptions());
  assert.equal(parsed.canvas.width,2048);assert.equal(parsed.canvas.height,2048);assert.equal(parsed.duration,2);assert.equal(parsed.endBehavior,'hold');
  const screenshot=await cdp.call('Page.captureScreenshot',{format:'png'});writeFileSync(resolve(out,'export-panel.png'),Buffer.from(screenshot.result.data,'base64'));
  await click('document.querySelector("#hya-export header button")');
  const continuous=structuredClone(feedback);continuous.name='Continuous HYA';continuous.passes[4].code='fn mainImage(p:vec2f)->vec4f{return vec4f(channel0(p/iResolution.xy).r,iParams[0].x,iTime/120.0,1.0);}';
  await evaluate('shaderEditor.open('+JSON.stringify(continuous)+')');
  const continuousBefore=await evaluate('JSON.stringify(shaderEditor.getProject())');
  await click('document.getElementById("quick-export")');await click('document.getElementById("quick-export-hya")');
  await evaluate('document.getElementById("hya-export-width").value="32";document.getElementById("hya-export-height").value="16";document.getElementById("hya-export-duration").value="1";');
  await click('document.getElementById("hya-export-unlimited")');
  assert.equal(await evaluate('document.getElementById("hya-export-duration").disabled&&document.getElementById("hya-export-loop").disabled'),true);
  await click('document.getElementById("hya-export-unlimited")');
  assert.equal(await evaluate('document.getElementById("hya-export-duration").disabled||document.getElementById("hya-export-loop").disabled'),false);
  await click('document.getElementById("hya-export-unlimited")');await click('document.getElementById("hya-export-download")');
  await waitFor(()=>readdirSync(out).includes('Continuous HYA.hya'),'continuous HYA download');
  await waitFor(()=>evaluate('!document.getElementById("hya-export-download").disabled'),'continuous export completed');
  assert.equal(await evaluate('JSON.stringify(shaderEditor.getProject())'),continuousBefore);
  assert.equal(await evaluate('document.getElementById("hya-export-duration").disabled&&document.getElementById("hya-export-loop").disabled'),true);
  const continuousBytes=readFileSync(resolve(out,'Continuous HYA.hya')),continuousParsed=parseAnimation(continuousBytes.buffer.slice(continuousBytes.byteOffset,continuousBytes.byteOffset+continuousBytes.byteLength),createAnimationShaderParseOptions());
  assert.equal(continuousParsed.endBehavior,'continue');assert.equal(continuousParsed.duration,60);
  await click('document.querySelector("#hya-export header button")');
  const gpu=engineRoot?await evaluate(`import(${JSON.stringify(folder+'/runtime-check.mjs')}).then(module=>module.verify(${JSON.stringify(folder)}))`):null;
  if(gpu){assert.deepEqual(gpu.initial,[64,0,255,255]);assert.deepEqual(gpu.parameter,[191,0,255,255]);assert.ok(Math.abs(gpu.timed[1]-26)<=1);assert.equal(gpu.preset[0],255);assert.ok(Math.abs(gpu.first[0]-26)<=1);assert.ok(Math.abs(gpu.second[0]-51)<=1);assert.deepEqual(gpu.reset,gpu.first);assert.deepEqual(gpu.cubePixel,[255,0,0,255]);assert.equal(gpu.instancesAfterRemoval,0);assert.ok(gpu.rendered>=1);assert.deepEqual(gpu.errors,[]);}
  if(gpu){const c=gpu.continuous;assert.ok(Math.abs(c.time-60.05)<1e-6);assert.equal(c.frameAfter,c.frameBefore+1);assert.equal(c.visible,true);assert.equal(c.playing,true);assert.equal(c.completed,false);assert.ok(c.after[0]>c.before[0]);assert.ok(c.after[2]>=127);assert.deepEqual(c.paused,c.after);assert.equal(c.pausedTime,c.time);assert.ok(Math.abs(c.resumedTime-60.25)<1e-6);assert.deepEqual(c.reset,c.first);}
  const invalid=structuredClone(p);invalid.passes[4].channels[0]={kind:'keyboard'};await evaluate('shaderEditor.open('+JSON.stringify(invalid)+')');
  await click('document.getElementById("quick-export")');await click('document.getElementById("quick-export-hya")');assert.equal(await evaluate('document.getElementById("hya-export-download").disabled'),true);
  assertNoBrowserErrors();return{status:'passed',download:bytes.byteLength,gpu};
 }});
writeFileSync(resolve(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,...report},null,2));
