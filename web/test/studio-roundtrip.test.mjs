import { abandonRestore, restoreTasks, pendingRestores } from '../dist/restoreJournal.js';
import { ProjectArchive } from '../../shared/dist/application/project-archive.js';
import { parseScene } from '../dist/sceneSnapshot.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { courses, courseProject } from '../dist/guidedProjects.js';
import { validateProject } from '../dist/model.js';
import { animatedValue } from '../dist/curveBoard.js';
import { targetSpec, quantiles } from '../dist/bufferSpec.js';
import { hyaSampling } from '../dist/hyaSampling.js';
import { FrameArchive } from '../../shared/dist/domain/sharing.js';
import { parameterAnimation } from '../../shared/dist/domain/automation.js';
import { restoreBackup, unpackBackup } from '../dist/backupRestore.js';
test('all nine project labs open from validated projects', () => {
  assert.equal(courses.length, 9);
  courses.forEach((_, i) => validateProject(courseProject(i)));
});
test('target budget and fallback use the actual GPU format', () => {
  const a = courseProject(6).passes[0];
  a.target = { scale: 0.25, format: 'rgba32float' };
  assert.deepEqual(targetSpec(a, 100, 81, 'rgba16float'), {
    width: 25,
    height: 20,
    format: 'rgba16float',
    bytes: 4000,
  });
  const p = courseProject(6);
  p.passes[0].target = { width: 640, height: 0 };
  assert.throws(() => validateProject(p));
  assert.deepEqual(quantiles([3, 2, 4, 99, 1]), [3, 99, 99]);
});
test('repeat and ping-pong animation, affine drivers and cycle guard', () => {
  const p = courseProject(8),
    a = p.parameters[0];
  a.keys = [
    { value: 0.1, time: 1 },
    { value: 0.3, time: 3 },
  ];
  a.repeat = 'mirror';
  assert.ok(Math.abs(animatedValue(a, 4) - 0.2) < 1e-6);
  a.repeat = 'cycle';
  assert.equal(animatedValue(a, 3), 0.1);
  p.parameters.push({ ...a, name: 'other', slot: 1, driver: { slot: 0, gain: 2, bias: 0.1 } });
  validateProject(p);
  assert.match(parameterAnimation(p.parameters), /iParams\[1\]\.x = iParams\[0\]\.x/);
  a.driver = { slot: 1, gain: 1, bias: 0 };
  assert.throws(() => validateProject(p));
});
test('HYA uses a portable two dimensional sampling path', () => {
  const pass = courseProject(2).passes[4];
  pass.sampling = [{ filter: 'linear', wrap: 'mirror-repeat', lod: 0 }, null, null, null];
  const wgsl = hyaSampling('textureSampleLevel(iChannel0, iSampler, vec2f(0.5), 0.0)', pass, ['2d']);
  assert.match(wgsl, /hyRead0Level\( vec2f/);
  assert.match(wgsl, /textureLoad\(iChannel0/);
});
test('store-only ZIP restore rejects truncated files and corrupt payloads', () => {
  const zip = new FrameArchive();
  zip.add('abc', Uint8Array.of(7, 9));
  const bytes = zip.finish();
  assert.deepEqual([...unpackBackup(bytes).get('abc')], [7, 9]);
  assert.throws(() => unpackBackup(bytes.slice(0, -1)));
  bytes[33] ^= 1;
  assert.throws(() => unpackBackup(bytes));
});

function memoryStore() {
  let db = new Map();
  return {
    get records() {
      return [...db].filter(([k]) => k.startsWith('record:')).map(([, v]) => v);
    },
    failAt: -1,
    async restoreTransaction(fn) {
      const work = structuredClone(db);
      const result = await fn({
        get: async (key) => structuredClone(work.get(key)),
        keys: async () => [...work.keys()],
        set: async (key, value) => {
          work.set(key, structuredClone(value));
          if (key.endsWith(':cursor') && value.index === this.failAt) throw Error('quota');
        },
        remove: async (key) => work.delete(key),
      });
      db = work;
      return result;
    },
  };
}
function part(index, last, fields) {
  const zip = new FrameArchive();
  for (const [name, value] of Object.entries({ 'shaderlab-part.json': { index, last, batch: 'same' }, ...fields }))
    zip.add(name, new TextEncoder().encode(JSON.stringify(value)));
  return new File([zip.finish()], index + '.zip');
}
function accept(t) {
  const prompts = [];
  const before = globalThis.confirm;
  globalThis.confirm = (value) => {
    prompts.push(value);
    return true;
  };
  t.after(() => {
    if (before) globalThis.confirm = before;
    else delete globalThis.confirm;
  });
  return prompts;
}
test('restore resumes archive and studio failures without reallocating IDs or duplicating versions', async (t) => {
  const prompts = accept(t);
  const store = memoryStore(),
    p = courseProject(0);
  const a = part(0, false, { 'projects/1-test.hyshader': p });
  const b = part(1, true, {
    'history/2-test.hyshader': { ...p, name: 'previous' },
    'versions/2.json': { label: 'base', pinned: true, reason: 'before-restore', createdAt: p.updatedAt },
    'studio/1/input.json': { id: p.id, track: [] },
  });
  await assert.rejects(restoreBackup(store, [a]), /分包/);
  assert.equal(prompts.length, 0);
  store.failAt = 2;
  await assert.rejects(restoreBackup(store, [b, a]), /已完成 1 .*quota/);
  assert.deepEqual(await pendingRestores(store), ['1 / 3']);
  const id = store.records[0].id;
  assert.notEqual(id, p.id);
  assert.equal(store.records[0].versions.length, 1);
  store.failAt = -1;
  const keys = [];
  await assert.rejects(
    restoreBackup(store, [a, b], {
      writeExtra: async (key) => {
        keys.push(key);
        throw Error('offline');
      },
    }),
    /已完成 2 .*offline/,
  );
  assert.equal(store.records[0].versions.length, 2);
  assert.equal(await restoreBackup(store, [b, a], { writeExtra: async (key) => keys.push(key) }), 1);
  assert.deepEqual(keys, ['input:' + id, 'input:' + id]);
  assert.deepEqual(await pendingRestores(store), []);
  assert.equal(store.records.length, 1);
  assert.deepEqual(
    store.records[0].versions.map((v) => v.label),
    [undefined, 'base'],
  );
  assert.equal(store.records[0].versions[1].pinned, true);
  assert.match(prompts.at(-1), /继续上次恢复/);
});
test('draft backup round trips visible tabs and falls back for old and unknown metadata', async (t) => {
  accept(t);
  for (const pass of ['buffer-a', 'common', 'sound', undefined, 'absent', 'buffer-c']) {
    const store = memoryStore(),
      p = courseProject(0);
    p.tabs = ['image', 'buffer-a', 'common', 'sound'];
    const archive = new ProjectArchive(
      { run: (fn) => store.restoreTransaction(fn) },
      { ids: { next: () => crypto.randomUUID() }, clock: { nowISO: () => p.updatedAt } },
    );
    await archive.draft(p, pass ?? 'image');
    const fields = {};
    await archive.backup((group, value, _, active) => {
      assert.equal(group, 'drafts');
      assert.equal(active, pass ?? 'image');
      fields['drafts/1-p.hyshader'] = value;
      if (pass) fields['draft-meta/1.json'] = { pass: active };
    });
    await restoreBackup(store, [part(0, true, fields)]);
    const id = store.records.find((r) => r.id !== p.id).id;
    assert.equal((await archive.restoreDraft(id)).pass, p.tabs.includes(pass) ? pass : 'image');
  }
});
const scene = {
  radius: 3.6,
  theta: 0.4,
  phi: 1.25,
  spin: 0,
  shape: 'sphere',
  output: 'Basic',
  uv: { x: 1, y: 1, u: 0, v: 0, wire: false, angle: 0 },
  color: '#ffffff',
  direction: [-1, 0, 1],
  intensity: 2,
  maps: { base: 'image', normal: 'none', roughness: 'none', emissive: 'none' },
};
test('scene preflight accepts legacy scenes and rejects invalid settings, references and binary assets', () => {
  const parse = (settings, extra = {}) => parseScene({ saved: { ...scene, ...settings }, ...extra }, ['image'], true);
  assert.equal(parse({}).saved.version, 1);
  for (const bad of [
    { version: 2 },
    { uv: undefined },
    { theta: Infinity },
    { maps: { ...scene.maps, normal: 'buffer-a' } },
    { shape: 'GLB' },
    { direction: [0, 0, 0] },
    { path: { duration: 0 } },
    { output: 'broken' },
  ])
    assert.throws(() => parse(bad));
  assert.throws(() => parse({ shape: 'GLB' }, { model: new ArrayBuffer(64) }), /GLB/);
  assert.throws(() => parse({}, { sky: new ArrayBuffer(2) }), /Radiance/);
  assert.throws(() => parse({}, { sky: 'missing' }));
});
test('invalid optional scenes do not discard unrelated projects or recordings', async (t) => {
  accept(t);
  const p = courseProject(0),
    second = courseProject(1),
    store = memoryStore(),
    warnings = [],
    extras = [];
  const zip = part(0, true, {
    'projects/1-a.hyshader': p,
    'projects/2-b.hyshader': second,
    'studio/1/scene.json': { id: p.id, settings: { ...scene, uv: undefined } },
    'studio/1/input.json': { id: p.id, track: [] },
    'studio/2/scene.json': { id: second.id, settings: scene },
  });
  assert.equal(
    await restoreBackup(store, [zip], {
      warn: (m) => warnings.push(m),
      writeExtra: async (k, v) => extras.push([k, v]),
    }),
    2,
  );
  assert.ok(warnings[0].includes(p.name) && warnings[0].includes('UV'));
  assert.equal(extras.length, 2);
  assert.equal(extras[1][1].saved.version, 1);
});

test('abandonment is generation checked and optionally moves only new IDs to trash', async (t) => {
  accept(t);
  for (const trash of [true, false]) {
    const store = memoryStore(),
      p = courseProject(1);
    const zip = part(0, true, { 'projects/1-test.hyshader': p, 'studio/1/input.json': { id: p.id, track: [] } });
    await assert.rejects(
      restoreBackup(store, [zip], {
        writeExtra: async () => {
          throw Error('stop');
        },
      }),
    );
    const [task] = await restoreTasks(store);
    assert.equal(task.progress, '1 / 2');
    assert.equal(task.next, 'studio/1/input.json');
    await assert.rejects(abandonRestore(store, task.digest, 'stale', trash));
    await abandonRestore(store, task.digest, task.run, trash);
    assert.equal(Boolean(store.records[0].deletedAt), trash);
    assert.deepEqual(await pendingRestores(store), []);
  }
});
