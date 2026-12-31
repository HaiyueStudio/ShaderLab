import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const result = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../../', import.meta.url)),
    contents: `
 export * from './mobile/src/authoring.ts'
 export * from './mobile/src/spectrum.ts'
 export * from './mobile/src/inspection.ts'
 export * from './mobile/src/creative.ts'
 export * from './mobile/src/studio.ts'
 export * from './mobile/src/delivery-plan.ts'
 export * from './web/src/modelImport.ts'
 export * from './web/src/portableBridge.ts'
 export * from './web/src/portablePack.ts'
 export * from './web/src/trackEditing.ts'
 export * from './shared/dist/application/project-archive.js'
`,
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const m = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
test('outline, completion and numeric edits ignore comments and token fragments', () => {
  const code = '// fn ignored() { 9. }\nfn light(x:f32) -> f32 { return x * .05f; }';
  assert.equal(m.outline(code).length, 1);
  assert.equal(m.pairs(code).get(code.lastIndexOf('{')), code.length - 1);
  assert.equal(m.literal(code, code.indexOf('9.')), undefined);
  assert.equal(m.literal(code, code.indexOf('32')), undefined);
  assert.equal(m.literal(code, code.indexOf('05f')).n, 0.05);
  const p = m.design(0);
  assert.equal(m.completions(code + '\nlig', code.length + 4, p).options[0].value, 'light(|)');
  p.common = 'fn helper()->f32{return 1.;}';
  assert.ok(m.completions('hel', 3, p).options.some((v) => v.key === 'helper'));
  assert.equal(m.projectSearch(p, 'iTime', 'iTimeDelta').length, 1);
  assert.match(p.passes.find((v) => v.id === 'image').code, /iTimeDelta/);
});
test('batch checks and device-friendly export sizes are bounded', () => {
  assert.deepEqual(m.sampleFrames('2,0，60,2'), [0, 2, 60]);
  for (const v of ['', '1.2', '601', '0,']) assert.throws(() => m.sampleFrames(v));
  assert.equal(m.movieSpec(1920, 1080, 60, 60, 'MP4').frames, 3600);
  assert.equal(m.movieSpec(2048, 2048, 2, 24, '图集').frames, 48);
  assert.throws(() => m.movieSpec(1441, 1920, 2, 60, 'MP4'));
  assert.throws(() => m.movieSpec(1920, 1080, 6, 60, 'PNG'));
});
test('spectrum is normalized, waveform follows channel samples and invalid WAV is rejected', () => {
  const spectrum = new m.Spectrum(),
    out = new Float32Array(32);
  const input = Float32Array.from({ length: 1024 }, (_, i) => Math.sin((i * 2 * Math.PI * 4) / 1024));
  spectrum.analyze(input, 44100, 0, out);
  assert.ok(out[20] > 0.99 && out[21] < 0.01 && out[23] > 0.7 && out[24] === 1);
  assert.ok(spectrum.bins[4] > 0.99);
  assert.equal(spectrum.bins[730], input[730]);
  assert.throws(() => m.waveReader(new ArrayBuffer(100)));
  const pcm = new DataView(new ArrayBuffer(48));
  pcm.setUint32(0, 0x52494646);
  pcm.setUint32(8, 0x57415645);
  pcm.setUint32(12, 0x666d7420);
  pcm.setUint32(16, 16, true);
  pcm.setUint16(20, 1, true);
  pcm.setUint16(22, 1, true);
  pcm.setUint32(24, 44100, true);
  pcm.setUint16(34, 16, true);
  pcm.setUint32(36, 0x64617461);
  pcm.setUint32(40, 4, true);
  pcm.setInt16(44, -16384, true);
  pcm.setInt16(46, 16384, true);
  const sample = new Float32Array(4);
  m.waveReader(pcm.buffer).read(0, sample);
  assert.deepEqual([...sample], [-0.5, 0.5, -0.5, 0.5]);
});
const basic = { t: 0, mouse: [0.5, 0.5, 0, 0], gesture: [1, 0, 0], gyro: [1, 0, 2], keyboard: new Uint8Array(96) };
test('extended recordings coexist with 144-byte recordings and reject non-finite sensor data', () => {
  const frame = { ...basic, signals: new Float32Array(32) };
  frame.signals[23] = 0.25;
  const index = [{ name: 'old', count: 1 }];
  const old = m.pack([{ name: 'old', frames: [basic] }]);
  assert.equal(old.byteLength, 144);
  assert.equal(m.unpack(index, old)[0].frames[0].signals, undefined);
  const data = m.pack([{ name: 'new', frames: [frame] }]);
  assert.equal(data.byteLength, 272);
  assert.equal(m.channel(m.unpack(index, data)[0].frames[0], 21), 0.25);
  new DataView(data).setFloat32(144, NaN, true);
  assert.throws(() => m.unpack(index, data));
  const p = new m.PointerState();
  p.update('down', 1, 20, 75);
  p.update('down', 2, 40, 25);
  p.write(frame.signals, 80, 100);
  assert.deepEqual([...frame.signals.slice(11, 16)], [2, 0.25, 0.25, 0.5, 0.75]);
});
test('Web export opens in App archive and imports back into Web with keyboard and motion', async () => {
  const p = m.design(5),
    store = () => {
      const map = new Map(),
        tx = {
          get: async (k) => map.get(k),
          set: async (k, v) => map.set(k, v),
          remove: async (k) => map.delete(k),
          keys: async () => [...map.keys()],
        };
      return new m.ProjectArchive(
        { run: async (fn) => fn(tx) },
        { ids: { next: () => crypto.randomUUID() }, clock: { nowISO: () => new Date().toISOString() } },
      );
    };
  p.preview.mesh = 'box';
  const model = await m.importModel(new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3').buffer);
  const hit = { point: [0, 0, 1], normal: [0, 0, 1], uv: [0.25, 0.75] };
  const scene = {
    model,
    saved: {
      shape: 'box',
      fov: 65,
      spin: 15,
      color: '#ee8534',
      output: 'PBR Multi',
      options: { exposure: 1.5 },
      maps: { base: 'image', normal: 'none', roughness: 'none', emissive: 'none' },
      radius: 3,
      theta: 0.1,
      phi: 1,
      env: 1,
      uv: m.defaults(),
    },
  };
  const frame = { ...basic, hit, keyboard: new Uint8Array(96), acc: [1, 2, 3], rotation: [4, 5, 6] };
  frame.keyboard[1] = 4;
  const a = store(),
    b = store(),
    { records, entries } = m.decodePack(m.toMobile(p, scene, [frame]).buffer);
  const [id] = await a.importBundle(records, entries, m.validateAttachments);
  assert.notEqual(p.id, id);
  const studio = new m.NativeStudio(id, () => {});
  studio.restore(await a.versionFiles(id));
  assert.equal(studio.camera.radius, 3);
  assert.equal(studio.useModel, false);
  assert.deepEqual(studio.model, model);
  assert.deepEqual(studio.track[0].hit, hit);
  assert.equal(studio.track[0].signals[4], 4);
  const back = await a.bundle();
  const [next] = await b.importBundle(back.records, back.entries, m.fromMobile);
  const files = await b.versionFiles(next);
  assert.deepEqual(files.track[0].keys, [10]);
  assert.deepEqual(files.track[0].acc, [1, 2, 3]);
  assert.equal(files.saved.theta, 0.1);
  assert.equal(files.saved.shape, 'box');
  assert.equal(files.saved.fov, 65);
  assert.equal(files.saved.spin, 15);
  assert.equal(files.saved.output, 'PBR Multi');
  assert.equal(files.saved.options.exposure, 1.5);
  assert.equal(files.saved.maps.base, 'image');
  assert.equal(files.saved.color, '#ee8534');
  const capsule = m.decodePack(m.toMobile(p, { ...scene, saved: { ...scene.saved, shape: 'capsule' } }, []).buffer);
  const [capsuleId] = await b.importBundle(capsule.records, capsule.entries, m.fromMobile);
  assert.equal((await b.versionFiles(capsuleId)).saved.shape, 'capsule');
  assert.deepEqual(files.model, model);
  assert.deepEqual(files.track[0].hit, hit);
});
test('debug lens marks invalid floats and preserves source pixels', () => {
  const data = { width: 1, height: 1, pixels: Uint8Array.of(12, 13, 14, 255), raw: Float32Array.of(0, 0, NaN, 1) };
  assert.deepEqual(Array.from(m.magnify(data, 0, 0).pixels.slice(0, 4)), [255, 0, 255, 255]);
  assert.equal(data.pixels[0], 12);
});

test('recording V1 distinguishes legacy, miss and hit, rejects unknown versions and corrupt vectors', () => {
  const hit = { point: [1, 0, 0], normal: [1, 0, 0], uv: [0.5, 0.5] };
  const data = m.pack([{ name: 'a', frames: [basic, { ...basic, hit: null }, { ...basic, hit }] }]);
  assert.equal(data.byteLength, 312 * 3);
  const read = () => m.unpack([{ name: 'a', count: 3 }], data)[0].frames.map((f) => f.hit);
  assert.deepEqual(read(), [undefined, null, hit]);
  const values = new DataView(data);
  values.setFloat32(272, 2, true);
  assert.throws(read);
  values.setFloat32(272, 1, true);
  values.setFloat32(280, NaN, true);
  assert.throws(read);
});
