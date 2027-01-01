import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, validateProject } from '../dist/model.js';
import { createEngineManifest } from '../dist/enginePackage.js';
import { createHyaAsset } from '../dist/hyaPackage.js';
import { translateWgsl } from '../dist/wgsl.js';
import { parseAnimation, createAnimationShaderParseOptions } from '@haiyue/animation-spec';
import { annotatedParameters } from '../../shared/dist/domain/automation.js';
import { decodeReadback, inspectPixel } from '../../shared/dist/domain/inspection.js';
import { matches, suggestions } from '../dist/assist.js';
import { readMesh, extraMesh, transformed, defaults } from '../dist/meshTools.js';
import { sampledCode } from '../dist/sampling.js';
import { WebGyroscope } from '../dist/gyroscope.js';
import { NO_GYRO, writeGyro, usesGyro } from '../../shared/dist/domain/gyroscope.js';
import { FRAME_FLOATS } from '../../shared/dist/domain/parameters.js';
import { translateGlsl } from '../dist/glsl.js';
import { exportPlan } from '../dist/exportPlan.js';
import { ShaderRuntime } from '../dist/runtime.js';
import { checkedFrame } from '../dist/mediaExport.js';
import { timelineEnd } from '../dist/timeline.js';
import { wrapShader } from '../dist/shaders.js';

test('annotation slots survive reordering and animated values compile into compact HYA without source data', async () => {
  const project = createProject();
  project.parameters = annotatedParameters(
    ['// @slider Speed 0 5 1\n// @toggle Glow true\n// @color Light #abcdef'],
    [],
  );
  assert.deepEqual(
    project.parameters.map((x) => x.value),
    [1, true, '#abcdef'],
  );
  assert.deepEqual(annotatedParameters(['// @slider Speed 1 8 3'], project.parameters), project.parameters);
  for (const p of project.parameters)
    p.keys = [
      { time: 0, value: p.value },
      { time: 2, value: p.kind === 'float' ? 3 : p.kind === 'bool' ? false : '#0000ff' },
    ];
  project.passes[0].code = '// private disabled buffer';
  const unexpected = () => {
    throw Error('unexpected');
  };
  const manifest = await createEngineManifest(project, unexpected, translateWgsl, unexpected, 1.5);
  assert.match(manifest.passes[0].wgsl, /resolutionTime.w \+ 1.5f/);
  const asset = createHyaAsset(project, manifest, { unlimited: true }, false);
  const parsed = parseAnimation(asset.bytes.buffer, createAnimationShaderParseOptions());
  assert.equal(parsed.endBehavior, 'continue');
  assert.ok(!parsed.resources.some((r) => r.id === 'shaderlab-project'));
  assert.ok(!Buffer.from(asset.bytes).includes('private disabled buffer'));
  assert.match(manifest.passes[0].wgsl, /mix\(iParams\[0\]/);
  assert.ok(createHyaAsset(project, manifest).bytes.byteLength > asset.bytes.byteLength);
  project.parameters[0].keys[1].time = -1;
  assert.throws(() => validateProject(project));
});
test('inspection preserves negative, HDR, NaN and infinity samples beside display RGBA', () => {
  const floats = new Float32Array([-1, 2, NaN, Infinity]);
  const result = inspectPixel(decodeReadback(new Uint8Array(floats.buffer), 16, 1, 1, 'rgba32float', true), 0, 0);
  assert.deepEqual(result.float, [-1, 2, 'NaN', 'Infinity']);
  assert.deepEqual(result.rgba, [0, 255, 0, 0]);
  const half = new Uint16Array([0xbc00, 0x4000, 0x7e00, 0xfc00]);
  assert.deepEqual(
    inspectPixel(decodeReadback(new Uint8Array(half.buffer), 8, 1, 1, 'rgba16float', true), 0, 0).float,
    [-1, 2, 'NaN', '-Infinity'],
  );
});
test('cross-pass symbols skip comments and longer names', () => {
  const p = createProject();
  p.common = 'fn paint() -> f32 { return 1.; }';
  p.passes[4].code = '// paint\nlet paintRed = paint();';
  assert.deepEqual(
    matches(p, 'paint', true)
      .map((m) => m.line)
      .sort(),
    [1, 2],
  );
  assert.ok(suggestions('', 'wgsl', p).some((c) => c.label === 'paint'));
  const pass = p.passes[4];
  pass.sampling = [null, { filter: 'nearest', wrap: 'repeat', lod: 2 }, null, null];
  assert.match(sampledCode(wrapShader(pass).code, pass), /iChannel1, hy_sampler_1/);
  pass.sampling[1].lod = Infinity;
  assert.throws(() => validateProject(p));
});
test('GLB validates binary ranges and preserves source geometry when flipping UVs', () => {
  const geometry = extraMesh('plane'),
    uv = geometry.textureCoordinates.get(0);
  assert.equal(transformed(geometry, { ...defaults, x: -1 }).textureCoordinates.get(0)[0], 1 - uv[0]);
  assert.equal(transformed(geometry, { ...defaults, wire: true }).indices.length, geometry.indices.length * 2);
  assert.throws(() => readMesh(new ArrayBuffer(20)));
  const doc = {
    buffers: [{ byteLength: 60 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 } }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, type: 'VEC3', count: 3 },
      { bufferView: 1, componentType: 5126, type: 'VEC2', count: 3 },
    ],
    bufferViews: [
      { buffer: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 24 },
    ],
  };
  const json = JSON.stringify(doc),
    len = Math.ceil(json.length / 4) * 4,
    b = new ArrayBuffer(28 + len + 60);
  new Uint32Array(b, 0, 5).set([0x46546c67, 2, b.byteLength, len, 0x4e4f534a]);
  new Uint8Array(b, 20, len).set(new TextEncoder().encode(json.padEnd(len)));
  new Uint32Array(b, 20 + len, 2).set([60, 0x004e4942]);
  new Float32Array(b, 28 + len).set([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1]);
  assert.equal(readMesh(b).indices.length, 3);
});

test('whole identifier queries never substitute whitespace for comments or string literals', () => {
  const p = createProject();
  const code = 'let gain = 1.; // editable note\n/* nested /* inner */ gain */ "gain"';
  p.passes[4].code = code;
  for (const query of [' ', '.', '//', 'gain ', '1']) assert.deepEqual(matches(p, query, true), []);
  assert.deepEqual(
    matches(p, 'gain', true).map((hit) => hit.at),
    [4],
  );
  assert.equal(matches(p, 'gain', false).length, 3);
  assert.ok(matches(p, ' ', false).every((hit) => code[hit.at] === ' '));
});

test('export timing, feedback cost and timeline bounds use the actual frame', () => {
  const p = createProject();
  const spec = { width: 4096, height: 2048, fps: 15 };
  assert.deepEqual(exportPlan(p.passes, spec, 0.03, 'rgba32float').timing, {
    requestedStart: 0.03,
    start: 0,
    startFrame: 0,
  });
  assert.equal(exportPlan(p.passes, spec, 3600, 'rgba32float').replay, 1);
  p.passes.forEach((pass) => {
    pass.enabled = true;
  });
  p.passes[0].channels[0] = { kind: 'buffer', pass: 'buffer-a' };
  const plan = exportPlan(p.passes, { ...spec, fps: 60 }, 3600, 'rgba32float');
  assert.equal(plan.replay, 216001);
  assert.equal(plan.targetMiB, 672);
  assert.equal(plan.warn, true);
  assert.equal(exportPlan(p.passes, spec, 0, 'rgba16float').targetMiB, 352);
  assert.deepEqual([0, 11.2, 3600, 3600.01].map(timelineEnd), [10, 12, 3600, 3600]);
});

function mockRuntime(device = {}) {
  const pass = createProject().passes[0];
  pass.enabled = true;
  pass.channels[0] = { kind: 'buffer', pass: 'buffer-a' };
  return Object.assign(Object.create(ShaderRuntime.prototype), {
    active: { passes: [{ pass }], videos: new Map(), gyro: true },
    engine: { device },
    playing: true,
    frame: 0,
    seekId: 0,
    frameRate: { reset() {} },
    resize() {},
    reset() {
      this.frame = 0;
    },
    syncVideos() {},
    syncSound() {},
    render() {
      this.frame++;
    },
  });
}

test('pause wins even when feedback rewind is waiting for its final GPU batch', async () => {
  const gate = Promise.withResolvers();
  const runtime = mockRuntime({ queue: { onSubmittedWorkDone: () => gate.promise } });
  const seek = runtime.seek(11 / 60, 60, undefined, undefined, true);
  assert.equal(runtime.frame, 12);
  runtime.setPlaying(false);
  gate.resolve();
  assert.equal(await seek, false);
  assert.equal(runtime.playing, false);
  assert.equal(await runtime.seek(11 / 60, 60, undefined, undefined, true), true);
  assert.equal(runtime.playing, true);
});

test('offline frames reject GPU errors even with readable stale pixels and always release error scopes', async () => {
  const stack = [];
  let bad = false;
  const runtime = mockRuntime({
    pushErrorScope(filter) {
      stack.push(filter);
    },
    async popErrorScope() {
      return stack.pop() === 'validation' && bad ? Error('bad render') : null;
    },
  });
  const read = async () => 'old pixels';
  assert.equal(await checkedFrame(runtime, read), 'old pixels');
  bad = true;
  await assert.rejects(checkedFrame(runtime, read), /bad render/);
  assert.deepEqual(stack, []);
  bad = false;
  runtime.render = () => {};
  assert.throws(() => runtime.renderExportFrame(1, 30), /未生成新帧/);
  runtime.failure = Error('device error');
  assert.throws(() => runtime.renderExportFrame(2, 30), /device error/);
  await assert.rejects(runtime.readImage(), /device error/);
  await assert.rejects(checkedFrame(runtime, read), /device error/);
  assert.deepEqual(stack, []);
});

test('data channels copy raw Image bytes into a linear texture and bypass floating-point buffers', () => {
  const copies = [];
  const runtime = mockRuntime({
    createCommandEncoder: () => ({
      copyTextureToTexture(...args) {
        copies.push(args);
      },
      finish() {},
    }),
    queue: { submit() {} },
  });
  runtime.texture = (width, height, format) => ({ texture: { format }, width, height });
  const image = runtime.texture(10, 5, 'rgba8unorm-srgb');
  const linear = runtime.dataTexture(image);
  assert.equal(linear.format, 'rgba8unorm');
  assert.deepEqual(copies, [[{ texture: image.texture }, { texture: linear }, [10, 5]]]);
  assert.equal(runtime.dataTexture(image), linear);
  const buffer = runtime.texture(10, 5, 'rgba16float');
  assert.equal(runtime.dataTexture(buffer), buffer.texture);
  assert.equal(copies.length, 1);
});

test('iGyro requests motion only for an active source, with stable frame offsets', async () => {
  const project = createProject();
  project.passes[0].code = 'iGyro';
  project.passes[4].code = '// iGyro\n/* iGyro */';
  assert.equal(usesGyro(project), false);
  project.common = 'fn gyro() -> vec3f { return iGyro; }';
  assert.equal(usesGyro(project), true);
  project.common = '';
  project.passes[4].code = 'fn mainImage(p: vec2f) -> vec4f { return vec4f(iGyro, 1.); }';
  assert.equal(usesGyro(project), true);
  const frame = new Float32Array(FRAME_FLOATS).fill(8);
  writeGyro(frame, [1, 2, -3]);
  assert.equal(frame.byteLength, 272);
  assert.deepEqual(
    Array.from(frame).filter((n) => n !== 8),
    [1, 2, -3],
  );
  assert.deepEqual([frame[19], frame[23], frame[27]], [1, 2, -3]);
  const result = await translateWgsl(project.passes[4].code);
  assert.match(result.code, /\biGyro\b/);
  assert.match(translateGlsl('void mainImage(out vec4 c, in vec2 p) { c=vec4(iGyro,1.); }').code, /\biGyro\b/);
});

test('motion input is zero without hardware or authorization and after stop', async () => {
  const target = new EventTarget();
  const fire = (rate) => target.dispatchEvent(Object.assign(new Event('devicemotion'), { rotationRate: rate }));
  const motion = { alpha: 180, beta: 90, gamma: -45 };
  const absent = new WebGyroscope(target, undefined);
  absent.configure(true);
  fire(motion);
  assert.deepEqual(absent.read(), NO_GYRO);
  let result = 'denied';
  const sensor = new WebGyroscope(target, {
    async requestPermission() {
      return result;
    },
  });
  sensor.configure(true);
  assert.equal(await sensor.requestPermission(), false);
  fire(motion);
  assert.deepEqual(sensor.read(), NO_GYRO);
  result = 'granted';
  assert.equal(await sensor.requestPermission(), true);
  fire(motion);
  assert.deepEqual(sensor.read(), [Math.PI / 2, -Math.PI / 4, Math.PI]);
  for (const rate of [null, { ...motion, beta: null }, { ...motion, alpha: NaN }]) {
    fire(rate);
    assert.deepEqual(sensor.read(), NO_GYRO);
  }
  fire(motion);
  sensor.configure(false);
  fire(motion);
  assert.deepEqual(sensor.read(), NO_GYRO);
  const late = new WebGyroscope(target, { requestPermission: async () => 'granted' });
  late.configure(true);
  const pending = late.requestPermission();
  late.configure(false);
  await pending;
  fire(motion);
  assert.deepEqual(late.read(), NO_GYRO);
});

import { restorePart } from '../../shared/dist/domain/restore.js';
import { withControl } from '../../shared/dist/domain/parameters.js';
import { StudioInput } from '../dist/studioInput.js';
import { KeyboardState } from '../dist/keyboardTexture.js';
import { mergeScene } from '../dist/sceneGeometry.js';
import { decodeHDR } from '../dist/environment.js';

test('vector controls, easing and parameter metadata survive compact HYA encoding', async () => {
  const project = createProject();
  const params = withControl([], 'vec3', 'Tint', ['.2', '.3', '.4']);
  params[0].keys = [
    { time: 0, value: 0, ease: 'smooth' },
    { time: 1, value: 1 },
  ];
  project.parameters = params;
  project.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(iParams[0].xyz,1.);}';
  const manifest = await createEngineManifest(project, assert.fail, translateWgsl, assert.fail);
  assert.match(manifest.passes[0].wgsl, /smoothstep/);
  const file = createHyaAsset(project, manifest, { width: 2048, height: 2048 }, false);
  const parsed = parseAnimation(file.bytes.buffer, createAnimationShaderParseOptions());
  assert.deepEqual(
    parsed.resources.map((r) => r.id),
    ['shaderlab-controls'],
  );
  assert.equal(parsed.nodes[0].components[0].parameters.length, 3);
  params.pop();
  assert.throws(() => validateProject(project));
});

test('partial history restores only one pass or its channels, without mutating the stored version', () => {
  const project = createProject(),
    saved = structuredClone(project);
  saved.passes[4].code = 'previous source';
  saved.passes[4].channels[0] = { kind: 'builtin', texture: 'noise-small' };
  saved.common = 'other';
  const channels = restorePart(project, saved, 'image', 'channels');
  assert.equal(channels.passes[4].code, project.passes[4].code);
  assert.deepEqual(channels.passes[4].channels, saved.passes[4].channels);
  const pass = restorePart(project, saved, 'image', 'pass');
  assert.equal(pass.passes[4].code, 'previous source');
  assert.equal(pass.common, project.common);
  assert.notEqual(project.passes[4].code, saved.passes[4].code);
  saved.parameters = withControl([], 'enum', 'Mode', ['S', 'T']);
  assert.equal(restorePart(project, saved, 'image', 'parameters').parameters[0].control.type, 'enum');
});

test('recording snapshots pointer, gyro gain and keys and replays non-monotonic time', () => {
  const s = new StudioInput(),
    keys = new KeyboardState();
  s.sim = s.recording = true;
  s.gain = 2;
  s.spin[1] = 1;
  s.keys.add(65);
  const frame = (t) => s.read(t, [], { acceleration: NO_GYRO, orientation: NO_GYRO }, keys);
  frame(0);
  s.keys.clear();
  s.spin[1] = 4;
  s.mouse[0] = 1;
  frame(0.5);
  s.recording = false;
  s.replay = true;
  assert.equal(frame(0.7).gyro[1], 8);
  assert.deepEqual(keys.heldKeys(), []);
  assert.equal(frame(0.25).mouse[0], 0.5);
  assert.deepEqual(keys.heldKeys(), [65]);
  assert.equal(s.track.length, 2);
});

test('GLB hierarchy handles reflected instances and rejects cycles, HDR validates run length', () => {
  const read = (i) => new Float32Array(i ? [0, 0, 1, 0, 0, 1] : [0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const doc = {
    scenes: [{ nodes: [0] }],
    nodes: [
      { mesh: 0, translation: [2, 0, 0], children: [1] },
      { mesh: 0, scale: [-1, 1, 1] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 } }] }],
  };
  const result = mergeScene(doc, read);
  assert.deepEqual([...result.indices], [0, 1, 2, 3, 5, 4]);
  assert.equal(result.positions[12], 1);
  doc.nodes[1].children = [0];
  assert.throws(() => mergeScene(doc, read));
  const header = Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 4 +X 8\n');
  const row = [2, 2, 0, 8, 136, 4, 136, 5, 136, 6, 136, 128];
  const image = new Uint8Array([...header, ...row, ...row, ...row, ...row]);
  assert.deepEqual([...decodeHDR(image).pixels.slice(-4)], [4, 5, 6, 128]);
  assert.throws(() => decodeHDR(image.slice(0, -1)));
});

import { renderPlan } from '../dist/renderPlan.js';

test('a static pass is reusable only if its entire upstream branch is stable', () => {
  const p = createProject();
  const passes = p.passes;
  for (const [i, pass] of passes.entries()) {
    pass.enabled = true;
    pass.code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(1.);}';
    if (i) pass.channels[0] = { kind: 'buffer', pass: passes[i - 1].id };
  }
  const plan = (common = '', animated = false) => renderPlan(passes, common, animated);
  assert.equal(plan().reusable.size, 5);
  assert.equal(plan('let t=iTime;').reusable.size, 0);
  for (const dynamic of ['iTime', 'iDate', 'iMouse', 'iGyro', 'iChannelTime', 'audioFFT', 'iFrame', 'hy_uniforms']) {
    passes[2].code = dynamic;
    assert.deepEqual([...plan().reusable], ['buffer-a', 'buffer-b']);
  }
  passes[2].code = 'iParams';
  assert.equal(plan().reusable.size, 5);
  assert.equal(plan('', true).reusable.size, 2);
  passes[1].channels[1] = { kind: 'buffer', pass: 'buffer-d' };
  assert.deepEqual([...plan().history], ['buffer-d']);
  assert.deepEqual([...plan().reusable], ['buffer-a']);
});

test('RGBA8 readback preserves alpha, skips padded rows and owns the copied pixels', () => {
  const src = new Uint8Array(512);
  src.set([0, 1, 255, 0, 2, 3, 4, 127]);
  src.set([255, 77, 0, 1, 9, 8, 7, 253], 256);
  const padded = decodeReadback(src, 256, 2, 2, 'rgba8unorm');
  const aligned = decodeReadback(src.subarray(256), 8, 2, 1, 'rgba8unorm');
  src.fill(99);
  assert.deepEqual([...padded.pixels], [0, 1, 255, 0, 2, 3, 4, 127, 255, 77, 0, 1, 9, 8, 7, 253]);
  assert.deepEqual([...aligned.pixels], [255, 77, 0, 1, 9, 8, 7, 253]);
});

test('recorded taps survive dropped frames, repeats and reverse seeks without retriggering', () => {
  const input = new StudioInput(),
    keys = new KeyboardState();
  const read = (t) => input.read(t, [], { read: () => NO_GYRO, acceleration: NO_GYRO, orientation: NO_GYRO }, keys);
  const state = () => [2, 1, 0].map((row) => keys.pixels()[(row * 256 + 32) * 4]);
  input.recording = true;
  read(0);
  for (const time of [1, 3]) {
    keys.down(32);
    keys.up(32);
    read(time);
    keys.endFrame();
    read(time + 1);
  }
  keys.reset();
  input.recording = false;
  input.replay = true;
  read(0);
  read(2);
  assert.deepEqual(state(), [0, 255, 255]);
  keys.endFrame();
  read(2.2);
  assert.deepEqual(state(), [0, 0, 255]);
  read(4);
  assert.deepEqual(state(), [0, 255, 0]);
  read(2);
  assert.deepEqual(state(), [0, 0, 255]);
  read(1);
  assert.deepEqual(state(), [0, 255, 255]);

  // Offline export copies a track to a second runtime. A skip must never mutate the source snapshots.
  const offline = new StudioInput();
  offline.track = input.track.slice();
  offline.replay = true;
  keys.reset();
  for (const [t, expected] of [
    [0, [0, 0, 0]],
    [1, [0, 255, 255]],
    [2, [0, 0, 255]],
    [3, [0, 255, 0]],
    [4, [0, 0, 0]],
  ]) {
    offline.read(t, [], {}, keys);
    assert.deepEqual(state(), expected);
    keys.endFrame();
  }
});

test('video feedback submits only decoded frames, and cancellation drops the pending frame', async () => {
  const runtime = mockRuntime();
  const submitted = [];
  let decoded;
  runtime.active.videos.set('clip', {
    async seekFrame(t) {
      await Promise.resolve();
      decoded = t;
    },
  });
  runtime.render = () => {
    submitted.push(decoded);
    runtime.frame++;
  };
  assert.equal(await runtime.seek(0.3, 10), true);
  assert.deepEqual(submitted, [0, 0.1, 0.2, 0.3]);
  runtime.active.videos.set('clip', {
    async seekFrame() {
      runtime.setPlaying(false);
    },
  });
  assert.equal(await runtime.seek(0.3, 10), false);
  assert.equal(submitted.length, 4);
});

test('camera and animated mesh use the same final frame time on both render paths', async () => {
  const { attributes } = await import('../dist/meshInfo.js');
  const r = mockRuntime({ createCommandEncoder: () => ({}) });
  delete r.render;
  let view, pose;
  Object.assign(r, {
    mode: 'scene', time: 0.5, frame: 15, staticOutput: true, profiler: { enabled: false },
    input: { track: [], read() { throw Error('sampled input'); } }, audio: {}, sound: {},
    path: { start: [3, 0, 1, 45], end: [3, Math.PI, 1, 45], duration: 2, curve: 1 },
    options: { clip: 0 }, mesh: { geometry: {} }, setView(radius, theta) { view = theta; },
    outputTexture: () => ({}), output: 'UV Grid',
  });
  attributes.set(r.mesh.geometry, { play(t) { pose = t; } });
  r.render(1 / 30, true);
  assert.equal(pose, r.time);
  assert.ok(Math.abs(view * 180 / Math.PI - 96) < 1e-6);
  r.dirty = true;
  r.sound.position = 0.75;
  assert.throws(() => r.render(1 / 30, true), /sampled input/);
  assert.equal(pose, 0.75);
  assert.equal(view, Math.PI * pose);
});
