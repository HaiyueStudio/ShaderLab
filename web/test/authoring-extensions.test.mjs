import test from 'node:test';
import assert from 'node:assert/strict';
import { transformKeys, clip } from '../dist/keyOperations.js';
import { editTrack } from '../dist/recordingTools.js';
import { linkModules } from '../dist/modules.js';
import { controlSource } from '../dist/deliveryOptions.js';
import { courseProject } from '../dist/guidedProjects.js';
import { ProjectArchive } from '../../shared/dist/application/project-archive.js';
import { BatchZip } from '../dist/batchZip.js';
test('selection transforms preserve other keys and reject collisions', () => {
  const keys = [0, 1, 3, 10].map((time) => ({ time, value: time })),
    picked = new Set([0, 1, 3]);
  const times = (mode, d = 5) => transformKeys(keys, picked, mode, d, 30, [0, 3]).map((k) => k.time);
  assert.deepEqual(times('等间距'), [0, 1.5, 3, 10]);
  assert.deepEqual(times('复制'), [0, 1, 3, 5, 6, 8, 10]);
  assert.deepEqual(times('循环'), [0, 1, 3, 4, 6, 10]);
  assert.deepEqual(times('镜像'), [0, 2, 3, 10]);
  assert.throws(() => times('复制', 1));
  assert.deepEqual(
    clip({ kind: 'float', min: -2, max: 1 }, '呼吸', 0, 4).map((k) => k.value),
    [-2, 1, -2],
  );
});
test('retiming preserves discrete keyboard snapshots and smooths motion', () => {
  const track = [0, 1, 2].map((t) => ({
    t,
    mouse: [0, 0, 0, 0],
    keys: [],
    gyro: [0, t === 1 ? 4 : 0, 0],
    keyboard: new Uint8Array([t]),
  }));
  const edited = editTrack(track, 0, 2, 2, true);
  assert.deepEqual(
    edited.map((x) => x.t),
    [0, 0.5, 1],
  );
  assert.equal(edited[1].gyro[1], 2);
  assert.equal(track[1].gyro[1], 4);
  assert.equal(edited[1].keyboard[0], 1);
  assert.throws(() => editTrack(track, 2, 1, 1, false));
});
test('module dependencies update once in order and cannot cycle', () => {
  const a = { name: 'A', code: 'fn a(){}', deps: [] },
    b = { name: 'B', code: 'fn b(){a();}', deps: ['A'] };
  const first = linkModules('fn other(){}', [a, b], ['B', 'A']);
  assert.ok(first.indexOf(a.code) < first.indexOf(b.code));
  assert.equal(linkModules(first, [a, b], ['A']), first);
  assert.match(linkModules(first, [{ ...a, code: 'fn changed(){}' }, b], []), /changed/);
  assert.throws(() => linkModules('', [{ ...a, deps: ['B'] }, b], ['A']));
});
test('versions deduplicate binary files and preserve attachments with pruning', async () => {
  let state = new Map(),
    seq = 0;
  const backend = {
    run: async (fn) => {
      const out = structuredClone(state);
      const result = await fn({ get: (k) => out.get(k), set: (k, v) => out.set(k, v), remove: (k) => out.delete(k) });
      state = out;
      return result;
    },
  };
  const p = courseProject(8),
    archive = new ProjectArchive(
      backend,
      { clock: { nowISO: () => new Date().toISOString() }, ids: { next: () => String(++seq) } },
      2,
    );
  const save = (x) =>
    archive.saveChecked(p, undefined, undefined, undefined, true, {
      saved: { x },
      model: new Uint8Array([7]).buffer,
      track: [{ keyboard: new Uint8Array([x]) }],
    });
  await save(1);
  await save(2);
  const list = await archive.history(p.id);
  assert.equal(list.length, 2);
  assert.equal([...state.values()].filter((v) => v instanceof ArrayBuffer).length, 1);
  const old = await archive.versionFiles(p.id, list[1].id);
  assert.equal(old.saved.x, 1);
  assert.equal(old.track[0].keyboard[0], 1);
  await save(3);
  assert.equal((await archive.history(p.id)).length, 2);
  assert.equal((await archive.versionFiles(p.id)).saved.x, 3);
  assert.ok(state.has('sync-scene:' + p.id));
});
test('ZIP writer releases completed parts before continuing', async () => {
  const zip = new BatchZip(3),
    written = [];
  zip.directory = {
    name: 'sample',
    getFileHandle: async (name) => ({
      createWritable: async () => ({ write: async (b) => written.push([name, b.size]), close: async () => {} }),
    }),
  };
  await zip.append('a', new Uint8Array(3));
  await zip.append('b', new Uint8Array(3));
  assert.equal(written.length, 1);
  assert.equal(zip.parts.length, 0);
});
test('integration example preserves the slot and accepts unusual names', async () => {
  const source = controlSource({ parameters: [{ slot: 5, name: '"${x}', kind: 'float', value: 0.5 }] });
  assert.equal(typeof (await import('data:text/javascript,' + encodeURIComponent(source))).mount, 'function');
});
