import test from 'node:test';
import assert from 'node:assert/strict';
import { PassProfiler } from '../dist/gpuProfiler.js';
globalThis.GPUBufferUsage = { QUERY_RESOLVE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 };
globalThis.GPUMapMode = { READ: 1 };
test('native-safe mode never invokes timestamp APIs even when the device advertises them', () => {
  const p = new PassProfiler(
    {
      features: new Set(['timestamp-query']),
      createQuerySet() {
        throw Error('Unsafe native bridge');
      },
    },
    false,
  );
  p.enabled = true;
  p.begin();
  assert.deepEqual(p.pass('image'), {});
  p.endPass('image');
  p.resolveInto({});
  p.submitted();
  assert.equal(p.supported, false);
  assert.equal(p.timings[0].kind, 'cpu');
  assert.ok(p.timings[0].milliseconds >= 0);
  p.dispose();
});
test('GPU timing resolves pass queries asynchronously and retains per-pass labels', async () => {
  const calls = [],
    values = new BigUint64Array([100n, 500100n, 600100n, 800100n]);
  const p = new PassProfiler({
    features: new Set(['timestamp-query']),
    createQuerySet(d) {
      assert.equal(d.count, 10);
      return { destroy() {} };
    },
    createBuffer() {
      return {
        mapAsync: async () => {},
        getMappedRange: () => values.buffer,
        unmap() {
          calls.push('unmap');
        },
        destroy() {},
      };
    },
  });
  p.enabled = true;
  p.begin();
  assert.equal(p.pass('buffer-a').timestampWrites.beginningOfPassWriteIndex, 0);
  assert.equal(p.pass('image').timestampWrites.endOfPassWriteIndex, 3);
  p.resolveInto({
    resolveQuerySet(...args) {
      assert.equal(args[2], 4);
    },
    copyBufferToBuffer(...args) {
      assert.equal(args[4], 32);
    },
  });
  p.submitted();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(p.timings, [
    { pass: 'buffer-a', milliseconds: 0.5, kind: 'gpu' },
    { pass: 'image', milliseconds: 0.2, kind: 'gpu' },
  ]);
  assert.deepEqual(calls, ['unmap']);
  p.dispose();
});

test('frame distribution waits for 30 new intervals on each session and reset', () => {
  const p = new PassProfiler({ features: new Set() });
  p.enabled = true;
  for (let i = 0; i <= 30; i++) p.tick(i * 90);
  assert.deepEqual(p.distribution, [90, 90, 90]);
  p.reset();
  for (let i = 0; i < 30; i++) p.tick(3000 + i * 10);
  assert.equal(p.distribution, undefined);
  p.tick(3300);
  assert.deepEqual(p.distribution, [10, 10, 10]);
  p.enabled = false;
  p.enabled = true;
  assert.equal(p.distribution, undefined);
});
test('late GPU readback cannot publish a previous window after reset', async () => {
  let read = false,
    unmapped = false;
  const p = new PassProfiler({
    features: new Set(['timestamp-query']),
    createQuerySet: () => ({}),
    createBuffer: () => ({
      mapAsync: async () => {},
      getMappedRange() {
        read = true;
      },
      unmap() {
        unmapped = true;
      },
    }),
  });
  p.enabled = true;
  p.begin();
  p.pass('image');
  p.resolveInto({ resolveQuerySet() {}, copyBufferToBuffer() {} });
  p.submitted();
  p.reset();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(read, false);
  assert.equal(unmapped, true);
  assert.deepEqual(p.timings, []);
});
