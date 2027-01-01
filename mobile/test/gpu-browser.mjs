import assert from 'node:assert/strict';import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import {build} from 'esbuild';import {runEditorBrowserScenario} from '../../scripts/editor-e2e/browserDriver.mjs';
const root=resolve(import.meta.dirname,'../..'),out=resolve(root,'mobile/artifacts/gpu');mkdirSync(out,{recursive:true});
// Only the platform IO adapters are replaced. The mobile shader graph, Engine,
// WGSL compilation, ping-pong textures and readback execute on a real GPU.
await build({stdin:{resolveDir:root,loader:'ts',contents:
'import {HaiyueEngine} from "@haiyue/engine";import {makeTutorialProject} from "./shared/dist/domain/tutorials/tutorialLabs.js";import {lessonExperiment} from "./web/src/tutorialExperiments.ts";import {cases,errorRatio} from "./web/src/lessonMetrics.ts";import {previewKeys} from "./mobile/src/lesson-input.ts";import {importModel} from "./web/src/modelImport.ts";import {spatialExamples,spatialLessons} from "./web/src/spatialExamples.ts";import {design,designs} from "./mobile/src/creative.ts";import {NativeStudio} from "./mobile/src/studio.ts";import {AudioInput} from "./mobile/src/spectrum.ts";import {PreviewPolicy} from "./mobile/src/preview-policy.ts";import {NativeShaderRuntime} from "./mobile/src/gpu-runtime";import {createProject,passOf} from "./mobile/src/project.ts";import {examples} from "./web/src/examples.js";import {MobileSession} from "./mobile/src/session.ts";import {preparedPreview} from "./shared/dist/ports/preparedPreview.js";import {createSourceConverter} from "./web/src/sourceConversion.js";const canvas=document.querySelector("canvas");const engine=new HaiyueEngine({canvas,renderProfile:"simple",msaaSamples:1,timestampQuery:false});await engine.init();const runtime=new NativeShaderRuntime(engine,()=>{},canvas,(code,options)=>window.__translateNativeHlsl(code,options),undefined,(code,options)=>window.__translateNativeWgsl(code,options));await runtime.initialize();const session=new MobileSession();session.application.connect({convertSource:createSourceConverter({wgsl:(c,o)=>window.__translateNativeWgsl(c,o),hlsl:(c,o)=>window.__translateNativeHlsl(c,o)}),preview:preparedPreview(()=>({prepare:p=>runtime.prepare(p),commit:p=>runtime.commit(p),release:p=>runtime.releasePrepared(p),play:v=>runtime.setPlaying(v),step:()=>runtime.step(),reset:()=>runtime.reset()}))});Object.assign(window,{nativeGraph:{runtime,engine,session,spatialExamples,spatialLessons,importModel,design,designs,NativeStudio,AudioInput,PreviewPolicy,makeTutorialProject,lessonExperiment,cases,errorRatio,previewKeys,createProject,passOf,examples,compile:async p=>{session.open(p);if(!await session.application.compile())throw Error(JSON.stringify(session.application.state.compile));}}});'},bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:resolve(out,'test.js'),plugins:[{name:'browser-io-port',setup(b){
 b.onResolve({filter:/^@nativescript\/core$/},()=>({path:'core',namespace:'ports'}));b.onResolve({filter:/^@nativescript\/canvas$/},()=>({path:'canvas',namespace:'ports'}));b.onResolve({filter:/^@haiyue\/native\/engine$/},()=>({path:'native',namespace:'ports'}));b.onResolve({filter:/^\.\/video$/},()=>({path:'video',namespace:'ports'}));b.onResolve({filter:/^\.\/camera$/},()=>({path:'camera',namespace:'ports'}));
 b.onLoad({filter:/.*/,namespace:'ports'},args=>({loader:'js',contents:args.path==='core'?'export const ImageSource={fromBase64Sync(){throw Error("fixture does not use native image bytes")}};export const knownFolders={currentApp:()=>({path:"/mobile/src"})};export const path={join:(...p)=>p.join("/")};':args.path==='canvas'?'export class ImageAsset{async fromFile(url){this.image=new Image();this.image.src=url;await this.image.decode();}get width(){return this.image.width;}get height(){return this.image.height;}}':args.path==='camera'?'export const openCamera=(...args)=>window.__openNativeCamera?window.__openNativeCamera(...args):Promise.reject(Error("Native camera requires a device"));':args.path==='video'?'export class NativeVideo{constructor(){throw Error("Native decoder needs a real device")}}':'export class NativeCanvasTextures{createCanvas2D(w,h){const c=document.createElement("canvas");c.width=w;c.height=h;const context=c.getContext("2d"),draw=context.drawImage.bind(context);context.drawImage=(image,...rest)=>draw(image.image??image,...rest);return c;}readAtlasPixels(c){return new Uint8Array(c.getContext("2d").getImageData(0,0,c.width,c.height).data);}dispose(){}}'}));
}}]});
writeFileSync(resolve(out,'index.html'),'<!doctype html><canvas width="320" height="180"></canvas><script type="module" src="test.js"></script>');
const report=await runEditorBrowserScenario({root,route:'mobile/artifacts/gpu/index.html',downloadDirectory:out,failureScreenshotPath:resolve(out,'failure.png'),readinessExpression:'typeof nativeGraph!=="undefined"',scenario:async({evaluate,waitFor,assertNoBrowserErrors})=>{
 const disposedDuringStart=await evaluate('('+(async function(g){
  const device=g.engine.device;
  const init={features:device.features,queue:device.queue};
  for(const key of ['createSampler','createTexture','createBindGroupLayout','createBindGroup','createShaderModule'])init[key]=device[key].bind(device);
  let finish, allocations=0;
  init.createRenderPipelineAsync=()=>new Promise(resolve=>{finish=resolve;});
  init.createBuffer=()=>{allocations++;throw Error('Allocated a buffer after disposal');};
  const engine={device:init,format:g.engine.format};
  const closing=new g.runtime.constructor(engine,()=>{},document.querySelector('canvas'));
  const pending=closing.initialize();
  closing.dispose();
  finish({});
  return {initialized:await pending,allocations};
 }).toString()+')(nativeGraph)');
 assert.deepEqual(disposedDuringStart,{initialized:false,allocations:0});
 const compile=async expression=>{await evaluate('(async()=>{await nativeGraph.compile('+expression+');nativeGraph.engine.run();})()');await waitFor(()=>evaluate('nativeGraph.runtime.status().frame>2'),'mobile graph renders');await evaluate('nativeGraph.runtime.setPlaying(false)');};
 await compile('nativeGraph.createProject()');let stats=await evaluate('(async()=>{const r=await nativeGraph.runtime.readImage();return {width:r.width,height:r.height,center:Array.from(r.pixels.slice((Math.floor(r.height/2)*r.width+Math.floor(r.width/2))*4,(Math.floor(r.height/2)*r.width+Math.floor(r.width/2))*4+4))};})()');assert.ok(stats.width>0&&stats.height>0);assert.equal(stats.center[3],255);
 const posters=await evaluate('('+(async function(g){
   const results=[];
   for(const {id,project} of g.spatialExamples()){
     try {
       results.push(await g.runtime.isolated(project,async r=>{
         r.setExportSize({width:352,height:210});
         r.renderExportFrame(0,30);
         const {pixels,width,height}=await r.readImage();
         const c=document.createElement('canvas');c.width=width;c.height=height;
         c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels),width,height),0,0);
         return {id,url:c.toDataURL(),colors:new Set(new Uint32Array(pixels.buffer)).size};
       }));
     } catch(e){throw Error(id+' '+String(e)+' '+JSON.stringify(e.diagnostics));}
   }
   return results;
 }).toString()+')(nativeGraph)');
 assert.equal(posters.length,24);
 for(const {id,url,colors} of posters){
   writeFileSync(resolve(out,id+'.png'),Buffer.from(url.split(',')[1],'base64'));
   assert.ok(colors>64,id+' has '+colors+' colors');
 }
 // Compare the same time sample so animation cannot hide a broken control.
 const stellar=await evaluate('('+(async function(g){
   const metrics={};
   for(const name of ['storm','singularity']){
     const {project}=g.spatialExamples().find(s=>s.id==='space-'+name);
     await g.runtime.isolated(project,async r=>{
       r.setExportSize({width:320,height:240});
       const sample=async(time=0)=>{
         r.setParameters(project.parameters);
         r.renderExportFrame(time,30);
         return (await r.readImage()).pixels;
       };
       const original=await sample(),later=await sample(48);
       project.parameters[3].value=0;
       const alternate=await sample();
       project.parameters[2].value=name === 'storm' ? .1 : .34;
       const adjusted=await sample();
       let warm=0,blue=0,spots=0,texture=0,smooth=0;
       for(let i=0;i<original.length;i+=4){
         if(original[i]>120&&original[i]>original[i+2]+40)warm++;
         if(original[i+2]>original[i]+32)blue++;
         if(alternate[i]>original[i]+75)spots++;
         if(alternate[i]>110&&adjusted[i]>110){
           texture+=Math.abs(alternate[i+1]-alternate[i+5]);
           smooth+=Math.abs(adjusted[i+1]-adjusted[i+5]);
         }
       }
       metrics[name]={warm,blue,spots,detail:texture/Math.max(1,smooth),motion:g.errorRatio([original],[later]),
         tilt:g.errorRatio([original],[alternate]),radius:g.errorRatio([alternate],[adjusted])};
     });
   }
   return metrics;
 }).toString()+')(nativeGraph)');
 const {storm,singularity}=stellar;
 assert.ok(storm.warm>5000&&storm.blue===0&&storm.spots>40&&storm.detail>1.2&&storm.motion>1,JSON.stringify(stellar));
 assert.ok(singularity.warm>600&&singularity.tilt>1&&singularity.radius>1&&singularity.motion>.1,JSON.stringify(stellar));
 const plasma=await evaluate('('+(async function(g){
   const {project}=g.spatialExamples().find(s=>s.id==='space-plasma');
   return g.runtime.isolated(project,async r=>{
     r.setExportSize({width:256,height:192});
     const frame=async(width,hue,time=0)=>{
       project.parameters[2].value=width;
       project.parameters[3].value=hue;
       r.setParameters(project.parameters);
       r.renderExportFrame(time,30);
       return (await r.readImage()).pixels;
     };
     const thin=await frame(.45,0);
     const wide=await frame(2,0);
     const tinted=await frame(2,2);
     const moving=await frame(2,2,45);
     const energy=bytes=>bytes.reduce((sum,v,i)=>sum+(i%4===3?0:v),0);
     return {gain:energy(wide)/energy(thin),hue:g.errorRatio([wide],[tinted]),motion:g.errorRatio([moving],[tinted])};
   });
 }).toString()+')(nativeGraph)');
 assert.ok(plasma.gain>1.08&&plasma.hue>1&&plasma.motion>1,JSON.stringify(plasma));
 const spatial=await evaluate('('+(async function(g){
   const projects=g.spatialLessons();
   const frames=[];
   for(const p of projects)await g.runtime.isolated(p,async r=>{
     r.setExportSize({width:96,height:64});
     r.renderExportFrame(0,30);
     const first=await r.readImage();
     const studio=r.studio=new g.NativeStudio(p.id,()=>{});
     studio.model=await g.importModel(new TextEncoder().encode('v -1 -1 0\nv 1 -1 0\nv 0 1 0\nf 1 2 3').buffer);
     r.applyStudio();
     r.renderExportFrame(1,30);
     const second=await r.readImage();
     frames.push(g.errorRatio([first.pixels],[second.pixels]));
   });
   const p=projects[1];
   g.passOf(p,'image').code='// @shaderlab surface\nfn mainImage(p:vec2f)->vec4f{return vec4f(iHover,iHitUV,length(iHitPosition));}';
   const r=g.runtime;
   await g.compile(p);
   const capture=async action=>{
     r.touch(action,1,160,90,320,180);
     r.renderLiveFrame(30);
     const {pixels,width,height}=await r.readImage();
     return pixels[(Math.floor(height/2)*width+Math.floor(width/2))*4];
   };
   const down=await capture('down'),up=await capture('up');
   r.renderLiveFrame(30);
   const next=await r.readImage();
   const after=next.pixels[(Math.floor(next.height/2)*next.width+Math.floor(next.width/2))*4];
   await capture('down');
   const cancel=await capture('cancel');
   return {frames,down,up,after,cancel};
 }).toString()+')(nativeGraph)');
 assert.ok(spatial.frames.every(change=>change>1),JSON.stringify(spatial));
 assert.equal(spatial.down,255);
 assert.equal(spatial.up,255);
 assert.equal(spatial.after,0);
 assert.equal(spatial.cancel,0);
 const hits=await evaluate('('+(async function(g){
 const p=g.spatialLessons()[1];
 g.passOf(p,'image').code='// @shaderlab surface\nfn mainImage(p:vec2f)->vec4f{return vec4f(iHover,select(0.,1.,iMouse.z>0.),length(iHitPosition),1.);}';
 const r=g.runtime;
 await g.compile(p);
 const color=async (r,frame=false)=>{
   if(frame)r.renderExportFrame(0,30);
   else r.renderLiveFrame(30);
   const {pixels,width,height}=await r.readImage();
   const i=(Math.floor(height/2)*width+Math.floor(width/2))*4;
   return Array.from(pixels.slice(i,i+4));
 };
 const send=action=>r.touch(action,1,160,90,320,180);
 await color(r);send('down');const down=await color(r);send('up');const up=await color(r);const later=await color(r);
 send('down');send('up');const tap=await color(r);
 const s=r.studio=new g.NativeStudio(p.id,()=>{});
 const firstU=()=>r.spatialMesh().textureCoordinates.get(0)[0];
 const before=firstU();
 s.uv.wire=true;
 s.uv.u=.125;
 r.applyStudio();
 if(!s.uv.wire||Math.abs(firstU()-before-.125)>1e-5)throw Error('Spatial preview must retain wire preference and apply UV offsets');
 send('down');await new Promise(ok=>setTimeout(ok,200));s.capture('probe');r.invalidateInput();r.render(.016);s.stop();
 const held=await color(r);
 const frames=s.track.length;
 if(!s.track[0]?.hit)throw Error('Missing recorded hit');
 send('up');
 const replay=await r.isolated(p,async e=>{
 const studio=e.studio=new g.NativeStudio(p.id,()=>{});
 studio.restore(s.snapshot());studio.replay=true;
 e.applyStudio();e.setExportSize({width:320,height:180});
 return color(e,true);
 });
 r.studio=undefined;
 return {down,up,later,tap,held,frames,replay};
}).toString()+')(nativeGraph)');
 for(const key of ['up','tap','held','replay']){
   const [hover,pressed,length]=hits[key];
   assert.ok(hover===255&&pressed===255&&length>240,JSON.stringify(hits));
 }
 assert.equal(hits.later[0],0);
 assert.equal(hits.frames,1);
 const offscreen=await evaluate('('+(async function(g){
   const p=g.createProject('RTT');
   p.preview={mode:'scene',mesh:'box',scale:1};
   g.passOf(p,'image').code='fn mainImage(p:vec2f)->vec4f{return vec4f(.9,.4,.15,1.);}';
   const results=[];
   for(const post of [0,1,2,3,4,5]){
    await g.runtime.isolated(p,async r=>{
      const s=r.studio=new g.NativeStudio(p.id,()=>{});
      s.view.options.post=post;
      s.view.options.lightShadow=1;
      if(post===2)s.view.output='PBR Base';
      r.applyStudio();r.setExportSize({width:324,height:192});r.renderExportFrame(0,30);
      const {width,height,pixels}=await r.readExportFrame(30,true);
      results.push([width,height,pixels[3],...pixels.slice((96*324+162)*4,(96*324+162)*4+4)]);
    });
   }
   return results;
 }).toString()+')(nativeGraph)');
 assert.ok(offscreen.every(([w,h,,r,g,b,a])=>w===324&&h===192&&a>200&&r+g+b>5)&&offscreen[0][2]===0,JSON.stringify(offscreen));
 const recorded=await evaluate('('+(async function(g){
   const p=g.createProject('Dynamic hit recording');
   p.preview={mode:'scene',mesh:'sphere',scale:1};
   g.passOf(p,'image').code='// @shaderlab surface\nfn mainVertex(p:vec3f,n:vec3f,uv:vec2f)->vec3f{return .43*p;} fn mainImage(p:vec2f)->vec4f{return vec4f(iHover,length(iHitPosition),abs(iMouse.x/iResolution.x-iHitUV.x),1.);}';
   const r=g.runtime;await g.compile(p);
   const s=r.studio=new g.NativeStudio(p.id,()=>{});r.applyStudio();
   async function center(r){
     const {pixels,width,height}=await r.readImage(),i=((height>>1)*width+(width>>1))*4;
     return Array.from(pixels.slice(i,i+4))
   }
   r.renderLiveFrame(30);await center(r);
   s.capture('probe');
   for(const x of [.5,.95,.48]){
     r.spatialRenderer.pointer([x,.5]);r.invalidateInput();r.render(.016);
   }
   s.stop();await s.flushHits();
   const live=await center(r);
   const replay=await r.isolated(p,async e=>{
     const t=e.studio=new g.NativeStudio(p.id,()=>{});
     t.restore(s.snapshot());t.replay=true;e.applyStudio();e.setExportSize({width:320,height:180});
     e.renderExportFrame(0,30);return center(e)
   });
   r.studio=undefined;r.releaseInput();
   return {live,replay,hits:s.track.map(f=>f.hit?.point??null)};
 }).toString()+')(nativeGraph)');
 assert.ok(recorded.hits[0]&&recorded.hits[1]===null&&recorded.hits[2]&&recorded.hits[0][0]!==recorded.hits[2][0],JSON.stringify(recorded));
 assert.ok(recorded.replay[0]===255&&recorded.replay[2]<2&&Math.abs(recorded.replay[1]-109)<4,JSON.stringify(recorded));
 const animated=await evaluate('('+(async function(g){
   const p=g.createProject('Animated mesh');
   p.preview={mode:'scene',mesh:'box',scale:1};
   g.passOf(p,'image').code='fn mainImage(p:vec2f)->vec4f{return vec4f(1.);}';
   // The joint moves horizontally while the morph target moves vertically.
   const buffer=new Float32Array([-1,-1,0,1,-1,0,0,1,0, 0,1, 0,0,0,.8,0,0,
     0,0,0, 1,0,0,0,1,0,0,0,1,0,0,0, 0,.8,0,0,.8,0,0,.8,0]);
   const asset={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,1]}],nodes:[{mesh:0,skin:0},{}],skins:[{joints:[1]}],
     meshes:[{primitives:[{attributes:{POSITION:0,JOINTS_0:3,WEIGHTS_0:4},targets:[{POSITION:5}]}]}],
     animations:[{samplers:[{input:1,output:2},{input:1,output:1}],channels:[
       {sampler:0,target:{node:1,path:'translation'}},{sampler:1,target:{node:0,path:'weights'}}]}],
     accessors:['VEC3','SCALAR','VEC3','VEC4','VEC4','VEC3'].map((type,i)=>({type,count:i===1||i===2?2:3,componentType:i===3?5121:5126,bufferView:i})),
     bufferViews:[[0,36],[36,8],[44,24],[68,12],[80,48],[128,36]].map(([byteOffset,byteLength])=>({buffer:0,byteOffset,byteLength})),
     buffers:[{byteLength:buffer.byteLength,uri:'data:application/octet-stream;base64,'+btoa(String.fromCharCode(...new Uint8Array(buffer.buffer)))}]};
   const result=[];
   for(const type of ['image','surface','volume']){
   g.passOf(p,'image').code=(type==='image'?'':'// @shaderlab '+type+'\n')+'fn mainImage(p:vec2f)->vec4f{return vec4f(1.);}';
   await g.runtime.isolated(p,async r=>{
     const s=r.studio=new g.NativeStudio(p.id,()=>{});
     s.model=await g.importModel(new TextEncoder().encode(JSON.stringify(asset)).buffer);
     s.view.options.clip=0;
     Object.assign(s.camera,{theta:0,phi:Math.PI/2});
     r.applyStudio();r.setExportSize({width:192,height:192});
     for(const frame of [0,15,30]){
       r.renderExportFrame(frame,30);
       const {pixels}=await r.readExportFrame(30,true);
       let x=0,y=0,n=0;
       for(let i=3;i<pixels.length;i+=4)if(pixels[i]>128){x+=(i>>2)%192;y+=Math.floor((i>>2)/192);n++}
       result.push([x/n,y/n]);
     }
   });
   }
   return result;
 }).toString()+')(nativeGraph)');
 for(const i of [0,3,6])for(const axis of [0,1]){
   const start=animated[i][axis],middle=animated[i+1][axis],end=animated[i+2][axis];
   assert.ok(Math.abs(start-middle)>3&&Math.abs(start-end)<1,JSON.stringify(animated));
 }
 const effects=await evaluate('('+(async function(g){
   const samples=[];
   const check=async (mode,shader,obj,config,prepare)=>{
     const p=g.createProject('Spatial pixel probe');
     p.preview={mode:'scene',mesh:'sphere',scale:1};
     g.passOf(p,'image').code='// @shaderlab '+mode+'\n'+shader;
     await g.runtime.isolated(p,async r=>{
       const s=r.studio=new g.NativeStudio(p.id,()=>{});
       if(obj)s.model=await g.importModel(new TextEncoder().encode(obj).buffer);
       Object.assign(s.camera,{theta:0,phi:Math.PI/2,radius:3.6});
       r.setExportSize({width:128,height:128});
       for(const [i,params] of config.entries()){
         Object.assign(s.view.options,{bloom:0,...params});
         r.applyStudio();
         prepare?.(r.spatialMesh());
         r.spatialRenderer.pointer([.5,.5]);
         r.renderExportFrame(i,30);
         const {pixels}=await r.readImage();
         const at=4*(128*64+64);
         samples.push(Array.from(pixels.slice(at,at+4)));
       }
     })
   };
   await check('surface','fn mainVertex(p:vec3f,n:vec3f,uv:vec2f)->vec3f{return p*.43;} fn mainImage(p:vec2f)->vec4f{return vec4f(iHover,length(iHitPosition),iHitNormal.z,1.);}',null,[{}]);
   const triangle=(z,i)=>'v -1 -1 '+z+'\nv 1 -1 '+z+'\nv 0 1 '+z+'\nf '+(3*i+1)+' '+(3*i+(i%2?3:2))+' '+(3*i+(i%2?2:3))+'\n';
   const slabs=[.9,.8,.4,.3,-.3,-.4,-.8,-.9].map(triangle).join('');
   await check('volume','fn mainImage(p:vec2f)->vec4f{return vec4f(f32(iVolumeLayerCount)/4.,f32(iVolumeLayer),iVolumeRange.y-iVolumeRange.x,.5);}',slabs,[{layers:1},{layers:2}]);
   const mirror='v -1 -1 1\nv .35 -1 -.35\nv 0 1 0\nf 1 2 3\nv .28 -1 .06\nv 1 -1 .06\nv .28 1 .06\nf 4 5 6\n';
   await check('surface','fn mainImage(p:vec2f)->vec4f{return vec4f(select(0.,1.,iPosition.x>.18),0.,0.,1.);}',mirror,[{ssr:0},{ssr:1},{ssr:1,exposure:.5},{ssr:1,exposure:.25}]);
   await check('surface','fn mainImage(p:vec2f)->vec4f{return vec4f(iNormal.x,iNormal.z,abs(dot(iNormal,iTangent)),1.);}',triangle(0,0),[{}],mesh=>{
     for(let k=0;k<mesh.normals.length;k+=3)mesh.normals.set([Math.SQRT1_2,0,Math.SQRT1_2],k);
     mesh.setSkinning({joints:new Float32Array(12),weights:new Float32Array([1,0,0,0,1,0,0,0,1,0,0,0]),jointMatrices:new Float32Array([2,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])});
   });
   await check('volume','fn mainImage(p:vec2f)->vec4f{let w=fwidth(p.x);if(iVolumeRange.y<=iVolumeRange.x||iVolumeLayer>=iVolumeLayerCount){discard;}return vec4f(.75,.25,0.,w);}',null,[{layers:0},{layers:1},{layers:2}]);
   return samples;
 }).toString()+')(nativeGraph)');
 assert.ok(effects[0][0]===255&&Math.abs(effects[0][1]-110)<5&&effects[0][2]>235,JSON.stringify(effects));
 assert.ok(Math.abs(effects[1][0]-128)<3&&effects[2][0]>250&&effects[2][3]>effects[1][3],JSON.stringify(effects));
 assert.ok(Math.abs(effects[5][0]*2-effects[4][0])<4&&Math.abs(effects[6][0]*4-effects[4][0])<6,JSON.stringify(effects));
 assert.ok(Math.abs(effects[7][0]-114)<3&&Math.abs(effects[7][1]-228)<3&&effects[7][2]<2,JSON.stringify(effects));
 for(const v of effects.slice(-3))assert.ok(Math.abs(v[0]-191)<2&&v[3]===255,JSON.stringify(effects));
 assert.ok(effects[4][0]>effects[3][0]+20,JSON.stringify(effects));
 const cloud=await evaluate('('+(async function(g){
   const centers=[];
   for(const offset of [0,.5]){
     const p=g.createProject('Particle displacement probe');
     p.preview={mode:'scene',mesh:'sphere',scale:1};
     g.passOf(p,'image').code='// @shaderlab surface\nfn mainVertex(p:vec3f,n:vec3f,uv:vec2f)->vec3f{return p*.23+vec3f('+offset.toFixed(1)+',0.,0.);} fn mainImage(p:vec2f)->vec4f{return vec4f(0.);}';
     await g.runtime.isolated(p,async r=>{
       const s=r.studio=new g.NativeStudio(p.id,()=>{});
       Object.assign(s.camera,{theta:0,phi:Math.PI/2,radius:3.6});
       Object.assign(s.view.options,{particles:3,bloom:0});
       r.setExportSize({width:192,height:192});
       r.applyStudio();
       r.renderExportFrame(0,30);
       const {pixels}=await r.readImage();
       let sum=0,count=0;
       for(let i=0;i<pixels.length;i+=4)if(pixels[i]>40||pixels[i+1]>40){sum+=i/4%192;count++;}
       centers.push([sum/count,count]);
     });
   }
   return centers;
 }).toString()+')(nativeGraph)');
 assert.ok(cloud.every(v=>v[1]>150)&&Math.abs(cloud[0][0]-95.5)<3&&cloud[1][0]-cloud[0][0]>25,JSON.stringify(cloud));
 const spatialTools=await evaluate('('+(async function(g){
   const p=g.spatialExamples().find(x=>x.id==='space-chrome').project,r=g.runtime;
   const s=r.studio=new g.NativeStudio(p.id,()=>{});
   const colors=async ()=>{
     r.renderLiveFrame(30);
     const {pixels}=await r.readImage();
     return new Set(new Uint32Array(pixels.buffer)).size;
   };
   const results=[];
   try{
     await g.compile(p);
     r.setMSAA(true);
     for(const inspect of [0,1,2,3,4,5,6,7,8,9,10,11]){
       Object.assign(s.view.options,{inspect,face:2,blend:1,ry:22,exposure:.87,shadow:.25,tone:1});
       r.applyStudio();
       results.push(await colors());
     }
     for(const particles of [1,2,3]){
       Object.assign(s.view.options,{inspect:0,particles,detail:1});
       s.view.skyPreset='Dusk';s.view.options.reflection=.3;s.view.options.ssr=.65;
       r.applyStudio();results.push(await colors());
     }
     s.view.options.particles=0;s.view.options.detail=0;
     const vol=g.spatialExamples().find(x=>x.id==='space-nebula').project;
     await g.compile(vol);
     s.view.options.inspect=0;s.view.options.blend=0;s.view.shape='capsule';s.view.options.layers=1;
     r.applyStudio();
     results.push(await colors());
     return results;
   }finally{r.setMSAA(false);r.studio=undefined}
 }).toString()+')(nativeGraph)');
 assert.ok(spatialTools.length===16&&spatialTools.every(n=>n>1),JSON.stringify(spatialTools));
 const templates=await evaluate('('+(async function(g){
  const results=[];
  for(let i=0;i<g.designs.length;i++){
    const p=g.design(i);
    results.push(await g.runtime.isolated(p,async r=>{
      r.policy=new g.PreviewPolicy();r.policy.scale=.25;r.policy.fps=15;
      r.setExportSize({width:96,height:48});
      const render=async()=>{r.renderExportFrame(0,30);const image=await r.readImage();
        if(image.width!==96||image.height!==48)throw Error('Quality setting leaked into export');
        return image.pixels};
      const before=await render();
      p.parameters[1].value=2.85;r.setParameters(p.parameters);
      const after=await render();return g.errorRatio([before],[after]);
    }))
  }
  return results;
 }).toString()+')(nativeGraph)');
 for(const [i,d] of templates.entries())assert.ok(d>1,'Expected a visible template parameter change '+i+' '+d);
 const extended=await evaluate('('+(async function(g){
 const p=g.createProject()
 g.passOf(p,'image').code='fn mainImage(p:vec2f)->vec4f{return vec4f(iOrientation.x, iTouches[0].y, audioFFT(4.1/511.), iAudioLevel);}'
 return g.runtime.isolated(p,async r=>{
  r.studio=new g.NativeStudio(p.id,()=>{})
  r.simulation=[.25,0,0]
  r.audioInput=new g.AudioInput({rate:44100,read(_t,w){for(let i=0;i<w.length;i++)w[i]=Math.sin(i*2*Math.PI*4/1024)}})
  r.touch('down',1,16,12,64,48)
  r.setExportSize({width:64,height:48})
  r.renderExportFrame(0,30)
  return Array.from((await r.readImage()).pixels.slice(0,4))
 })
 }).toString()+')(nativeGraph)')
 assert.ok(extended.every((v,i)=>Math.abs(v-[64,191,255,180][i])<=2),'input uniform values: '+extended)
 const nativeSampling=await evaluate('('+(async function(g){
  const p=g.createProject(),buffer=g.passOf(p,'buffer-a'),image=g.passOf(p,'image');
  buffer.enabled=true;
  buffer.target={format:'rgba8unorm',scale:1};
  buffer.code='fn mainImage(p:vec2f)->vec4f{return select(vec4f(1.,0.,0.,1.),vec4f(0.,0.,1.,1.),p.x>iResolution.x*0.5);}';
  image.channels[0]={kind:'buffer',pass:'buffer-a'};
  image.channels[1]={kind:'buffer',pass:'buffer-a'};
  image.sampling=[{filter:'nearest',wrap:'clamp-to-edge',lod:0},{filter:'nearest',wrap:'repeat',lod:0},null,null];
  image.code='fn mainImage(p:vec2f)->vec4f{return vec4f(channel0(vec2f(1.25,0.5)).b,channel1(vec2f(1.25,0.5)).r,channel0(vec2f(.49,.5)).r,1.);}';
  const pixel=await g.runtime.isolated(p,async r=>{
    r.setExportSize({width:16,height:16});r.renderExportFrame(0,30);
    return Array.from((await r.readImage()).pixels.slice(0,4));
  });
  buffer.code='fn mainImage(p:vec2f)->vec4f{return vec4f(-2.,iTime,iTimeDelta,iFrameRate);}';
  const frames=await g.runtime.isolated(p,async r=>{
    r.setExportSize({width:16,height:16});
    const read=async i=>{r.renderExportFrame(i,30);return Array.from((await r.readImage("buffer-a")).raw.slice(0,4))};
    const first=await read(0),direct=await read(12);
    for(let i=0;i<12;i++)r.renderExportFrame(i,30);
    return {first,direct,sequential:await read(12)};
  },'buffer-a');
  return {pixel,...frames};
 }).toString()+')(nativeGraph)');
 assert.deepEqual(nativeSampling.pixel,[255,255,255,255]);
 assert.deepEqual(nativeSampling.first,[-2,0,0,0]);
 assert.deepEqual(nativeSampling.direct,nativeSampling.sequential);
 assert.ok(Math.abs(nativeSampling.direct[1]-.4)<.001&&Math.abs(nativeSampling.direct[2]-1/30)<.001);
 assert.equal(nativeSampling.direct[3],30);
 const keyboardLessons=await evaluate('('+(async function(g){
  const results={};
  for(const id of ['keyboard-held','keyboard-toggle','keyboard-movement']){
   const initial=g.makeTutorialProject(id,g.createProject), ex=g.lessonExperiment(id);
   const frames=p=>g.runtime.isolated(p,async r=>{
    const samples=[];
    for(const c of g.cases){
     r.setExportSize(c);
     for(let i=0;i<=c.n;i++){
      g.previewKeys(r.keyboard,i);
      r.renderExportFrame(i,30);
     }
     samples.push((await r.readImage(ex.pass)).pixels);
    }
    return samples;
   });
   results[id]=g.errorRatio(await frames(initial),await frames(ex.apply(initial,ex.rule.target).project));
  }
  return results;
 }).toString()+')(nativeGraph)');
 for(const [id,distance] of Object.entries(keyboardLessons))assert.ok(distance>.001,id+' grading has no visible signal');
 const samples=await evaluate('nativeGraph.examples().map(e=>({id:e.id,name:e.project.name}))');assert.equal(samples.length,8);
 for(const [index,sample] of samples.entries()){await evaluate('nativeGraph.runtime.setPlaying(true)');await compile('nativeGraph.examples()['+index+'].project');const r=await evaluate('nativeGraph.runtime.status()');assert.ok(r.frame>2,sample.name);const colors=await evaluate('(async()=>{const {pixels}=await nativeGraph.runtime.readImage();const colors=new Set();for(let i=0;i<pixels.length;i+=4)colors.add(pixels[i]+","+pixels[i+1]+","+pixels[i+2]);return colors.size;})()');assert.ok(colors>8,sample.name+' must render visible shader content');}
 const puzzleSwipes=await evaluate('('+(async function(g){
  const r=g.runtime,results=[],format=r.bufferFormat;
  // Android commonly uses half-float feedback; fractional touch origins must not retrigger.
  r.bufferFormat='rgba16float';
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const step=async(n=3)=>{for(let i=0;i<n;i++){const frame=r.status().frame;r.step();await new Promise(resolve=>{const wait=()=>r.status().frame>frame?resolve():requestAnimationFrame(wait);requestAnimationFrame(wait);});}};
  const read=async()=>{const image=await r.readImage(),base=(image.height-1)*image.width*4;return {tiles:Array.from({length:16},(_,i)=>image.pixels[base+i*4]),empty:image.pixels[base+16*4],moves:image.pixels[base+16*4+1]};};
  // Use screen coordinates independently of the chosen render scale.
  const touch=(action,x=160.3,y=90.7)=>r.touch(action,1,x,y,320,180);
  for(const scale of [1,.25]){
   const p=g.examples().find(e=>e.id==='puzzle').project;p.preview.scale=scale;
   p.common=p.common.replace('PUZZLE_SHUFFLE_STEPS: i32 = 64','PUZZLE_SHUFFLE_STEPS: i32 = 0');
   g.passOf(p,'image').code=g.passOf(p,'image').code.replace('  return vec4f(color, 1.0);','  if (i32(fragCoord.y) == 0 && i32(fragCoord.x) < COUNT + 2) { return dataAt(iChannel1, i32(fragCoord.x)) / vec4f(255.0, 255.0, 255.0, 1.0); }\n  return vec4f(color, 1.0);');
   await g.compile(p);r.setPlaying(false);await step();
   let state=await read();check(state.empty===15&&state.moves===0,'Puzzle starts solved');
   touch('down');await step();touch('move',161,91);await step();touch('up',161,91);await step();
   check((await read()).moves===0,'Touch jitter must not slide a tile');
   for(const [direction,dx,dy] of [[2,36,9],[4,9,36],[1,-36,9],[3,9,-36]]){
    const next=state.empty+({1:1,2:-1,3:4,4:-4}[direction]),tiles=[...state.tiles];
    [tiles[state.empty],tiles[next]]=[tiles[next],tiles[state.empty]];
    touch('down');await step();touch('move',160.3+dx,90.7+dy);await step(8);
    const held=await read();check(JSON.stringify(held.tiles)===JSON.stringify(tiles),'Native touch must move the expected tile');
    touch('move',160.3-dx,90.7-dy);await step();touch('up',160.3-dx,90.7-dy);await step();
    const moved=await read();check(moved.moves===state.moves+1&&moved.empty===next,'A held, reversed or released swipe must only move once');state=moved;
   }
   // All events arrive before a render: the queued press still carries the swipe.
   touch('down',140,90);touch('move',176,90);touch('up',176,90);await step();
   state=await read();check(state.moves===5&&state.empty===14,'A quick swipe between frames must not be lost');
   results.push({scale,format:r.bufferFormat,moves:state.moves,empty:state.empty,status:'passed'});
  }
  r.bufferFormat=format;
  return results;
 }).toString()+')(nativeGraph)');
 assert.equal(puzzleSwipes.length,2);
 const keyboardFrames=await evaluate('('+(async function(g){
  const r=g.runtime,results=[];
  for(const optimized of [false,true]){
   r.optimizeFrameWork=optimized;
   const p=g.createProject(),image=g.passOf(p,'image');image.channels[0]={kind:'keyboard'};
   image.code='fn mainImage(p:vec2f)->vec4f{return vec4f(textureLoad(iChannel0,vec2i(65,2),0).r,textureLoad(iChannel0,vec2i(65,1),0).r,textureLoad(iChannel0,vec2i(65,0),0).r,1.0);}';
   await g.compile(p);r.setPlaying(false);r.keyboard.reset();
   const check=async(expected)=>{const frame=r.status().frame;await new Promise(resolve=>{const done=()=>{if(r.status().frame>frame){g.engine.off('after-update',done);resolve();}};g.engine.on('after-update',done);r.step();});const x=await r.readImage(),pixel=Array.from(x.pixels.slice(0,3));if(JSON.stringify(pixel)!==JSON.stringify(expected))throw Error('Keyboard GPU pixel mismatch '+pixel+' vs '+expected);results.push({optimized,pixel});};
   await check([0,0,0]);r.keyboard.down(65);await check([255,255,255]);await check([255,0,255]);
   r.keyboard.up(65);await check([0,0,255]);r.keyboard.down(65);r.keyboard.up(65);await check([0,255,0]);
   r.keyboard.release();await check([0,0,0]);r.keyboard.down(65);r.keyboard.reset();await check([0,0,0]);
  }
  r.optimizeFrameWork=true;return results;
 }).toString()+')(nativeGraph)');
 const cameraFrames=await evaluate('('+(async function(g){
  let opened=0,closed=0,reads=0;
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  window.__openNativeCamera=async()=>{
   opened++;const canvas=document.createElement('canvas');canvas.width=64;canvas.height=32;const ctx=canvas.getContext('2d');
   return {read(){reads++;ctx.fillStyle=`rgb(255,${reads%128},0)`;ctx.fillRect(0,0,64,16);ctx.fillStyle=`rgb(0,${reads%128},255)`;ctx.fillRect(0,16,64,16);return {image:canvas,time:1+reads/60,release(){}};},close(){closed++;}};
  };
  const r=g.runtime,p=g.createProject(),a=g.passOf(p,'buffer-a'),image=g.passOf(p,'image');
  a.enabled=true;a.channels[0]={kind:'camera',facing:'environment'};a.code='fn mainImage(p:vec2f)->vec4f {if(p.x<1.0){return vec4f(iChannelResolution[0].xy/255.0,fract(iChannelTime[0]),1.0);}return channel0(p/iResolution.xy);}';
  image.channels[0]={kind:'buffer',pass:'buffer-a'};image.code='fn mainImage(p:vec2f)->vec4f{return channel0(p/iResolution.xy);}';
  const frames=async(n=5)=>{const frame=r.status().frame;await new Promise(resolve=>{const wait=()=>r.status().frame>=frame+n?resolve():requestAnimationFrame(wait);requestAnimationFrame(wait);});};
  const sample=async()=>{const {pixels,width:w,height:h}=await r.readImage(),at=(x,y)=>Array.from(pixels.slice((y*w+x)*4,(y*w+x)*4+4));return {top:at(w>>1,h>>2),bottom:at(w>>1,h*3>>2),metadata:at(0,h>>1)};};
  await g.compile(p);r.setPlaying(true);await frames();const first=await sample();
  check(first.top[0]>250&&first.bottom[2]>250,'Native camera → Buffer → Image preserves top/bottom orientation');
  check(Math.abs(first.metadata[0]-64)<2&&Math.abs(first.metadata[1]-32)<2&&first.metadata[2]>0,'Native camera dimensions and channel time are bound');
  await g.compile(p);r.setPlaying(true);await frames();check(opened===1,'Same-lens recompile does not reopen native camera');
  r.setCaptureVisible(false);check(closed===1,'Background/hidden preview closes native camera');
  r.setCaptureVisible(true);await frames();check(opened===2,'Foreground preview resumes native camera');
  r.setPlaying(false);check(closed===2,'Pause closes native camera');
  a.channels[0]={kind:'none'};await g.compile(p);r.setPlaying(true);await frames();check(opened===2,'Removing camera input cannot reacquire it');
  delete window.__openNativeCamera;return {status:'passed',opened,closed,reads,firstFrame:first};
 }).toString()+')(nativeGraph)');
 const hlsl=await evaluate('('+(async function(g){
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const iframe=document.createElement('iframe');iframe.src='/mobile/generated/compiler/index.html';
  await new Promise((resolve,reject)=>{iframe.onload=resolve;iframe.onerror=reject;document.body.append(iframe);});
  const compiler=iframe.contentWindow.nativeShaderCompiler;let id=0;
  const translate=async(method,code,options)=>{
   const token='gpu-'+(++id);compiler[method](token,code,options);
   for(let i=0;i<300;i++){const result=compiler.take(token);if(result)return JSON.parse(result);await new Promise(r=>setTimeout(r,100));}
   throw Error('Local shader compiler timed out');
  };
  window.__translateNativeHlsl=(c,o)=>translate('hlsl',c,o);window.__translateNativeWgsl=(c,o)=>translate('start',c,o);
  const p=g.createProject(),image=g.passOf(p,'image'),buffer=g.passOf(p,'buffer-a');
  p.commonHlsl='float gain(float x){return x*.5;}';
  p.editorLanguages={common:'hlsl',image:'hlsl','buffer-a':'hlsl',sound:'hlsl'};
  buffer.enabled=true;buffer.hlsl='float4 mainImage(float2 p){return float4(gain(.8),.2,.6,1);}';
  image.hlsl='float4 mainImage(float2 p){return channel0(p/iResolution.xy);}';image.channels[0]={kind:'buffer',pass:'buffer-a'};
  p.sound.enabled=true;p.sound.hlsl='float2 mainSound(int sampleIndex,float time){return float2(gain(sin(6.2831853*440*time)));}';
  await g.compile(p);g.runtime.setPlaying(true);
  await new Promise(resolve=>{const wait=()=>g.runtime.status().frame>3?resolve():requestAnimationFrame(wait);requestAnimationFrame(wait);});
  g.runtime.setPlaying(false);const read=await g.runtime.readImage(),index=((read.height>>1)*read.width+(read.width>>1))*4,pixel=Array.from(read.pixels.slice(index,index+4));
  check(pixel.every((v,i)=>Math.abs(v-[102,51,153,255][i])<3),'Native HLSL Buffer pixels');
  const audio=await g.runtime.sound(0,2048);check(audio.left.some(v=>Math.abs(v)>.01),'Native HLSL Sound PCM');
  const converted=g.createProject(),ca=g.passOf(converted,'buffer-a'),ci=g.passOf(converted,'image');
  converted.common='fn gain(x:f32)->f32{return x*.5;}';ca.enabled=true;ca.code='fn mainImage(p:vec2f)->vec4f{return vec4f(gain(.8),.2,.6,1.0);}';ci.code='fn mainImage(p:vec2f)->vec4f{return channel0(p/iResolution.xy);}';ci.channels[0]={kind:'buffer',pass:'buffer-a'};
  converted.sound.enabled=true;converted.sound.code='fn mainSound(s:i32,t:f32)->vec2f{return vec2f(gain(sin(t*440.0*6.2831853)));}';
  await g.compile(converted);
  for(const pass of ['buffer-a','image','sound'])await g.session.application.switchLanguage(pass,'hlsl');
  check(await g.session.application.compile(),'Converted HLSL graph compiles through native ports');
  const center=async()=>{g.runtime.setPlaying(true);await new Promise(resolve=>{const wait=()=>g.runtime.status().frame>3?resolve():requestAnimationFrame(wait);requestAnimationFrame(wait);});g.runtime.setPlaying(false);const r=await g.runtime.readImage(),i=((r.height>>1)*r.width+(r.width>>1))*4;return Array.from(r.pixels.slice(i,i+4));};
  const first=await center();check(first.every((v,i)=>Math.abs(v-[102,51,153,255][i])<3),'WGSL to HLSL native GPU color');
  g.session.application.setSource('common','fn gain(x:f32)->f32{return x*.75;}','wgsl');check(await g.session.application.compile(),'Changed Common relinks converted HLSL');
  const edited=await center();check(edited.every((v,i)=>Math.abs(v-[153,51,153,255][i])<3),'HLSL native pixels follow current Common');
  const convertedHlsl={status:'passed',first,edited};
  g.session.setSource('float4 mainImage(float2 p){\nreturn missing;\n}','hlsl');
  check(!await g.session.application.compile(),'Invalid HLSL must fail');
  check(g.session.application.state.compile.diagnostics.some(d=>d.language==='hlsl'&&d.line===2),'HLSL source line must cross the mobile compiler bridge');
  check(g.runtime.status().ready,'Invalid HLSL retains the native graph');
  await g.compile(g.createProject());iframe.remove();delete window.__translateNativeHlsl;delete window.__translateNativeWgsl;
  return {status:'passed',compiler:'bundled Slang WASM through the isolated mobile compiler page',pixel,soundSamples:audio.left.length,convertedHlsl};
 }).toString()+')(nativeGraph)');
 // The old mobile page now uses shared actions with the two-phase GPU port.
 const scales=await evaluate('(async()=>{const g=nativeGraph,rows=[];for(const value of [1,.75,.5,.25,1,.75]){g.session.application.dispatch({type:"preview.scale",value});if(!await g.session.application.compile())throw Error("scale compile failed");g.runtime.step();await new Promise(resolve=>{const wait=()=>g.runtime.status().frame>0?resolve():requestAnimationFrame(wait);requestAnimationFrame(wait);});const image=await g.runtime.readImage();rows.push({value,width:image.width,height:image.height});}return rows;})()');
 for(const row of scales){assert.equal(row.width,Math.max(1,Math.floor(scales[0].width*row.value)));assert.equal(row.height,Math.max(1,Math.floor(scales[0].height*row.value)));}
 // An invalid replacement keeps the active graph and GPU output.
 const failed=await evaluate('(async()=>{const p=nativeGraph.createProject();nativeGraph.passOf(p,"image").code="fn mainImage(";try{await nativeGraph.runtime.compile(p);return false;}catch{return nativeGraph.runtime.status().ready;}})()');assert.equal(failed,true);
 await evaluate('nativeGraph.runtime.setMode("scene","box");nativeGraph.runtime.setPlaying(true)');await new Promise(r=>setTimeout(r,100));await evaluate('nativeGraph.runtime.setMode("canvas")');
 assertNoBrowserErrors();await evaluate('nativeGraph.session.application.dispose();nativeGraph.runtime.dispose();nativeGraph.engine.destroy()');return{status:'passed',backend:'real browser WebGPU with platform IO test ports',examples:samples,templates,nativeSampling,keyboardLessons,scales,puzzleSwipes,keyboardFrames,cameraFrames,hlsl,checks:['shared application actions compile 100/75/50/25/100/75% on the mobile renderer with correct readback dimensions','all eight shared examples compile and render visible content through the mobile graph','Sliding city native touch moves in all four directions exactly once per swipe, ignores jitter and handles between-frame swipes at 100% and 25% render scales','Common and four-channel bindings use the shared ABI','invalid compile retains active GPU graph','3D material scene switches on the same Engine device']};
}});writeFileSync(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(report);
