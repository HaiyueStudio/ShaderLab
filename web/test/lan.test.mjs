import test from 'node:test';
import assert from 'node:assert/strict';
import { relay } from '../../scripts/lan-preview.mjs';
test('LAN room expires on close and restricts publishing to the local host', async () => {
  const server = relay({ addresses: ['127.0.0.1'] });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    let token = '';
    const post = (route, body = '', from = origin) =>
      fetch(origin + '/lan/' + route, {
        method: 'POST',
        headers: { origin: from, 'x-shaderlab': '1', authorization: 'Bearer ' + token },
        body,
      });
    assert.equal((await post('start', '', 'http://localhost:5345')).status, 403);
    const room = await (await post('start')).json();
    assert.ok(room.links[0].qr.startsWith('data:image/png;base64,'));
    assert.equal((await post('push')).status, 403);
    token = room.token;
    await post('push', 'frame');
    assert.equal(await (await post('poll', JSON.stringify({ id: 'A', fps: 8 }))).text(), 'frame');
    assert.equal((await (await post('push', 'next')).json())[0].fps, 8);
    assert.equal((await post('source')).status, 404);
    await post('close');
    assert.equal((await post('poll')).status, 403);
  } finally {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
  }
});
