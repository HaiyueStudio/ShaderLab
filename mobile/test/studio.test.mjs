import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const code = await build({
  stdin: {
    contents: `
 export * from './mobile/src/studio.ts'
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
  NativeStudio,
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
