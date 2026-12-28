import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const code = await build({
  stdin: {
    contents: `
 export * from './mobile/src/studio.ts'
 export * from './mobile/src/code-actions.ts'
 export * from './mobile/src/creative.ts'
 export * from './mobile/src/preview-policy.ts'
 export * from './mobile/src/library-pack.ts'
 export * from './mobile/src/slider-scale.ts'
 export * from './shared/dist/domain/sharing.js'
 export * from './shared/dist/application/project-archive.js'
 export * from './mobile/src/lesson-input.ts'
 export * from './mobile/src/delivery-plan.ts'
 export * from './mobile/src/inspection.ts'
 export * from './web/src/keyOperations.ts'
 export * from './web/src/trackEditing.ts'
 export * from './web/src/shaders.ts'
 export * from './web/src/keyboardTexture.ts'
 export * from './web/src/model.ts'
 export * from './web/src/lessonFormat.ts'
 export * from './web/src/lessonStages.ts'
 export * from './web/src/tutorialSteps.ts'
 export * from './web/src/lessonChallenge.ts'
 export * from './shared/dist/domain/tutorials/tutorialContent.js'
`,
    resolveDir: root,
  },
  platform: 'node',
  format: 'esm',
  bundle: true,
  write: false,
});
const {
  NativeStudio, editCode,definition,quality,PreviewPolicy,estimate,designs,design,daily,validateProject,ProjectArchive,encodePack,decodePack,validateAttachments,readPack,packParts,sliderScale,crc32,
  PointerState,
  pack,
  unpack,
  atlas,
  deviceLink,
  compareFrames,
  mip,
  grading,
  injectWatch,
  animatedValue,
  clip,
  editTrack, signalKeys, stepFrame, previewKeys,
  wrapShader,
  KeyboardState,
  createProject,
  passOf,
  parseSteps,
  defaultSteps,
  stage,
  steps,
  stepSource,
  lessonChallenge,
  TUTORIAL_CHAPTERS,
} = await import('data:text/javascript;base64,' + Buffer.from(code.outputFiles[0].contents).toString('base64'));
test('native shader bindings keep portable and audio layouts separate', () => {
  const p = passOf(createProject(), 'image');
  const native = wrapShader(p, '', [], 0, 'native').code;
  assert.match(native, /@binding\(9\) var<uniform> hy_gesture/);
  assert.match(native, /iGesture=hy_gesture.xyz/);
  assert.doesNotMatch(native, /var iAudio:/);
  assert.doesNotMatch(wrapShader(p).code, /hy_gesture/);
  assert.match(wrapShader(p, '', [], 0, true).code, /var iAudio:/);
});
test('two pointers support pinch, rotation and release without losing the first pointer', () => {
  const p = new PointerState();
  p.update('down', 4, 0, 0);
  p.update('down', 7, 10, 0);
  p.pressure = 0.5;
  p.update('move', 7, 0, 20);
  assert.deepEqual(p.gesture, [2, Math.PI / 2, 0.5]);
  p.update('up', 7, 0, 20);
  assert.deepEqual(p.gesture, [1, 0, 0.5]);
  p.clear();
  assert.deepEqual(p.gesture, [1, 0, 0]);
});
test('multiple takes preserve signed input, pressure, rotation and keyboard pulses across seek', () => {
  const s = new NativeStudio('a', () => {}),
    keys = new KeyboardState();
  s.capture('first');
  const frame = (t) => s.sample(t, [0.25, 0.5, -0.125, -0.25], [1, 2, 3], keys, false);
  frame(0);
  keys.down(65);
  s.pointer.pressure = 0.75;
  frame(0.25);
  keys.endFrame();
  keys.up(65);
  frame(0.5);
  s.capture('second');
  frame(0);
  s.stop();
  s.index = 0;
  s.model = new ArrayBuffer(10);
  const clone = new NativeStudio('b', () => {});
  clone.restore(s.snapshot());
  assert.equal(clone.takes.length, 2);
  assert.equal(clone.track[1].gesture[2], 0.75);
  clone.replay = true;
  const play = (t) => clone.sample(t, [], [0, 0, 0], keys, true);
  play(0);
  assert.deepEqual(play(0.5).mouse, [0.25, 0.5, -0.125, -0.25]);
  assert.equal(keys.snapshot()[40], 2);
  assert.equal(play(0).t, 0);
  assert.equal(keys.snapshot()[40], 0);
  assert.equal(editTrack(clone.track, 0.25, 0.5, 2, true)[1].t, 0.125);
  clone.restore({}, 'input');
  assert.equal(clone.model.byteLength, 10);
  assert.equal(clone.track.length, 0);
  assert.throws(() => unpack([{ name: 'x', count: 1 }], new ArrayBuffer(1)));
  assert.throws(() => pack(Array(13).fill({ name: '', frames: [] })));
});
test('timeline and preview agree on keyframe interpolation and repeat', () => {
  const p = { kind: 'float', min: 0, max: 2, value: 0, repeat: 'mirror' };
  p.keys = clip(p, '渐变', 0, 2);
  assert.equal(animatedValue(p, 1), 1);
  assert.equal(animatedValue(p, 3), 1);
});
test('watch injection ignores comments, keeps source end, and grades a separate copy', () => {
  const src = '// fn mainImage()\nfn mainImage(p:vec2f)->vec4f{let x=p.x;return vec4f(x);} // return';
  const shader = injectWatch(src, 0, ['x', 'p.y']);
  assert.match(shader, /slCapture=vec4f\(f32\(x\),f32\(p.y\)/);
  assert.match(shader, /return slCapture;/);
  const image = { width: 2, height: 1, pixels: Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255) };
  assert.deepEqual([...mip(image, 1).pixels], [128, 128, 0, 255]);
  assert.deepEqual([...grading(image, 'Linear', 0, 1, '无', 'R').pixels.slice(0, 4)], [255, 255, 255, 255]);
  assert.equal(image.pixels[1], 0);
});
test('delivery sheets have bounded pages, local rectangles and unambiguous frame differences', () => {
  const layout = atlas(640, 360, 300),
    seen = new Set();
  for (const f of layout.frames) {
    assert.ok(f.x + 640 <= layout.width && f.y + 360 <= layout.height);
    seen.add([f.sheet, f.x, f.y].join());
  }
  assert.equal(seen.size, 300);
  assert.ok(layout.width * layout.height <= 8388608);
  assert.equal(compareFrames(Uint8Array.of(0, 0, 0, 0), Uint8Array.of(0, 0, 3, 0)).changedPercent, 100);
  const token = 'ab'.repeat(24);
  assert.equal(deviceLink('https://127.0.0.1:4182/#device/' + token).token, token);
  assert.throws(() => deviceLink('https://user:password@host/#device/' + token));
});
test('all native tutorial steps, staged projects and custom JSON use runnable source definitions', () => {
  assert.deepEqual(parseSteps(JSON.parse(JSON.stringify(defaultSteps))), defaultSteps);
  assert.throws(() => parseSteps([{ title: 'bad' }]));
  for (const c of TUTORIAL_CHAPTERS) {
    assert.ok(lessonChallenge(c.id).answer);
    for (let i = 0; i < 3; i++) assert.match(stepSource(c.id, i).source, /mainImage/);
  }
  steps.forEach((course, i) => course.forEach((_, j) => assert.match(stage(i, j).starter, /TODO/)));
});

test('recording invalidates a mid-take save and reuses immutable tracks for metadata-only drafts',()=>{
 let invalidations=0;
 const s=new NativeStudio('a',()=>{},()=>invalidations++),keys=new KeyboardState();
 s.capture('a');
 const append=t=>s.sample(t,[0,0,0,0],[0,0,0],keys,false);
 append(0);const snapshot=s.persistenceSnapshot(),rev=s.revision;
 s.camera.radius=4;
 assert.equal(s.snapshot().track,snapshot.track);
 append(.1);append(.2);
 assert.equal(invalidations,2);assert.equal(s.revision,rev+2);
 const draft=s.persistenceSnapshot();
 assert.notEqual(draft.track,snapshot.track);
 const next=new NativeStudio('b',()=>{});next.restore(draft);
 assert.equal(next.track.length,3);assert.equal(next.snapshot().track,draft.track);
});
test('signal conversion spans the destination range and stepping uses time at the selected FPS',()=>{
 const frame=(t,x)=>({t,mouse:[x,0,0,0],gyro:[0,0,0]});
 assert.deepEqual(signalKeys([frame(0,0),frame(.5,.5),frame(1,1)],0,10,20).map(k=>k.value),[10,15,20]);
 assert.equal(signalKeys(Array.from({length:300},(_,i)=>frame(i,i)),0,0,1).length,64);
 assert.throws(()=>signalKeys([],0,0,1));
 assert.equal(stepFrame(1,30,-1),29);assert.equal(stepFrame(1.01,30,-1),30);
 assert.equal(stepFrame(1.01,30,1),31);assert.equal(stepFrame(0,30,-1),0);
});
test('keyboard lesson comparisons cover held directions and a toggled space key',()=>{
 const keys=new KeyboardState();
 for(let i=0;i<=17;i++){previewKeys(keys,i);keys.endFrame()}
 const pixels=keys.pixels();
 assert.equal(pixels[2048+39*4],255);
 assert.equal(pixels[32*4],255);
});

function archiveFixture(){
 const records=new Map()
 let id=0
 const db=new ProjectArchive({run:async fn=>{
  const next=structuredClone(records)
  const result=await fn({keys:async()=>[...next.keys()],get:async k=>next.get(k),set:async(k,v)=>next.set(k,v),remove:async k=>next.delete(k)})
  records.clear();for(const [k,v] of next)records.set(k,v);return result
 }},{ids:{next:()=>String(++id)},clock:{nowISO:()=>new Date().toISOString()}},30,true)
 return {records,db}
}
test('portable backup round trip preserves binary attachments, drafts, history and distinct identities',async()=>{
 const {records,db}=archiveFixture()
 const p=createProject('中文 🌅'),s=new NativeStudio(p.id,()=>{}),keyboard=new KeyboardState()
 s.capture('手势');s.sample(0,[.5,.25,0,0],[0,0,0],keyboard,false)
 s.model=Uint8Array.of(1,2,3).buffer;s.sky=Uint8Array.of(2,3,4).buffer
 const base=await db.saveChecked(p,null,undefined,'a',false,s.snapshot())
 s.camera.radius=6;await db.draft({...p,name:'草稿'},'image','a',base,false,s.snapshot())
 const bytes=encodePack(await db.bundle([p.id])),data=decodePack(bytes.buffer)
 assert.equal([...data.entries.values()].filter(v=>v instanceof ArrayBuffer).length,3)
 const [a]=await db.importBundle(data.records,data.entries,validateAttachments)
 const [b]=await db.importBundle(data.records,data.entries,validateAttachments)
 assert.notEqual(a,p.id);assert.notEqual(a,b)
 assert.equal((await db.loadWork(a)).project.name,p.name)
 assert.equal((await db.restoreDraft(a)).project.name,'草稿')
 assert.equal((await db.versionFiles(a,undefined,true)).saved.camera.radius,6)
 const versions=await db.history(a)
 const saved=await db.versionFiles(a,versions[0].id)
 assert.deepEqual(saved.model,s.model);assert.deepEqual(saved.sky,s.sky);assert.equal(saved.saved.camera.radius,3.6)
 const fresh=new NativeStudio(a,()=>{});fresh.restore(saved)
 assert.equal(fresh.track[0].mouse[1],.25)
 const before=records.size
 await assert.rejects(db.importBundle([...data.records,{}],data.entries,validateAttachments))
 assert.equal(records.size,before)
 await assert.rejects(db.importBundle(data.records,new Map(),validateAttachments))
 await assert.rejects(db.bundle(undefined,1))
 bytes[bytes.length-1]^=1
 assert.throws(()=>decodePack(bytes.buffer))
 assert.throws(()=>decodePack(bytes.buffer.slice(0,8)))
})
test('preview budget responds to sustained load, thermal state and pressure, preserving elapsed time',()=>{
 const q=quality('bad setting'),p=new PreviewPolicy()
 for(let i=0;i<3;i++)p.update(q,20,0,false,i*1000)
 assert.equal(p.scale,.75)
 for(let i=0;i<12;i++)p.update(q,60,0,false,4000+i*1000)
 assert.equal(p.scale,1)
 p.update(q,60,3,false,20000);assert.equal(p.scale,.25);assert.equal(p.fps,15)
 p.pressure(25000);p.update(q,60,0,false,30000)
 assert.equal(p.fps,30)
 const steps=Array.from({length:60},()=>p.tick(1/60,false)).filter(n=>n!==undefined)
 assert.equal(steps.length,30);assert.ok(Math.abs(steps.reduce((a,b)=>a+b,0)-1)<1e-6)
 assert.equal(p.tick(1/60,true),1/60)
 p.update({mode:'自定义',fps:120,scale:.75},60,0,true,65000)
 assert.equal(p.fps,30);assert.equal(p.scale,.5)
 assert.ok(estimate(createProject(),1280,720,'rgba16float')>0)
})
test('mobile keyboard edits preserve selection, paired delimiters and unicode boundaries',()=>{
 assert.deepEqual(editCode('uv',0,2,'(|)'),{source:'(uv)',start:1,end:3})
 assert.equal(editCode('a\nb\nc',0,4,'comment').source,'// a\n// b\nc')
 assert.equal(editCode('  // a\n  // b',0,13,'comment').source,'  a\n  b')
 assert.equal(editCode('a💡b',1,1,'right').start,3)
 assert.equal(editCode('a💡b',3,3,'left').start,1)
 assert.equal(editCode('abcd\nx',3,3,'down').start,6)
 assert.equal(definition('let color = uv;\nreturn color;',25).line,1)
})
test('designer templates validate, keep stable controls and daily practice prioritizes missed attempts',()=>{
 for(let i=0;i<designs.length;i++){
 const p=validateProject(design(i));assert.equal(p.parameters.length,5)
 assert.match(passOf(p,'image').code,/iParams\[4\]/)
 }
 const list=[{id:'x'},{id:'y'}]
 assert.equal(daily(list,{x:{passed:false,attempts:1}},new Date()).id,'x')
 assert.equal(daily(list,{x:{passed:true,attempts:1}},new Date()).id,'y')
})

test('F075 discarded drafts and legacy empty shells cannot invalidate a full backup',async()=>{
 const {db,records}=archiveFixture()
 const p=createProject('kept'),scratch=createProject('temporary')
 await db.save(p)
 await db.draft(scratch,'image','session')
 await db.discardDraft(scratch.id,'session')
 assert.equal(records.has('record:'+scratch.id),false)
 const old={format:1,id:scratch.id,name:scratch.name,thumbnail:'',modifiedAt:scratch.updatedAt,blobs:[],versions:[],assetRefs:{}}
 records.set('record:'+scratch.id,old)
 const pack=await db.bundle()
 assert.equal(pack.records.length,1)
 const legacy=decodePack(encodePack({...pack,records:[old,...pack.records]}).buffer)
 const [copy]=await db.importBundle(legacy.records,legacy.entries,validateAttachments)
 assert.equal((await db.loadWork(copy)).project.name,p.name)
 const count=records.size
 await assert.rejects(db.importBundle([...pack.records,{...old,blobs:['missing']}],pack.entries,validateAttachments))
 assert.equal(records.size,count)
})
test('F080 migration preserves conflicts but remaps matching draft baselines',async()=>{
 for(const conflict of [true,false]){
   const {db}=archiveFixture(),p=createProject('first')
   const base=await db.saveChecked(p,null)
   await db.draft({...p,name:'draft',updatedAt:'2099-01-01T00:00:00.000Z'},'image','a',base)
   if(conflict)await db.saveChecked({...p,name:'second'},base,undefined,'b',false,undefined,null)
   const source=decodePack(encodePack(await db.bundle()).buffer)
   const [copy]=await db.importBundle(source.records,source.entries,validateAttachments)
   const draft=await db.restoreDraft(copy)
   const saving=db.saveChecked(draft.project,draft.base)
   if(conflict)await assert.rejects(saving,/另一个窗口/);else await saving
   assert.equal((await db.loadWork(copy)).project.name,conflict?'second':'draft')
   assert.equal((await db.loadWork(p.id)).project.name,conflict?'second':'first')
 }
})
test('F083 partial reads keep the SLB1 payload and CRC compatible without copying binary parts on export',()=>{
 const big=new Uint8Array(2**20+57).fill(34)
 const input={records:[{id:'x'}],entries:new Map([['m',big.buffer],['s',{a:2}],['t',new ArrayBuffer(0)]])}
 const {parts,size}=packParts(input),encoded=encodePack(input)
 assert.equal(parts[2].buffer,big.buffer)
 assert.equal(size,encoded.byteLength)
 assert.equal(new DataView(encoded.buffer).getUint32(8,true),crc32(encoded.subarray(12)))
 assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926)
 const queue=parts.slice()
 const output=readPack(size,n=>{const part=queue.shift();assert.equal(part.length,n);return part.buffer})
 assert.equal(output.entries.get('m'),big.buffer)
 assert.equal(queue.length,0)
 assert.throws(()=>readPack(size,()=>new ArrayBuffer(1)))
 encoded[encoded.length-1]^=1
 assert.throws(()=>decodePack(encoded.buffer))
})
test('F081 integer sliders expose every template step, fractional minima and final partial steps',()=>{
 for(const {min,max,step} of design(0).parameters.filter(x=>x.kind==='float')){
   const scale=sliderScale(min,max,step)
   const values=Array.from({length:scale.limit+1},(_,i)=>scale.value(i))
   assert.equal(new Set(values).size,Math.round((max-min)/step)+1)
   assert.equal(values[0],min);assert.equal(values.at(-1),max)
   values.forEach((v,i)=>assert.equal(scale.position(v),i))
 }
 const scale=sliderScale(-.25,1,.2)
 assert.equal(scale.value(scale.limit),1)
 for(const x of [.01,.25,.8])assert.equal(sliderScale(0,1,.01).value(Math.round(x*100)),x)
 for(const kind of ['square','sqrt']){
   const s=sliderScale(0,1,.01,kind)
   assert.equal(s.value(s.position(.25)),.25)
 }
})
test('F086 vertical cursor movement and wrapping selections never split a surrogate pair',()=>{
 for(const word of ['😀','𠀀']){
   const src='a\n'+word+'\nb'
   for(const [offset,cmd] of [[1,'down'],[src.length,'up']]){
     const pos=editCode(src,offset,offset,cmd)
     assert.equal(pos.start,2)
     assert.equal(editCode(src,pos.start,pos.end,'(|)').source,'a\n()'+word+'\nb')
   }
   assert.equal(editCode(src,3,3,'(|)').source,'a\n()'+word+'\nb')
   assert.equal(editCode(src,2,3,'(|)').source,'a\n('+word+')\nb')
 }
})
