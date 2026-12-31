import {NO_GYRO,writeGyro} from '../../shared/dist/domain/gyroscope.js';
import {FRAME_BYTES,FRAME_FLOATS,parameterData} from '../../shared/dist/domain/parameters.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {orientPreviewSphere} from '../../shared/dist/domain/previewGeometry.js';
import {FrameRate} from '../../shared/dist/views/frame-rate.js';
const load=(file,require)=>{const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,require,setTimeout,clearTimeout});return exports;};
const {KeyboardState}=load('../../web/src/keyboardTexture.ts',()=>({}));
function fixture(optimized=true, embedded=false){
 const noop=class{},writes=[],submissions=[],encoders=[],outputs=[];
 const fake={compileRenderPipeline:(device,descriptor)=>device.createRenderPipelineAsync(descriptor),targetSpec:(_pass,width,height)=>({width,height,format:'rgba8unorm'}),usesCurrentFrame:()=>false,...load("../../web/src/scenePointer.ts",()=>({})),NO_GYRO,writeGyro,FRAME_BYTES,FRAME_FLOATS,parameterData,cameraFacing:()=>null,SphericalTransform3D:noop,BasicMaterial:noop,KeyboardState,LiveCamera:class{read(){return null;}configure(){}},orientPreviewSphere,createSphere3D:()=>({getTextureCoordinatesForChannel:()=>null}),createBox3D:()=>({}),createTorus3D:()=>({})};
 const {NativeShaderRuntime}=load('../src/gpu-runtime.ts',name=>name.endsWith('/frame-rate.js')?{FrameRate}:fake);
 const device={features:new Set(),queue:{writeTexture(d,data){writes.push({kind:'keys',data:Uint8Array.from(data)});},writeBuffer(b,o,data){writes.push({kind:b.name,data:Array.from(data)});},submit(buffers){submissions.push(buffers);}},createCommandEncoder(){const record=[];encoders.push(record);return {beginRenderPass(d){record.push(d);return {setPipeline(){},setBindGroup(){},draw(){},end(){}};},finish(){return record;}};}};
 const engine={device,width:512,height:288,getOutputView:()=> 'screen'};
 const runtime=new NativeShaderRuntime(engine,()=>{},{},undefined,embedded?{size:()=>({width:512,height:288}),output:t=>outputs.push(t)}:undefined);
 runtime.profiler={begin(){},pass(){return{};},resolveInto(){},endPass(){},submitted(){}};runtime.optimizeFrameWork=optimized;runtime.resize=()=>{};runtime.width=512;runtime.height=288;
 runtime.keys={texture:{}};runtime.presentSize={name:'present'};
 runtime.active={project:{},passes:[{pass:{id:'image',channels:Array.from({length:4},()=>({kind:'none'}))},uniform:{name:'frame'},pipeline:{},group:{}}],videos:new Map()};
 runtime.targets.set('image',[{view:'a',texture:'ta'},{view:'b',texture:'tb'}]);runtime.inputs=()=>Array.from({length:4},()=>({width:1,height:1}));runtime.bindInputs=()=>({});runtime.bindOutput=()=>({});
 return {runtime,engine,writes,submissions,encoders,outputs};
}
test('static preview skips keyboard/size uploads and combines Canvas graph/present without dropping passes',()=>{
 for(const optimized of [false,true]){
  const f=fixture(optimized);for(let i=0;i<100;i++)f.runtime.render(1/60);
  assert.equal(f.writes.filter(x=>x.kind==='keys').length,optimized?1:100);
  assert.equal(f.writes.filter(x=>x.kind==='present').length,optimized?1:100);
  assert.equal(f.writes.filter(x=>x.kind==='frame').length,100);
  assert.equal(f.encoders.length,optimized?100:200);assert.equal(f.submissions.length,optimized?100:200);
  const passes=f.submissions.flat(2);assert.equal(passes.length,200);
  for(let i=0;i<100;i++){assert.equal(passes[i*2].colorAttachments[0].view,i%2?'a':'b');assert.equal(passes[i*2+1].colorAttachments[0].view,'screen');}
  f.engine.width=768;f.runtime.render(1/60);assert.equal(f.writes.filter(x=>x.kind==='present').at(-1).data[0],768);
 }
});
test('keyboard cache preserves pressed pulse, held, toggle, release, reset and repeated-key semantics',()=>{
 const f=fixture(),k=f.runtime.keyboard;const pixels=()=>f.writes.filter(x=>x.kind==='keys').at(-1).data;
 const key=65,held=2*1024+key*4,pressed=1024+key*4,toggle=key*4;
 f.runtime.render(1/60);assert.equal(k.down(key),true);assert.equal(k.down(key),false);
 f.runtime.render(1/60);assert.equal(pixels()[held],255);assert.equal(pixels()[pressed],255);assert.equal(pixels()[toggle],255);
 f.runtime.render(1/60);assert.equal(pixels()[held],255);assert.equal(pixels()[pressed],0);
 const count=f.writes.length;f.runtime.render(1/60);assert.equal(f.writes.length-count,1);
 k.up(key);f.runtime.render(1/60);assert.equal(pixels()[held],0);assert.equal(pixels()[toggle],255);
 k.down(key);k.up(key);f.runtime.render(1/60);assert.equal(pixels()[pressed],255);assert.equal(pixels()[held],0);assert.equal(pixels()[toggle],0);
 k.release();f.runtime.render(1/60);assert.equal(pixels()[pressed],0);
 k.down(key);f.runtime.render(1/60);k.reset();f.runtime.render(1/60);assert.equal(pixels()[toggle],0);
});
test('embedded/scene output keeps graph submission and paused Canvas still presents',()=>{
 const f=fixture(true,true);for(let i=0;i<5;i++)f.runtime.render(1/60);
 assert.equal(f.submissions.length,5);assert.equal(f.submissions.flat(2).length,5);assert.equal(f.outputs.length,5);assert.equal(f.writes.filter(x=>x.kind==='present').length,0);
 const s=fixture();s.runtime.mode='scene';s.runtime.render(1/60);assert.equal(s.submissions.length,1);assert.equal(s.submissions.flat(2).length,1);
 const p=fixture();p.runtime.render(1/60);p.runtime.playing=false;p.runtime.render(1/60);assert.equal(p.runtime.frame,1);assert.equal(p.submissions.at(-1)[0].length,1);
});

test('manual export frames only submit offscreen work and never acquire a surface outside the host frame',()=>{const f=fixture();f.runtime.reset=()=>{f.runtime.frame=0;f.runtime.time=0;};f.engine.getOutputView=()=>{throw Error('Surface unavailable outside host frame');};f.runtime.renderExportFrame(0,15);f.runtime.renderExportFrame(1,15);assert.equal(f.submissions.length,2);assert.equal(f.submissions.flat(2).length,2);assert.equal(f.runtime.frame,2);assert.equal(f.runtime.offscreenRendering,false);});
test('GPU preparation keeps demand rendering alive until every overlapping request settles',async()=>{const f=fixture(),states=[],complete=[];f.runtime.requestFrame=()=>states.push(f.runtime.hasPendingGpuWork);f.runtime.prepareSnapshot=()=>new Promise((resolve,reject)=>complete.push({resolve,reject}));const a=f.runtime.prepareOwnedSnapshot({}),b=f.runtime.prepareOwnedSnapshot({});assert.equal(f.runtime.hasPendingGpuWork,true);complete[0].resolve('a');assert.equal(await a,'a');assert.equal(f.runtime.hasPendingGpuWork,true);complete[1].reject(Error('invalid pipeline'));await assert.rejects(b,/invalid pipeline/);assert.equal(f.runtime.hasPendingGpuWork,false);assert.deepEqual(states,[true,true,true,false]);});

test('native gyro values reach the Image frame and clear when capture is hidden', () => {
  const {runtime, writes} = fixture();
  let stopped = 0;
  runtime.active.gyro = true;
  runtime.gyro = {read: () => [1, -2, 3], stop() { stopped++; }};
  runtime.render(1/60);
  runtime.setCaptureVisible(false);
  runtime.render(1/60);
  const vectors = writes.filter(w => w.kind === 'frame').map(({data}) => [data[19],data[23],data[27]]);
  assert.deepEqual(vectors, [[1, -2, 3], [0, 0, 0]]);
  assert.equal(stopped, 1);
});

test('native touch feeds the gesture uniform and normalized mouse without redundant writes',()=>{
 const {runtime,writes}=fixture(),{NativeStudio}=load('../src/studio.ts',()=>load('../../web/src/sceneStyle.ts',()=>({})))
 runtime.gestureBuffer={name:'gestures'};runtime.studio=new NativeStudio('test',()=>{})
 runtime.touch('down',1,25,50,100,100);runtime.touch('down',2,50,50,100,100)
 runtime.touch('move',2,75,50,100,100)
 runtime.render(1/60);runtime.render(1/60)
 assert.deepEqual(writes.filter(w=>w.kind==='gestures').map(w=>w.data),[[2,0,0,0]])
 assert.deepEqual(runtime.studio.last.mouse.slice(0,2).join(','),'0.25,0.5')
 runtime.releaseInput();runtime.render(1/60)
 assert.deepEqual(writes.filter(w=>w.kind==='gestures').at(-1).data,[1,0,0,0])
})

test('export time, frame, delta and rate agree for HYA frame zero and a nonzero direct start',()=>{
 const f=fixture(),r=f.runtime;r.clearTargets=()=>{};
 const frame=i=>{r.renderExportFrame(i,30);return f.writes.filter(w=>w.kind==='frame').at(-1).data.slice(3,7)};
 assert.deepEqual(frame(0),[0,0,0,0]);
 const direct=frame(12);
 assert.deepEqual(direct,[Math.fround(.4),Math.fround(1/30),12,30]);
 for(let i=0;i<12;i++)frame(i);
 assert.deepEqual(frame(12),direct);
});
test('native scene picking uses transformed triangle UVs, ignores misses and retains a sub-frame tap once',()=>{
 const f=fixture(),r=f.runtime;
 r.mode='scene';r.material={};r.orbit={enableRotate:true};
 r.lens={near:.05,far:100,fov:Math.PI/2};
 r.camera={localMatrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,2,1]};
 r.mesh={geometry:{positions:[-1,-1,0,1,-1,0,0,1,0],indices:[0,1,2],textureCoordinateLayout:[0],textureCoordinates:new Map([[0,[1,0,2,0,1,.5]]])}};
 const touch=(a,x)=>r.touch(a,1,x,50,100,100);
 touch('down',1);touch('up',1);assert.equal(r.mouse[2],0);
 touch('down',50);touch('move',70);touch('up',70);assert.ok(r.mouse[2]<=0);assert.ok(r.orbit.enableRotate);
 const samples=[];r.studio={pointer:{update(){}},uv:{wire:false},camera:{},sample(_,mouse){samples.push([...mouse]);}};
 touch('down',50);touch('up',50);
 r.playing=false;r.render(0);r.render(0);
 assert.deepEqual(samples,[[.25,.75,.25,.75],[.25,.75,-.25,-.75]]);
});

test('preview throttling holds the feedback frame and accumulates time without throttling exports',()=>{
 const {runtime:r,writes}=fixture()
 let calls=0
 r.policy={tick:()=>[1/60,undefined,2/60][calls++],reset(){}}
 r.render(1/60);r.render(1/60)
 assert.equal(r.frame,1);assert.equal(r.time,0)
 r.render(1/60)
 assert.equal(r.frame,2);assert.equal(r.time,2/60)
 r.clearTargets=()=>{}
 r.renderExportFrame(5,25)
 assert.equal(calls,3)
 assert.equal(writes.filter(w=>w.kind==='frame').at(-1).data[5],5)
})
test('pencil packs pressure and tilt into the live gesture buffer and clears on release',()=>{
 const {runtime:r,writes}=fixture(),{NativeStudio}=load('../src/studio.ts',()=>load('../../web/src/sceneStyle.ts',()=>({})))
 r.gestureBuffer={name:'gestures'};r.studio=new NativeStudio('test',()=>{})
 r.pencil=.5;r.studio.pointer.pressure=.75;r.touch('down',1,25,50,100,100)
 r.render(1/60);r.releaseInput();r.render(1/60)
 assert.deepEqual(writes.filter(w=>w.kind==='gestures').map(w=>w.data),[[1,0,.75,1.5],[1,0,0,0]])
})

function resizeFixture(feedback){
 const f=fixture(),r=f.runtime,project=r.active;
 r.resize=Object.getPrototypeOf(r).resize;
 r.targets.clear();r.active=undefined;
 project.project.preview={scale:1,mode:'canvas',mesh:'sphere'};
 if(feedback){
   project.passes[0].pass.id='A';
   project.passes[0].pass.channels[0]={kind:'buffer',pass:'A'};
   r.viewed='A';
 }
 let count=0;
 r.releaseAfterGpu=run=>run();r.setMode=()=>{};
 r.texture=(width,height)=>({view:++count,texture:{destroy(){}},width,height});
 r.commit({...project,generation:r.generation});
 r.policy={scale:1,preserveFeedback:true,tick:(dt,force)=>force||!r.policy.skip?dt:undefined,reset(){}};
 r.render(1/60);return {...f,allocations:()=>count};
}
test('F079 automatic scaling keeps feedback, physical resize reinitializes before presentation even on skipped ticks',()=>{
 for(const feedback of [false,true]){
   const {runtime:r,writes,engine,allocations}=resizeFixture(feedback)
   for(let i=0;i<4;i++)r.render(1/60);
   r.policy.scale=.5;r.policy.skip=true;
   r.render(1/60);
   assert.equal(allocations(),feedback?2:4)
   assert.equal(r.width,feedback?512:256)
   assert.equal(r.frame,feedback?5:6)
   engine.width=800;r.render(1/60);
   const frame=writes.filter(v=>v.kind==='frame').at(-1).data;
   assert.equal(frame[0],feedback?800:400);assert.equal(frame[5],feedback?0:6);
   if(feedback)assert.equal(frame[3],0)
 }
})
test('F082 sixty seeks reuse both targets and only clear prior-frame inputs for feedback',()=>{
 for(const feedback of [false,true]){
   const {runtime:r,allocations,submissions}=resizeFixture(feedback)
   submissions.length=0;
   for(let i=1;i<=60;i++)r.seek(i/30)
   assert.equal(allocations(),2)
   assert.equal(submissions.length,feedback?120:60)
   assert.equal(r.time,2)
 }
})
