import assert from 'node:assert/strict';
import test from 'node:test';
import {FrameRingResource, RenderFrameContext} from '@haiyue/engine/experimental';

test('3D resize retires an in-use frame ring only after submission and GPU completion', async () => {
  const done = Promise.withResolvers();
  const retired = [];
  const device = {
    queue: {submit() {}, onSubmittedWorkDone: () => done.promise},
    createCommandEncoder: () => ({finish: () => ({})}),
  };
  const frame = new RenderFrameContext({device}, {descriptor:{colorAttachments:[]}});
  const ring = new FrameRingResource({
    label: 'preview', initialCapacity: 1,
    create: info => info.capacity,
    destroy: capacity => retired.push(capacity),
  });
  try {
    ring.beginFrame(1, frame);
    // Growing a used generation exercises the afterSubmit receiver even when
    // a particular browser resize happens not to trigger arena growth.
    assert.equal(ring.ensureCapacity(2, frame), true);
    assert.equal(ring.getStats().retiringGenerations, 1);
    frame.submit();
    assert.deepEqual(retired, []);
    done.resolve();
    await done.promise;
    assert.deepEqual(retired, [1]);
    assert.equal(ring.getStats().retiringGenerations, 0);
  } finally {
    ring.destroy();
  }
});
